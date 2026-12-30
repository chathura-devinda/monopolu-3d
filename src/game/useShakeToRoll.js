import { useCallback, useEffect, useRef, useState } from 'react';
import { buzz } from './haptics';

const JOLT = 13; // m/s² away from gravity that counts as shaking
const JOLTS_TO_START = 3;
const STILL_MS = 380; // how long the phone must be calm before the dice fly
const MAX_SHAKE_MS = 8000;

function initialMotion() {
  // Browsers only expose motion on https pages
  if (typeof window === 'undefined' || !window.isSecureContext || !window.DeviceMotionEvent) return 'none';
  if (!window.matchMedia?.('(pointer: coarse)').matches) return 'none';
  return typeof window.DeviceMotionEvent.requestPermission === 'function' ? 'ask' : 'on';
}

/**
 * Roll by holding a button or by physically shaking the phone.
 * `motion` is 'none' (unsupported), 'ask' (iPhone, needs a tap first), 'on' or 'denied'.
 */
export function useShakeToRoll({ enabled, onStart, onCancel, onRoll }) {
  const [motion, setMotion] = useState(initialMotion);
  const [shaking, setShaking] = useState(false);
  const active = useRef(null); // { by: 'hold' | 'motion', since, peak, lastJolt }
  const callbacks = useRef({});
  callbacks.current = { onStart, onCancel, onRoll };

  const start = useCallback((by) => {
    if (active.current) return;
    const now = performance.now();
    active.current = { by, since: now, peak: 0, lastJolt: now };
    setShaking(true);
    callbacks.current.onStart();
  }, []);

  const finish = useCallback((cancelled = false) => {
    const run = active.current;
    if (!run) return;
    active.current = null;
    setShaking(false);
    if (cancelled) {
      callbacks.current.onCancel();
      return;
    }
    const held = performance.now() - run.since;
    callbacks.current.onRoll(
      run.by === 'motion' ? Math.min(1, 0.25 + run.peak / 45) : 0.25 + Math.min(1, held / 1300) * 0.6
    );
  }, []);

  // Rattle in the hand while holding
  useEffect(() => {
    if (!shaking) return undefined;
    const timer = setInterval(() => buzz(14), 95);
    return () => clearInterval(timer);
  }, [shaking]);

  // The turn can end under a held button (host left, turn changed)
  useEffect(() => {
    if (!enabled && active.current) {
      active.current = null;
      setShaking(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!shaking || active.current?.by !== 'hold') return undefined;
    const up = () => finish();
    const cancel = () => finish(true);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [shaking, finish]);

  useEffect(() => {
    if (!enabled || motion !== 'on') return undefined;
    let jolts = [];
    const onMotion = (e) => {
      const a = e.acceleration;
      const g = e.accelerationIncludingGravity;
      let force = 0;
      if (a && a.x !== null) force = Math.hypot(a.x, a.y, a.z);
      else if (g && g.x !== null) force = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81);
      if (force < JOLT) return;
      const now = performance.now();
      jolts = [...jolts.filter((t) => now - t < 700), now];
      if (!active.current && jolts.length >= JOLTS_TO_START) start('motion');
      if (active.current?.by === 'motion') {
        active.current.lastJolt = now;
        active.current.peak = Math.max(active.current.peak, force);
      }
    };
    const watch = setInterval(() => {
      const run = active.current;
      if (run?.by !== 'motion') return;
      const now = performance.now();
      if (now - run.lastJolt > STILL_MS || now - run.since > MAX_SHAKE_MS) finish();
    }, 60);
    window.addEventListener('devicemotion', onMotion);
    return () => {
      clearInterval(watch);
      window.removeEventListener('devicemotion', onMotion);
    };
  }, [enabled, motion, start, finish]);

  const enableMotion = useCallback(async () => {
    try {
      const result = await window.DeviceMotionEvent.requestPermission();
      setMotion(result === 'granted' ? 'on' : 'denied');
    } catch {
      setMotion('denied');
    }
  }, []);

  const buttonProps = {
    onPointerDown: (e) => {
      if (enabled && e.button === 0) start('hold');
    },
    onContextMenu: (e) => e.preventDefault(),
    onClick: (e) => {
      // Keyboard and screen-reader activation has no pointer to hold
      if (enabled && e.detail === 0 && !active.current) callbacks.current.onRoll(0.5);
    }
  };

  return { shaking, motion, enableMotion, buttonProps };
}
