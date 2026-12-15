import { useCallback, useEffect, useRef, useState } from 'react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const CHECK_MS = 1200;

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

/** Reliable yaw/pitch estimation directly from 2D/3D face landmarks (works even without transformation matrices). */
function estimateGaze(lm) {
  const nose = lm[1];
  const leftCheek = lm[234];
  const rightCheek = lm[454];
  const leftEye = lm[33];
  const rightEye = lm[263];
  const chin = lm[152];

  const faceW = Math.abs(rightCheek.x - leftCheek.x);
  const faceH = Math.abs(chin.y - (leftEye.y + rightEye.y) / 2);
  const hRatio = faceW > 0.02 ? (nose.x - Math.min(leftCheek.x, rightCheek.x)) / faceW : 0.5;
  const eyeY = (leftEye.y + rightEye.y) / 2;
  const vRatio = faceH > 0.02 ? (nose.y - eyeY) / faceH : 0.4;

  const lookingSideways = hRatio < 0.28 || hRatio > 0.72;
  const lookingUpDown = vRatio < 0.18 || vRatio > 0.58;
  return { lookingAway: lookingSideways || lookingUpDown, hRatio, vRatio };
}

/**
 * Manages camera + microphone permission (acquired during intro before fullscreen),
 * keeps the live video element attached across intro -> running, and runs MediaPipe
 * FaceLandmarker during the active exam. Audio is visual-only (shows mic is active).
 */
export default function useFaceProctor({ enabled, trackingActive, onEvent }) {
  const streamRef = useRef(null);
  const videoElRef = useRef(null);
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  const [mediaStatus, setMediaStatus] = useState('idle'); // idle | requesting | ready | denied
  const [mediaError, setMediaError] = useState('');
  const [micActive, setMicActive] = useState(false);
  const [modelStatus, setModelStatus] = useState('idle'); // idle | loading | active | error
  const [alert, setAlert] = useState(null);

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
      return undefined;
    }

    let cancelled = false;
    let landmarker = null;
    let timer = null;
    let baselineSig = null;
    const streaks = { NO_FACE: 0, LOOKING_AWAY: 0, FACE_MISMATCH: 0 };
    const lastSent = {};

    const emit = (type, details, snapshot) => {
      const now = Date.now();
      const cooldown = type === 'MULTIPLE_FACES' ? 15000 : type === 'FACE_MISMATCH' ? 30000 : 20000;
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
          streaks.NO_FACE += 1;
          streaks.LOOKING_AWAY = 0;
          streaks.FACE_MISMATCH = 0;
          if (streaks.NO_FACE >= 2) {
            setAlert('NO_FACE');
            emit('NO_FACE', 'No face detected in camera frame');
          }
          return;
        }
        streaks.NO_FACE = 0;

        if (faces.length > 1) {
          setAlert('MULTIPLE_FACES');
          emit('MULTIPLE_FACES', `${faces.length} faces detected in camera frame`);
          return;
        }

        const lm = faces[0];
        const { lookingAway, hRatio, vRatio } = estimateGaze(lm);

        if (!baselineSig && !lookingAway) {
          const sig = faceSignature(lm);
          if (sig) {
            baselineSig = sig;
            emit('CAMERA_VERIFIED', 'Initial photo and face baseline captured');
          }
        }

        if (lookingAway) {
          streaks.LOOKING_AWAY += 1;
          if (streaks.LOOKING_AWAY >= 2) {
            setAlert('LOOKING_AWAY');
            emit('LOOKING_AWAY', `Head turned away (h=${hRatio.toFixed(2)}, v=${vRatio.toFixed(2)})`, captureSnapshot());
            return;
          }
        } else {
          streaks.LOOKING_AWAY = 0;
        }

        if (baselineSig && !lookingAway) {
          const curSig = faceSignature(lm);
          const diff = sigDistance(baselineSig, curSig);
          if (diff > 0.24) {
            streaks.FACE_MISMATCH += 1;
            if (streaks.FACE_MISMATCH >= 3) {
              setAlert('FACE_MISMATCH');
              emit('FACE_MISMATCH', `Face proportions differ from initial photo (score=${diff.toFixed(2)})`);
              return;
            }
          } else {
            streaks.FACE_MISMATCH = 0;
          }
        }

        if (streaks.NO_FACE === 0 && streaks.LOOKING_AWAY === 0 && streaks.FACE_MISMATCH === 0) {
          setAlert(null);
        }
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

  return { attachVideo, requestMedia, mediaStatus, mediaError, micActive, modelStatus, alert };
}
