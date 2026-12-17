import { useCallback, useEffect, useRef, useState } from 'react';

interface UseBaiChuAutoFinishOptions {
  enabled: boolean;
  phaseKey: string | null;
  minSeconds?: number;
  maxSeconds?: number;
  onTrigger: () => void;
}

export interface BaiChuAutoFinishState {
  active: boolean;
  secondsLeft: number;
  held: boolean;
  holdBluff: () => void;
  finishNow: () => void;
}

/**
 * Schedules a private random 5–10s countdown when the local player has no matching
 * cards to continue, hiding empty-hand timing tells while avoiding manual clicks.
 */
export function useBaiChuAutoFinish({
  enabled,
  phaseKey,
  minSeconds = 5,
  maxSeconds = 10,
  onTrigger,
}: UseBaiChuAutoFinishOptions): BaiChuAutoFinishState {
  const [held, setHeld] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;

  const firedKeyRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    setHeld(false);
    firedKeyRef.current = null;
  }, [phaseKey]);

  useEffect(() => {
    clearTimer();
    if (!enabled || !phaseKey || held) {
      setSecondsLeft(0);
      return;
    }
    if (firedKeyRef.current === phaseKey) {
      setSecondsLeft(0);
      return;
    }

    const span = Math.max(0, maxSeconds - minSeconds);
    const delaySec = minSeconds + Math.floor(Math.random() * (span + 1));
    const endsAt = Date.now() + delaySec * 1000;
    setSecondsLeft(delaySec);

    timerRef.current = window.setInterval(() => {
      const remainingMs = endsAt - Date.now();
      if (remainingMs <= 0) {
        clearTimer();
        setSecondsLeft(0);
        if (firedKeyRef.current !== phaseKey) {
          firedKeyRef.current = phaseKey;
          onTriggerRef.current();
        }
        return;
      }
      setSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
    }, 250);

    return clearTimer;
  }, [enabled, phaseKey, held, minSeconds, maxSeconds, clearTimer]);

  const holdBluff = useCallback(() => {
    clearTimer();
    setHeld(true);
    setSecondsLeft(0);
  }, [clearTimer]);

  const finishNow = useCallback(() => {
    clearTimer();
    setSecondsLeft(0);
    if (phaseKey && firedKeyRef.current !== phaseKey) {
      firedKeyRef.current = phaseKey;
      onTriggerRef.current();
    }
  }, [clearTimer, phaseKey]);

  const active = Boolean(enabled && phaseKey && !held && secondsLeft > 0);
  return { active, secondsLeft, held, holdBluff, finishNow };
}
