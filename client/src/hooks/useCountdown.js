import { useEffect, useState } from 'react';

/** Remaining seconds until `endsAtMs` (server time). `offsetMs` = serverNow - clientNow at fetch time. */
export default function useCountdown(endsAtMs, offsetMs = 0) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  if (!endsAtMs) return null;
  return Math.max(0, Math.floor((endsAtMs - (now + offsetMs)) / 1000));
}
