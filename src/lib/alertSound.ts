// Singleton Web Audio + Vibration alert controller for Geesha's Bite
// Works reliably across mobile Chrome/Safari and desktop browsers once unlocked by a user tap.

let sharedAudioCtx: AudioContext | null = null;
let autoUnlockBound = false;
let readyAlarmTimer: number | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    return sharedAudioCtx;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    sharedAudioCtx = new AudioCtx();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function isVibrationSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function unlockAudioAlerts(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  // Play an inaudible 1-sample buffer to fully unlock iOS Safari Web Audio
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore if browser rejects silent warm-up
  }
}

export function bindAutoAudioUnlock(): () => void {
  if (typeof window === 'undefined' || autoUnlockBound) {
    return () => {};
  }
  autoUnlockBound = true;
  const onFirstGesture = () => {
    unlockAudioAlerts();
  };
  window.addEventListener('pointerdown', onFirstGesture, { passive: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true });
  return () => {
    autoUnlockBound = false;
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
  };
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startTime: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'triangle'
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

/**
 * Plays a crisp, attention-grabbing cashier/kitchen service bell for incoming admin orders
 * and vibrates briefly on supported mobile/tablet devices.
 */
export function playAdminNewOrderBell(): void {
  if (isVibrationSupported()) {
    try {
      navigator.vibrate([180, 90, 180]);
    } catch {
      // Ignore vibration errors
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const play = () => {
    const now = ctx.currentTime + 0.02;
    // Two-strike service bell (D6 -> A6, repeated cleanly)
    const strikes = [
      { t: 0, f1: 1174.66, f2: 2349.32 },
      { t: 0.22, f1: 1567.98, f2: 3135.96 },
      { t: 0.52, f1: 1174.66, f2: 2349.32 },
      { t: 0.74, f1: 1567.98, f2: 3135.96 },
    ];
    for (const s of strikes) {
      scheduleTone(ctx, s.f1, now + s.t, 0.28, 0.24, 'triangle');
      scheduleTone(ctx, s.f2, now + s.t, 0.2, 0.1, 'sine');
    }
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(play)
      .catch(() => {});
  } else {
    play();
  }
}

/**
 * Plays a bright restaurant-pager chime + strong vibration pulse for the customer
 * when their order becomes ready for pickup.
 */
export function triggerCustomerReadyPulse(): void {
  if (isVibrationSupported()) {
    try {
      // Distinct pager buzz pattern: buzz-buzz-long buzz
      navigator.vibrate([280, 110, 280, 110, 460]);
    } catch {
      // Ignore vibration errors
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const play = () => {
    const now = ctx.currentTime + 0.02;
    // Uplifting 4-note major arpeggio chime (G5 -> B5 -> D6 -> G6)
    const notes = [
      { t: 0, freq: 783.99, dur: 0.22 },
      { t: 0.16, freq: 987.77, dur: 0.22 },
      { t: 0.32, freq: 1174.66, dur: 0.24 },
      { t: 0.48, freq: 1567.98, dur: 0.48 },
    ];
    for (const n of notes) {
      scheduleTone(ctx, n.freq, now + n.t, n.dur, 0.26, 'triangle');
      scheduleTone(ctx, n.freq * 2, now + n.t, n.dur * 0.75, 0.09, 'sine');
    }
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(play)
      .catch(() => {});
  } else {
    play();
  }
}

/**
 * Starts a repeating smart-buzzer alarm (plays immediately, then repeats up to `maxCycles`
 * times every 4 seconds until stopped by the customer).
 */
export function startCustomerReadyAlarm(maxCycles = 5): void {
  stopCustomerReadyAlarm();
  let cycle = 1;
  triggerCustomerReadyPulse();

  readyAlarmTimer = window.setInterval(() => {
    cycle += 1;
    if (cycle > maxCycles) {
      stopCustomerReadyAlarm();
      return;
    }
    triggerCustomerReadyPulse();
  }, 4000);
}

export function stopCustomerReadyAlarm(): void {
  if (readyAlarmTimer !== null) {
    window.clearInterval(readyAlarmTimer);
    readyAlarmTimer = null;
  }
  if (isVibrationSupported()) {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore vibration errors
    }
  }
}
