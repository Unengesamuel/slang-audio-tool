/* Decoding, WAV encoding, resampling, silence detection and clean-up helpers. */
(function () {
  const SAT = (window.SAT = window.SAT || {});

  function newBuffer(length, sampleRate) {
    try {
      return new AudioBuffer({ length: Math.max(1, length), sampleRate, numberOfChannels: 1 });
    } catch (e) {
      const ctx = SAT.player.ensure();
      return ctx.createBuffer(1, Math.max(1, length), sampleRate);
    }
  }

  /** Decode any browser-supported file (mp3, wav, m4a, ogg, ...) to a mono AudioBuffer at `sampleRate`. */
  async function decodeFile(file, sampleRate) {
    const data = await file.arrayBuffer();
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new Ctx(1, 1, sampleRate);
    const decoded = await new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(data, resolve, reject);
      if (p && p.then) p.then(resolve, reject);
    });
    const mono = newBuffer(decoded.length, decoded.sampleRate);
    const out = mono.getChannelData(0);
    const ch = decoded.numberOfChannels;
    if (ch === 1) out.set(decoded.getChannelData(0));
    else {
      for (let c = 0; c < ch; c++) {
        const d = decoded.getChannelData(c);
        for (let i = 0; i < d.length; i++) out[i] += d[i] / ch;
      }
    }
    return mono;
  }

  function toBuffer(samples, sampleRate) {
    const b = newBuffer(samples.length, sampleRate);
    b.getChannelData(0).set(samples);
    return b;
  }

  async function resample(samples, from, to) {
    if (from === to) return samples;
    const len = Math.max(1, Math.round((samples.length * to) / from));
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new Ctx(1, len, to);
    const src = ctx.createBufferSource();
    src.buffer = toBuffer(samples, from);
    src.connect(ctx.destination);
    src.start();
    const rendered = await ctx.startRendering();
    return rendered.getChannelData(0).slice();
  }

  /** 16- or 24-bit PCM mono WAV */
  function encodeWav(samples, sampleRate, bits) {
    bits = bits || 16;
    const bytes = bits / 8;
    const dataLen = samples.length * bytes;
    const buf = new ArrayBuffer(44 + dataLen);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + dataLen, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * bytes, true);
    v.setUint16(32, bytes, true); v.setUint16(34, bits, true);
    str(36, 'data'); v.setUint32(40, dataLen, true);
    let o = 44;
    if (bits === 16) {
      for (let i = 0; i < samples.length; i++, o += 2) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      }
    } else {
      for (let i = 0; i < samples.length; i++, o += 3) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        const n = Math.round(s * 8388607);
        v.setUint8(o, n & 0xff); v.setUint8(o + 1, (n >> 8) & 0xff); v.setUint8(o + 2, (n >> 16) & 0xff);
      }
    }
    return new Uint8Array(buf);
  }

  /** Loudness per 10 ms frame, in dBFS */
  function frameDb(samples, sr, frameSec) {
    const hop = Math.max(1, Math.round(sr * (frameSec || 0.01)));
    const n = Math.ceil(samples.length / hop);
    const db = new Float32Array(n);
    for (let f = 0; f < n; f++) {
      let s = 0;
      const a = f * hop, b = Math.min(samples.length, a + hop);
      for (let i = a; i < b; i++) s += samples[i] * samples[i];
      db[f] = 10 * Math.log10(s / Math.max(1, b - a) + 1e-12);
    }
    return db;
  }

  /** Guess a sensible "silence" threshold between the noise floor and the speech level. */
  function suggestThreshold(samples, sr) {
    const db = Array.from(frameDb(samples, sr, 0.02)).filter((d) => d > -110).sort((a, b) => a - b);
    if (!db.length) return -40;
    const noise = db[Math.floor(db.length * 0.1)];
    const speech = db[Math.floor(db.length * 0.9)];
    return Math.round(Math.max(-70, Math.min(-10, noise + (speech - noise) * 0.3)));
  }

  /** Split where there are pauses. Returns [{start, end}] in seconds. */
  function autoSplit(samples, sr, opts) {
    const step = 0.01;
    const db = frameDb(samples, sr, step);
    const thr = opts.thresholdDb;
    const runs = [];
    let s = -1;
    for (let i = 0; i < db.length; i++) {
      const voiced = db[i] > thr;
      if (voiced && s < 0) s = i;
      if (!voiced && s >= 0) { runs.push([s, i]); s = -1; }
    }
    if (s >= 0) runs.push([s, db.length]);
    const minGap = opts.minSilence / step;
    const merged = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && r[0] - last[1] < minGap) last[1] = r[1];
      else merged.push(r.slice());
    }
    const kept = merged.filter((r) => (r[1] - r[0]) * step >= opts.minSpeech);
    const dur = samples.length / sr;
    return kept.map((r, i) => {
      const prevEnd = i > 0 ? kept[i - 1][1] * step : 0;
      const nextStart = i < kept.length - 1 ? kept[i + 1][0] * step : dur;
      const a = r[0] * step, b = r[1] * step;
      return {
        start: Math.max(0, a - opts.pad, i > 0 ? (prevEnd + a) / 2 : 0),
        end: Math.min(dur, b + opts.pad, i < kept.length - 1 ? (b + nextStart) / 2 : dur),
      };
    });
  }

  function highpass(samples, sr, freq) {
    const w0 = (2 * Math.PI * freq) / sr;
    const cs = Math.cos(w0), alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
    const a0 = 1 + alpha;
    const b0 = (1 + cs) / 2 / a0, b1 = -(1 + cs) / a0, b2 = (1 + cs) / 2 / a0;
    const a1 = (-2 * cs) / a0, a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      samples[i] = y;
    }
    return samples;
  }

  function trimSilence(samples, sr) {
    const step = 0.01;
    const db = frameDb(samples, sr, step);
    let max = -120;
    for (const d of db) if (d > max) max = d;
    const thr = max - 35;
    let a = 0, b = db.length - 1;
    while (a < db.length && db[a] < thr) a++;
    while (b > a && db[b] < thr) b--;
    const pad = Math.round(0.08 / step);
    const hop = Math.round(sr * step);
    const start = Math.max(0, (a - pad) * hop);
    const end = Math.min(samples.length, (b + 1 + pad) * hop);
    return end > start ? samples.slice(start, end) : samples;
  }

  function normalize(samples, peakDb) {
    let peak = 0;
    for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; }
    if (peak < 1e-6) return samples;
    const g = Math.pow(10, (peakDb == null ? -1 : peakDb) / 20) / peak;
    for (let i = 0; i < samples.length; i++) samples[i] *= g;
    return samples;
  }

  function fade(samples, sr, sec) {
    const n = Math.min(Math.floor(samples.length / 2), Math.round(sr * (sec || 0.005)));
    for (let i = 0; i < n; i++) {
      const g = i / n;
      samples[i] *= g;
      samples[samples.length - 1 - i] *= g;
    }
    return samples;
  }

  /**
   * Run the clean-up chain and return a WAV file (Uint8Array).
   * opts: { rate, bits, highpass, denoise, denoiseStrength, trim, normalize }
   * profile: noise fingerprint from SAT.denoise.buildProfile (or null to auto-detect)
   */
  async function render(samples, sr, opts, profile) {
    const out = await process(samples, sr, opts, profile);
    return encodeWav(out.samples, out.sr, opts.bits);
  }

  async function process(samples, sr, opts, profile) {
    let x = samples.slice();
    if (opts.highpass) highpass(x, sr, 80);
    if (opts.denoise) {
      const p = profile || SAT.denoise.buildProfile(SAT.denoise.findQuietest(x, sr, 0.4), sr);
      x = SAT.denoise.reduce(x, p, opts.denoiseStrength, 1.5);
    }
    if (opts.trim) x = trimSilence(x, sr);
    let outSr = sr;
    if (opts.rate && opts.rate !== sr) { x = await resample(x, sr, opts.rate); outSr = opts.rate; }
    if (opts.normalize) normalize(x, -1);
    fade(x, outSr, 0.005);
    return { samples: x, sr: outSr };
  }

  SAT.audio = {
    decodeFile, toBuffer, resample, encodeWav, frameDb, suggestThreshold,
    autoSplit, highpass, trimSilence, normalize, fade, process, render,
  };
})();
