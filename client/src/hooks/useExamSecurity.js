import { useEffect, useRef } from 'react';

/**
 * Browser-level exam monitoring. These are DETERRENTS, not guaranteed protection: they cannot stop
 * OS-level screenshots, a second device, or determined circumvention. The server independently
 * enforces exam state, deadlines, submission rules and the violation threshold.
 *
 * Counted violations (sent to the server): FULLSCREEN_EXIT, TAB_SWITCH, WINDOW_BLUR.
 * Informational events (logged, not counted): clipboard attempts, context menu, devtools shortcuts.
 */
export default function useExamSecurity({ active, onViolation, onInfo }) {
  const cb = useRef({ onViolation, onInfo });
  cb.current = { onViolation, onInfo };

  useEffect(() => {
    if (!active) return undefined;
    const lastInfo = {};
    const info = (type) => {
      const now = Date.now();
      if (now - (lastInfo[type] || 0) < 5000) return;
      lastInfo[type] = now;
      cb.current.onInfo && cb.current.onInfo(type);
    };
    const stop = (e, type) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      info(type);
    };

    const onFullscreen = () => {
      if (!document.fullscreenElement) cb.current.onViolation('FULLSCREEN_EXIT');
    };
    const onVisibility = () => {
      if (document.hidden) cb.current.onViolation('TAB_SWITCH');
    };
    const onBlur = () => {
      if (!document.hidden) cb.current.onViolation('WINDOW_BLUR');
    };

    const onCopy = (e) => stop(e, 'COPY_ATTEMPT');
    const onCut = (e) => stop(e, 'CUT_ATTEMPT');
    const onPaste = (e) => stop(e, 'PASTE_ATTEMPT');
    const onContext = (e) => stop(e, 'CONTEXT_MENU');
    const onDrag = (e) => e.preventDefault();

    const onKey = (e) => {
      const k = (e.key || '').toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (k === 'c' || k === 'x' || k === 'v')) {
        // Ctrl+Shift+C is also the DevTools "inspect" shortcut; treat both as blocked.
        return stop(e, k === 'c' ? 'COPY_ATTEMPT' : k === 'x' ? 'CUT_ATTEMPT' : 'PASTE_ATTEMPT');
      }
      if ((e.ctrlKey && k === 'insert') || (e.shiftKey && (k === 'insert' || k === 'delete'))) {
        return stop(e, k === 'insert' && e.ctrlKey ? 'COPY_ATTEMPT' : 'PASTE_ATTEMPT');
      }
      if (e.key === 'F12' || (ctrl && e.shiftKey && (k === 'i' || k === 'j' || k === 'k')) || (ctrl && (k === 'u' || k === 's' || k === 'p')) || (e.metaKey && e.altKey && (k === 'i' || k === 'j' || k === 'u'))) {
        return stop(e, 'DEVTOOLS_SHORTCUT');
      }
      return undefined;
    };

    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('cut', onCut, true);
    document.addEventListener('paste', onPaste, true);
    document.addEventListener('contextmenu', onContext, true);
    document.addEventListener('dragstart', onDrag, true);
    document.addEventListener('drop', onDrag, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('cut', onCut, true);
      document.removeEventListener('paste', onPaste, true);
      document.removeEventListener('contextmenu', onContext, true);
      document.removeEventListener('dragstart', onDrag, true);
      document.removeEventListener('drop', onDrag, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [active]);
}
