// audio.js — all sound is synthesised with WebAudio: a two-oscillator engine
// hum whose pitch follows speed, a filtered-noise skid when drifting, and
// short beeps for the countdown. No audio files, no network.

export function createAudio() {
  const audio = {
    ctx: null,
    muted: false,
    engineOsc1: null,
    engineOsc2: null,
    engineGain: null,
    skidGain: null,
    skidSource: null,
    started: false,
  };

  audio.ensure = function ensureAudio() {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
      return;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audio.ctx = ctx;
      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineGain.connect(ctx.destination);
      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 60;
      const osc2 = ctx.createOscillator();
      osc2.type = 'square';
      osc2.frequency.value = 90;
      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.35;
      osc1.connect(engineGain);
      osc2.connect(osc2Gain);
      osc2Gain.connect(engineGain);
      osc1.start();
      osc2.start();
      audio.engineOsc1 = osc1;
      audio.engineOsc2 = osc2;
      audio.engineGain = engineGain;
      // Skid: looped white noise through a band-pass filter.
      const len = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 900;
      filter.Q.value = 1.2;
      const skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      source.connect(filter);
      filter.connect(skidGain);
      skidGain.connect(ctx.destination);
      source.start();
      audio.skidSource = source;
      audio.skidGain = skidGain;
      audio.started = true;
    } catch (err) {
      audio.ctx = null;
    }
  };

  // Called every frame while racing: speed 0..1, drifting true/false.
  audio.updateEngine = function updateEngine(speedRatio, drifting, racing) {
    if (!audio.ctx || audio.muted) {
      if (audio.engineGain) audio.engineGain.gain.value = 0;
      if (audio.skidGain) audio.skidGain.gain.value = 0;
      return;
    }
    const t = audio.ctx.currentTime;
    const freq = 55 + speedRatio * 165 + (drifting ? 18 : 0);
    audio.engineOsc1.frequency.setTargetAtTime(freq, t, 0.06);
    audio.engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 4, t, 0.06);
    audio.engineGain.gain.setTargetAtTime(racing ? 0.045 + speedRatio * 0.05 : 0, t, 0.1);
    audio.skidGain.gain.setTargetAtTime(drifting ? 0.09 : 0, t, 0.05);
  };

  audio.beep = function beep(count) {
    if (!audio.ctx || audio.muted) return;
    try {
      const ctx = audio.ctx;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = count === 0 ? 880 : 440;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (count === 0 ? 0.5 : 0.22));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.55);
    } catch (err) { /* sound is optional */ }
  };

  audio.toggleMute = function toggleMute() {
    audio.muted = !audio.muted;
    if (audio.muted) audio.updateEngine(0, false, false);
    return audio.muted;
  };

  return audio;
}
