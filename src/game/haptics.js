/** Phone vibration. A no-op on devices without support (desktops, iPhones). */
export function buzz(pattern) {
  if (typeof navigator === 'undefined' || !navigator.vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Some browsers throw before the first tap on the page
  }
}

/** Turn dice impacts ({t: seconds, strength: 0..1}) into one vibration pattern in step with the throw. */
export function impactsToPattern(impacts, leadMs = 0) {
  const pattern = [0];
  let cursor = 0;
  for (const { t, strength } of impacts) {
    const at = leadMs + t * 1000;
    const pulse = Math.round(8 + strength * 32);
    const gap = Math.round(at - cursor);
    if (gap < 12) continue;
    pattern.push(gap, pulse);
    cursor = at + pulse;
  }
  return pattern;
}
