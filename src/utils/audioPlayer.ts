// Gentle, 100% offline Web Audio API xylophone / music box synthesizer for kids reels

let audioCtx: AudioContext | null = null;

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playSoftNote(frequency: number, durationSec = 0.42, volume = 0.08): void {
  const ctx = ensureContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

export function playTapChime(): void {
  playSoftNote(587.33, 0.16, 0.06); // D5
}

export function playStarChime(): void {
  playSoftNote(523.25, 0.2, 0.07); // C5
  setTimeout(() => playSoftNote(659.25, 0.22, 0.07), 70); // E5
  setTimeout(() => playSoftNote(783.99, 0.3, 0.08), 140); // G5
}
