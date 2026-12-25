import { useCallback, useEffect, useRef, useState } from 'react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const CHECK_MS = 600;
const MIN_BRIGHTNESS = 75; // 0-255 perceived luminance required to start exam
const LOOK_DOWN_NO_TYPE_MS = 15000; // allow looking down while typing; violate after 15s idle

function dist2d(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function faceSignature(lm) {
  const leftEye = lm[33];
  const rightEye = lm[263];
  const nose = lm[1];
  const chin = lm[152];
  const leftCheek = lm[234];
  const rightCheek = lm[454];
  const mouthL = lm[61];
  const mouthR = lm[291];
  const eyeSpan = dist2d(leftEye, rightEye);
  if (eyeSpan < 0.02) return null;
  return [
    dist2d(leftEye, nose) / eyeSpan,
    dist2d(rightEye, nose) / eyeSpan,
    dist2d(nose, chin) / eyeSpan,
    dist2d(leftCheek, rightCheek) / eyeSpan,
    dist2d(mouthL, mouthR) / eyeSpan,
    dist2d(leftEye, chin) / eyeSpan,
    dist2d(rightEye, chin) / eyeSpan,
  ];
}

function sigDistance(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum / a.length);
}

function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

/**
 * Eye-ball (iris) + head-pose gaze estimation from MediaPipe 478 landmarks.
 * Iris landmarks: 468 (left eye center), 473 (right eye center).
 * Separates sideways/up look-away from looking down (so typing glances are handled properly).
 */
function estimateGaze(lm) {
  const nose = lm[1];
  const leftCheek = lm[234];
  const rightCheek = lm[454];
  const leftEyeOuter = lm[33];
  const leftEyeInner = lm[133];
  const leftEyeTop = lm[159];
  const leftEyeBot = lm[145];
  const rightEyeInner = lm[362];
  const rightEyeOuter = lm[263];
  const rightEyeTop = lm[386];
  const rightEyeBot = lm[374];
  const chin = lm[152];

  // Head-pose ratios
  const faceW = Math.abs(rightCheek.x - leftCheek.x);
  const eyeY = (leftEyeOuter.y + rightEyeOuter.y) / 2;
  const faceH = Math.abs(chin.y - eyeY);
  const hRatio = faceW > 0.02 ? (nose.x - Math.min(leftCheek.x, rightCheek.x)) / faceW : 0.5;
  const vRatio = faceH > 0.02 ? (nose.y - eyeY) / faceH : 0.4;

  // Iris / eyeball gaze ratios (when 478 landmarks are available)
  let irisH = null;
  let irisV = null;
  if (lm.length >= 474 && lm[468] && lm[473]) {
    const lW = Math.abs(leftEyeInner.x - leftEyeOuter.x);
    const rW = Math.abs(rightEyeOuter.x - rightEyeInner.x);
    const lH = Math.abs(leftEyeBot.y - leftEyeTop.y);
    const rH = Math.abs(rightEyeBot.y - rightEyeTop.y);
    if (lW > 0.005 && rW > 0.005) {
      const lMinX = Math.min(leftEyeOuter.x, leftEyeInner.x);
      const rMinX = Math.min(rightEyeInner.x, rightEyeOuter.x);
      const lIrisH = (lm[468].x - lMinX) / lW;
      const rIrisH = (lm[473].x - rMinX) / rW;
      irisH = clamp01((lIrisH + rIrisH) / 2);
    }
    if (lH > 0.003 && rH > 0.003) {
      const lMinY = Math.min(leftEyeTop.y, leftEyeBot.y);
      const rMinY = Math.min(rightEyeTop.y, rightEyeBot.y);
      const lIrisV = (lm[468].y - lMinY) / lH;
      const rIrisV = (lm[473].y - rMinY) / rH;
      irisV = clamp01((lIrisV + rIrisV) / 2);
    }
  }

  const headSideways = hRatio < 0.35 || hRatio > 0.65;
  const eyesSideways = irisH != null && (irisH < 0.30 || irisH > 0.70);
  const lookingSideways = headSideways || eyesSideways;

  const headUp = vRatio < 0.22;
  const eyesUp = irisV != null && irisV < 0.22;
  const lookingUp = headUp || eyesUp;

  const headDown = vRatio > 0.50;
  const eyesDown = irisV != null && irisV > 0.68;
  const lookingDown = !lookingSideways && !lookingUp && (headDown || eyesDown);

  return {
    lookingSideways,
    lookingUp,
    lookingDown,
    hRatio,
    vRatio,
    irisH,
    irisV,
  };
}

/**
 * Manages camera + microphone permission (acquired during intro before fullscreen),
 * initial brightness verification photo, keeps live video attached across intro -> running,
 * and runs MediaPipe FaceLandmarker with iris/eyeball gaze tracking during the active exam.
 */
