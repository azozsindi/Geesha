// Singleton Web Audio + Vibration alert controller for Geesha's Bite
// Uses a DynamicsCompressorNode master limiter + sustained multi-harmonic chimes
// so customer ready alerts are loud, clear, and distortion-free on mobile speakers.

let sharedAudioCtx: AudioContext | null = null;
let sharedMasterChain: { input: GainNode; compressor: DynamicsCompressorNode } | null = null;
let autoUnlockBound = false;
let audioUnlockedByGesture = false;
let readyAlarmTimer: number | null = null;

// Tuned constants (exported for diagnostics / transparency)
export const CUSTOMER_READY_AUDIO_CONFIG = {
  masterGain: 0.92,
  primaryGain: 0.82,
  bodyGain: 0.42,
  harmonicGain: 0.34,
  repeatCycles: 3,
  repeatIntervalMs: 1850,
  vibrationPatternMs: [420, 130, 420, 130, 650, 150, 420] as const,
  testVibrationPatternMs: [200, 90, 260] as const,
};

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
    sharedMasterChain = null;
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function getMasterInput(ctx: AudioContext): AudioNode {
  if (sharedMasterChain && sharedMasterChain.input.context === ctx) {
    return sharedMasterChain.input;
  }
  try {
    const input = ctx.createGain();
    input.gain.setValueAtTime(CUSTOMER_READY_AUDIO_CONFIG.masterGain, ctx.currentTime);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-6, ctx.currentTime);
    compressor.knee.setValueAtTime(6, ctx.currentTime);
    compressor.ratio.setValueAtTime(12, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.15, ctx.currentTime);

    input.connect(compressor);
    compressor.connect(ctx.destination);
    sharedMasterChain = { input, compressor };
    return input;
  } catch {
    return ctx.destination;
  }
}

export function isVibrationSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function hasUnlockedAudioGesture(): boolean {
  return audioUnlockedByGesture;
}

