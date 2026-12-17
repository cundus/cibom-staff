/**
 * Suara notifikasi global untuk seluruh client. Ganti file
 * `public/sounds/notification.wav` untuk mengganti nada custom.
 */
export const NOTIFICATION_SOUND_URL = "/sounds/notification.wav";

let audioContext: AudioContext | null = null;

type WindowWithWebkitAudio = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (audioContext) return audioContext;

  const AudioContextCtor =
    window.AudioContext ??
    (window as WindowWithWebkitAudio).webkitAudioContext;
  if (!AudioContextCtor) return null;

  try {
    audioContext = new AudioContextCtor();
  } catch {
    return null;
  }
  return audioContext;
}

/**
 * Membuka kunci AudioContext pada interaksi pertama pengguna agar kebijakan
 * autoplay browser tidak memblokir suara saat push masuk. Mengembalikan fungsi
 * cleanup untuk melepas listener.
 */
export function unlockNotificationSound(): () => void {
  if (typeof window === "undefined") return () => {};

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
  };

  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });

  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
}

function playFallbackChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const tones = [
      { frequency: 659.25, start: 0 }, // E5
      { frequency: 987.77, start: 0.25 }, // B5
    ];

    for (const tone of tones) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = tone.frequency;

      const start = now + tone.start;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.2, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);

      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.26);
    }
  } catch {
    // Abaikan kegagalan Web Audio agar tidak menjadi unhandled rejection.
  }
}

/** Memutar suara notifikasi; fallback ke chime Web Audio bila play() gagal. */
export function playNotificationSound(): void {
  try {
    if (typeof window === "undefined" || typeof Audio === "undefined") return;

    const audio = new Audio(NOTIFICATION_SOUND_URL);
    audio.volume = 0.85;
    const promise = audio.play();
    if (promise && typeof promise.catch === "function") {
      promise.catch(() => {
        playFallbackChime();
      });
    }
  } catch {
    playFallbackChime();
  }
}