export default function useFaceProctor({ enabled, trackingActive, lastTypedAtRef, onEvent }) {
  const streamRef = useRef(null);
  const videoElRef = useRef(null);
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;
  const typedRef = useRef(lastTypedAtRef);
  typedRef.current = lastTypedAtRef;

  const [mediaStatus, setMediaStatus] = useState('idle'); // idle | requesting | ready | denied
  const [mediaError, setMediaError] = useState('');
  const [micActive, setMicActive] = useState(false);
  const [modelStatus, setModelStatus] = useState('idle'); // idle | loading | active | error
  const [alert, setAlert] = useState(null);
  const [typingGlance, setTypingGlance] = useState(false);

  // Pre-exam brightness check state
  const [brightnessOk, setBrightnessOk] = useState(false);
  const [brightnessScore, setBrightnessScore] = useState(null);
  const [brightnessPhoto, setBrightnessPhoto] = useState(null);
  const [brightnessMsg, setBrightnessMsg] = useState('');

  const attachVideo = useCallback((el) => {
    videoElRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      el.play().catch(() => {});
    }
  }, []);

  const requestMedia = useCallback(async () => {
    if (streamRef.current) {
      setMediaStatus('ready');
      return true;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaStatus('denied');
      setMediaError('This browser does not support camera/microphone access.');
      return false;
    }
    setMediaStatus('requesting');
    setMediaError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 320, height: 240, facingMode: 'user' },
        audio: true,
      });
      streamRef.current = stream;
      setMicActive(stream.getAudioTracks().some((t) => t.readyState === 'live'));
      setMediaStatus('ready');
      if (videoElRef.current) {
        videoElRef.current.srcObject = stream;
        videoElRef.current.play().catch(() => {});
      }
      return true;
    } catch (e) {
      setMediaStatus('denied');
      setMediaError((e && e.message) || 'Camera and microphone access is required to start.');
      return false;
    }
  }, []);

  const checkBrightness = useCallback(() => {
    const v = videoElRef.current;
    if (!v || v.readyState < 2 || v.videoWidth === 0) {
      setBrightnessOk(false);
      setBrightnessMsg('Camera is still loading. Please wait a moment and try again.');
      return false;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 120;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(v, 0, 0, 160, 120);
    const { data } = ctx.getImageData(0, 0, 160, 120);
    let total = 0;
    const pixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    const avg = Math.round(total / pixels);
    const photo = canvas.toDataURL('image/jpeg', 0.65);
    setBrightnessPhoto(photo);
    setBrightnessScore(avg);
    if (avg < MIN_BRIGHTNESS) {
      setBrightnessOk(false);
      setBrightnessMsg(`Environment is too dark (${avg}/255). Move to a brighter area (minimum ${MIN_BRIGHTNESS}/255) and capture again.`);
      return false;
    }
    setBrightnessOk(true);
    setBrightnessMsg(`Lighting looks good (${avg}/255). You are ready to start.`);
    return true;
  }, []);

  // Automatically request camera + mic when entering intro/running, and clean up when leaving.
  useEffect(() => {
    if (!enabled) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setMediaStatus('idle');
      setMicActive(false);
      return undefined;
    }
    requestMedia();
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [enabled, requestMedia]);

  // Run MediaPipe FaceLandmarker while exam is actively running.
  useEffect(() => {
    if (!trackingActive || mediaStatus !== 'ready' || !streamRef.current) {
      setModelStatus('idle');
      setAlert(null);
      setTypingGlance(false);
      return undefined;
    }

    let cancelled = false;
    let landmarker = null;
    let timer = null;
    let baselineSig = null;
    let lookingDownSince = null;
    const streaks = { FACE_MISMATCH: 0, SIDE_OR_UP: 0 };
    const lastSent = {};

    const emit = (type, details, snapshot) => {
      const now = Date.now();
      const cooldown = type === 'CAMERA_VERIFIED' ? 60000 : 5000;
      if (lastSent[type] && now - lastSent[type] < cooldown) return;
      lastSent[type] = now;
      cbRef.current && cbRef.current(type, details, snapshot);
    };

    const captureSnapshot = () => {
      const v = videoElRef.current;
      if (!v || v.readyState < 2 || v.videoWidth === 0) return null;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 180;
        canvas.getContext('2d').drawImage(v, 0, 0, 240, 180);
        return canvas.toDataURL('image/jpeg', 0.6);
      } catch {
        return null;
      }
    };

    const boot = async () => {
      setModelStatus('loading');
      try {
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        try {
          landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numFaces: 2,
            outputFacialTransformationMatrixes: true,
          });
        } catch {
          landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
            runningMode: 'VIDEO',
            numFaces: 2,
            outputFacialTransformationMatrixes: true,
          });
        }
      } catch {
        if (!cancelled) setModelStatus('error');
        return;
      }

      if (cancelled) {
        landmarker.close();
        return;
      }
      setModelStatus('active');

      const tick = () => {
        if (cancelled || !videoElRef.current || !landmarker) return;
        const v = videoElRef.current;
        if (v.readyState < 2 || v.videoWidth === 0) return;

        let res;
        try {
          res = landmarker.detectForVideo(v, performance.now());
        } catch {
          return;
        }

        const faces = res.faceLandmarks || [];
        if (faces.length === 0) {
          lookingDownSince = null;
          streaks.SIDE_OR_UP = 0;
          streaks.FACE_MISMATCH = 0;
          setTypingGlance(false);
          setAlert('NO_FACE');
          emit('NO_FACE', 'No face detected in camera frame', captureSnapshot());
          return;
        }

        if (faces.length > 1) {
          lookingDownSince = null;
          streaks.SIDE_OR_UP = 0;
          setTypingGlance(false);
          setAlert('MULTIPLE_FACES');
          emit('MULTIPLE_FACES', `${faces.length} faces detected in camera frame`, captureSnapshot());
          return;
        }

        const lm = faces[0];
        const { lookingSideways, lookingUp, lookingDown, hRatio, vRatio, irisH, irisV } = estimateGaze(lm);
        const now = Date.now();
        const irisTag = irisH != null ? ` irisH=${irisH.toFixed(2)} irisV=${irisV != null ? irisV.toFixed(2) : '-'}` : '';

        if (!baselineSig && !lookingSideways && !lookingUp && !lookingDown) {
          const sig = faceSignature(lm);
          if (sig) {
            baselineSig = sig;
            emit('CAMERA_VERIFIED', 'Initial photo and face baseline captured');
          }
        }

        // Sideways or upward eye/head gaze -> immediate violation + snapshot
        if (lookingSideways || lookingUp) {
          lookingDownSince = null;
          setTypingGlance(false);
          streaks.SIDE_OR_UP += 1;
          if (streaks.SIDE_OR_UP >= 2) {
            setAlert('LOOKING_AWAY');
            const dir = lookingSideways ? 'sideways' : 'up';
            emit('LOOKING_AWAY', `Eyes/head looking ${dir} (h=${hRatio.toFixed(2)} v=${vRatio.toFixed(2)}${irisTag})`, captureSnapshot());
            return;
          }
          return;
        }
        streaks.SIDE_OR_UP = 0;

        // Looking down is allowed while actively typing; violate only after 15s of looking down WITHOUT typing.
        if (lookingDown) {
          if (!lookingDownSince) lookingDownSince = now;
          const lastTyped = typedRef.current && typedRef.current.current ? typedRef.current.current : 0;
          const downForMs = now - lookingDownSince;
          const idleForMs = now - lastTyped;
          if (downForMs >= LOOK_DOWN_NO_TYPE_MS && idleForMs >= LOOK_DOWN_NO_TYPE_MS) {
            setTypingGlance(false);
            setAlert('LOOKING_AWAY');
            emit(
              'LOOKING_AWAY',
              `Looking down without typing for ${Math.round(downForMs / 1000)}s (v=${vRatio.toFixed(2)}${irisTag})`,
              captureSnapshot()
            );
            lookingDownSince = now; // reset timer after violation so next check waits 15s
            return;
          }
          setTypingGlance(true);
          setAlert(null);
          return;
        }

        lookingDownSince = null;
        setTypingGlance(false);

        // Baseline identity check when looking straight ahead
        if (baselineSig) {
          const curSig = faceSignature(lm);
          const diff = sigDistance(baselineSig, curSig);
          if (diff > 0.15) {
            streaks.FACE_MISMATCH += 1;
            if (streaks.FACE_MISMATCH >= 2) {
              setAlert('FACE_MISMATCH');
              emit('FACE_MISMATCH', `Face proportions differ from initial photo (score=${diff.toFixed(2)})`, captureSnapshot());
              return;
            }
          } else {
            streaks.FACE_MISMATCH = 0;
          }
        }

        setAlert(null);
      };

      timer = setInterval(tick, CHECK_MS);
    };

    boot();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (landmarker) landmarker.close();
    };
  }, [trackingActive, mediaStatus]);

  return {
    attachVideo,
    requestMedia,
    checkBrightness,
    brightnessOk,
    brightnessScore,
    brightnessPhoto,
    brightnessMsg,
    mediaStatus,
    mediaError,
    micActive,
    modelStatus,
    alert,
    typingGlance,
  };
}