export function unlockAudioAlerts(): void {
  audioUnlockedByGesture = true;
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
  const onGesture = () => {
    unlockAudioAlerts();
  };
  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('touchstart', onGesture, { passive: true });
  window.addEventListener('click', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture, { passive: true });
  return () => {
    autoUnlockBound = false;
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('touchstart', onGesture);
    window.removeEventListener('click', onGesture);
    window.removeEventListener('keydown', onGesture);
  };
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startTime: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'triangle',
  destination?: AudioNode
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

  osc.connect(gain);
  gain.connect(destination ?? ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

/**
 * Schedules a loud, sustained, distortion-free bell note routed through the master limiter.
 * Holding sustain for ~55% of note duration keeps perceived volume strong on mobile speakers.
 */
function scheduleSustainedAlertNote(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  startTime: number,
  duration: number
): void {
  const attack = 0.012;
  const sustainEnd = startTime + Math.max(attack + 0.04, duration * 0.58);
  const stopAt = startTime + duration;

  // Layer 1: Strong triangle fundamental
  const primaryOsc = ctx.createOscillator();
  const primaryGain = ctx.createGain();
  primaryOsc.type = 'triangle';
  primaryOsc.frequency.setValueAtTime(freq, startTime);
  primaryGain.gain.setValueAtTime(0.0001, startTime);
  primaryGain.gain.linearRampToValueAtTime(CUSTOMER_READY_AUDIO_CONFIG.primaryGain, startTime + attack);
  primaryGain.gain.setValueAtTime(CUSTOMER_READY_AUDIO_CONFIG.primaryGain * 0.88, sustainEnd);
  primaryGain.gain.exponentialRampToValueAtTime(0.001, stopAt);
  primaryOsc.connect(primaryGain);
  primaryGain.connect(dest);
  primaryOsc.start(startTime);
  primaryOsc.stop(stopAt + 0.025);

  // Layer 2: Filtered square body for unmistakable presence on small phone speakers
  const bodyOsc = ctx.createOscillator();
  const bodyFilter = ctx.createBiquadFilter();
  const bodyGain = ctx.createGain();
  bodyOsc.type = 'square';
  bodyOsc.frequency.setValueAtTime(freq, startTime);
  bodyFilter.type = 'lowpass';
  bodyFilter.frequency.setValueAtTime(3400, startTime);
  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(CUSTOMER_READY_AUDIO_CONFIG.bodyGain, startTime + attack);
  bodyGain.gain.setValueAtTime(CUSTOMER_READY_AUDIO_CONFIG.bodyGain * 0.82, sustainEnd);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, stopAt);
  bodyOsc.connect(bodyFilter);
  bodyFilter.connect(bodyGain);
  bodyGain.connect(dest);
  bodyOsc.start(startTime);
  bodyOsc.stop(stopAt + 0.025);

  // Layer 3: Bright octave-up sine bell sparkle
  const harmonicOsc = ctx.createOscillator();
  const harmonicGain = ctx.createGain();
  harmonicOsc.type = 'sine';
  harmonicOsc.frequency.setValueAtTime(freq * 2, startTime);
  harmonicGain.gain.setValueAtTime(0.0001, startTime);
  harmonicGain.gain.linearRampToValueAtTime(
    CUSTOMER_READY_AUDIO_CONFIG.harmonicGain,
    startTime + attack
  );
  harmonicGain.gain.setValueAtTime(
    CUSTOMER_READY_AUDIO_CONFIG.harmonicGain * 0.72,
    startTime + Math.max(attack + 0.02, duration * 0.45)
  );
  harmonicGain.gain.exponentialRampToValueAtTime(0.001, startTime + duration * 0.85);
  harmonicOsc.connect(harmonicGain);
  harmonicGain.connect(dest);
  harmonicOsc.start(startTime);
  harmonicOsc.stop(stopAt + 0.025);
}

function playReadyChimeSequence(ctx: AudioContext, shortTest = false): void {
  const dest = getMasterInput(ctx);
  const now = ctx.currentTime + 0.02;

  // Distinct bright ascending 4-note pickup chime (A5 -> C#6 -> E6 -> A6)
  // For the quick test chime, play a crisp 3-note version at the exact same loud gain.
  const notes = shortTest
    ? [
        { t: 0, freq: 880.0, dur: 0.17 },
        { t: 0.14, freq: 1108.73, dur: 0.17 },
        { t: 0.28, freq: 1760.0, dur: 0.36 },
      ]
    : [
        { t: 0, freq: 880.0, dur: 0.2 },
        { t: 0.16, freq: 1108.73, dur: 0.2 },
        { t: 0.32, freq: 1318.51, dur: 0.22 },
        { t: 0.5, freq: 1760.0, dur: 0.48 },
      ];

  for (const n of notes) {
    scheduleSustainedAlertNote(ctx, dest, n.freq, now + n.t, n.dur);
  }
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
 * Plays a short, loud test chime + quick vibration at the exact ready-alert volume
 * when the customer taps "Enable Alerts" / "Test Sound" so they can verify loudness immediately.
 */
export function playCustomerTestChime(): void {
  unlockAudioAlerts();

  if (isVibrationSupported()) {
    try {
      navigator.vibrate([...CUSTOMER_READY_AUDIO_CONFIG.testVibrationPatternMs]);
    } catch {
      // Ignore vibration errors
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const play = () => playReadyChimeSequence(ctx, true);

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
 * Plays one full loud restaurant-pager ready chime + strong repeating vibration pulse
 * for the customer when their order becomes ready for pickup.
 */
export function triggerCustomerReadyPulse(): void {
  if (isVibrationSupported()) {
    try {
      navigator.vibrate([...CUSTOMER_READY_AUDIO_CONFIG.vibrationPatternMs]);
    } catch {
      // Ignore vibration errors
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const play = () => playReadyChimeSequence(ctx, false);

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
 * Starts a repeating high-visibility ready chime + vibration alert
 * (plays immediately, then repeats `maxCycles` times spaced 1.85s apart until stopped).
 */
export function startCustomerReadyAlarm(
  maxCycles = CUSTOMER_READY_AUDIO_CONFIG.repeatCycles
): void {
  stopCustomerReadyAlarm();
  let cycle = 1;
  triggerCustomerReadyPulse();

  if (maxCycles <= 1) return;

  readyAlarmTimer = window.setInterval(() => {
    cycle += 1;
    if (cycle > maxCycles) {
      stopCustomerReadyAlarm();
      return;
    }
    triggerCustomerReadyPulse();
  }, CUSTOMER_READY_AUDIO_CONFIG.repeatIntervalMs);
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
