// Synthesised sound: every effect is built from oscillators and filtered noise, so the game
// ships no audio files and plays fully offline. All calls are safe before any user gesture
// (the context simply stays suspended) and safe when WebAudio is unavailable.

export function createAudio() {
  let ctx = null;
  let master = null;
  let musicTimer = null;
  let musicStep = 0;
  let enabled = true;

  function ensure() {
    if (ctx || !enabled) return ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.35;
      master.connect(ctx.destination);
    } catch {
      enabled = false;
      return null;
    }
    return ctx;
  }

  function tone(freq, dur, type, vol, slideTo) {
    const ac = ensure();
    if (!ac) return;
    try {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ac.currentTime);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), ac.currentTime + dur);
      gain.gain.setValueAtTime(vol, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start();
      osc.stop(ac.currentTime + dur + 0.02);
    } catch {
      // A failed blip must never break the game loop.
    }
  }

  function noise(dur, vol, filterFreq) {
    const ac = ensure();
    if (!ac) return;
    try {
      const len = Math.max(1, Math.floor(ac.sampleRate * dur));
      const buffer = ac.createBuffer(1, len, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ac.createBufferSource();
      src.buffer = buffer;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(vol, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start();
    } catch {
      // As above: sound is garnish, never a dependency.
    }
  }

  const MUSIC_NOTES = [55, 55, 65.41, 49, 55, 82.41, 73.42, 65.41];

  return {
    /** Call from the first user gesture: lets the context resume where the browser allows. */
    unlock() {
      const ac = ensure();
      if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
      if (ac && musicTimer === null) {
        musicTimer = window.setInterval(() => {
          const note = MUSIC_NOTES[musicStep % MUSIC_NOTES.length];
          musicStep += 1;
          tone(note, 0.5, 'triangle', 0.05);
          if (musicStep % 2 === 0) tone(note * 2, 0.3, 'sine', 0.03);
        }, 420);
      }
    },
    shoot() {
      tone(880, 0.07, 'square', 0.06, 440);
    },
    explode(big) {
      noise(big ? 0.45 : 0.25, big ? 0.5 : 0.3, big ? 900 : 1600);
      tone(big ? 160 : 220, 0.3, 'sawtooth', 0.18, 40);
    },
    pickup(tier) {
      const base = 520 + tier * 60;
      tone(base, 0.09, 'sine', 0.12);
      tone(base * 1.5, 0.12, 'sine', 0.1);
    },
    hit() {
      tone(140, 0.35, 'sawtooth', 0.3, 50);
      noise(0.3, 0.35, 700);
    },
    dash() {
      noise(0.18, 0.2, 3200);
      tone(300, 0.15, 'sine', 0.08, 900);
    },
    wave() {
      tone(392, 0.18, 'triangle', 0.12);
      tone(523.25, 0.22, 'triangle', 0.12);
    },
    comet() {
      tone(1200, 0.3, 'sine', 0.08, 300);
    },
    extraLife() {
      tone(523.25, 0.12, 'triangle', 0.14);
      tone(659.25, 0.12, 'triangle', 0.14);
      tone(783.99, 0.25, 'triangle', 0.14);
    },
    over() {
      tone(392, 0.3, 'triangle', 0.16, 370);
      tone(311, 0.3, 'triangle', 0.16, 294);
      tone(233, 0.6, 'triangle', 0.16, 110);
    },
  };
}
