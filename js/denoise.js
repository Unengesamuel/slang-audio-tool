/* Noise reduction by spectral gating, and echo (room sound) reduction — see dereverb() at the bottom.
   1. Learn the noise "fingerprint" (per-frequency level) from a part with no speech.
   2. In every short slice of the audio, turn down frequencies that are not clearly
      louder than that fingerprint. */
(function () {
  const SAT = (window.SAT = window.SAT || {});

  const tables = {};
  function getTables(n) {
    if (tables[n]) return tables[n];
    const cos = new Float32Array(n / 2);
    const sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    const rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    const win = new Float32Array(n);
    for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    return (tables[n] = { cos, sin, rev, win });
  }

  // In-place radix-2 FFT
  function fft(re, im, inverse) {
    const n = re.length;
    const { cos, sin, rev } = getTables(n);
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step];
          const wi = inverse ? sin[k * step] : -sin[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }

  function frameSizeFor(sr) {
    return sr > 32000 ? 2048 : 1024;
  }

  /** Build the noise fingerprint from a clip that contains only background noise. */
  function buildProfile(noise, sr) {
    const N = frameSizeFor(sr);
    const hop = N / 4;
    const bins = N / 2 + 1;
    const { win } = getTables(N);
    if (noise.length < N) {
      const padded = new Float32Array(N);
      padded.set(noise);
      noise = padded;
    }
    const sum = new Float64Array(bins);
    const sumSq = new Float64Array(bins);
    let frames = 0;
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    for (let pos = 0; pos + N <= noise.length; pos += hop) {
      for (let i = 0; i < N; i++) { re[i] = noise[pos + i] * win[i]; im[i] = 0; }
      fft(re, im, false);
      for (let k = 0; k < bins; k++) {
        const m = Math.hypot(re[k], im[k]);
        sum[k] += m; sumSq[k] += m * m;
      }
      frames++;
    }
    const mean = new Float32Array(bins);
    const std = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      mean[k] = sum[k] / frames;
      std[k] = Math.sqrt(Math.max(0, sumSq[k] / frames - mean[k] * mean[k]));
    }
    return { N, sr, mean, std };
  }

  /** strengthDb: how much to turn the noise down (e.g. 12 gentle, 24 strong). */
  function reduce(samples, profile, strengthDb, sensitivity) {
    const N = profile.N;
    const hop = N / 4;
    const bins = N / 2 + 1;
    const nStd = sensitivity == null ? 1.5 : sensitivity;
    const { win } = getTables(N);
    const floor = Math.pow(10, -strengthDb / 20);
    const thresh = new Float32Array(bins);
    for (let k = 0; k < bins; k++) thresh[k] = profile.mean[k] + nStd * profile.std[k];

    const total = samples.length + 2 * N;
    const x = new Float32Array(total);
    x.set(samples, N);
    const out = new Float32Array(total);
    const wsum = new Float32Array(total);
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    const raw = new Float32Array(bins);
    const prev = new Float32Array(bins);

    for (let pos = 0; pos + N <= total; pos += hop) {
      for (let i = 0; i < N; i++) { re[i] = x[pos + i] * win[i]; im[i] = 0; }
      fft(re, im, false);
      for (let k = 0; k < bins; k++) raw[k] = Math.hypot(re[k], im[k]) > thresh[k] ? 1 : 0;
      for (let k = 0; k < bins; k++) {
        // smooth across neighbouring frequencies
        let s = 0, c = 0;
        for (let j = k - 2; j <= k + 2; j++) if (j >= 0 && j < bins) { s += raw[j]; c++; }
        let m = s / c;
        // smooth over time (fast open, slower close) to avoid "watery" artefacts
        m = Math.max(m, prev[k] * 0.6);
        prev[k] = m;
        const g = floor + (1 - floor) * m;
        re[k] *= g; im[k] *= g;
        if (k > 0 && k < N / 2) { re[N - k] *= g; im[N - k] *= g; }
      }
      fft(re, im, true);
      for (let i = 0; i < N; i++) {
        out[pos + i] += re[i] * win[i];
        wsum[pos + i] += win[i] * win[i];
      }
    }
    const result = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const w = wsum[i + N];
      result[i] = w > 1e-6 ? out[i + N] / w : 0;
    }
    return result;
  }

  /** Find the quietest stretch (that isn't pure digital silence) to use as a noise sample. */
  function findQuietest(samples, sr, seconds) {
    const frame = Math.max(1, Math.round(sr * 0.05));
    const nFrames = Math.floor(samples.length / frame);
    const want = Math.max(1, Math.round((seconds || 0.5) / 0.05));
    if (nFrames <= want) return samples.subarray(0, samples.length);
    const energy = new Float64Array(nFrames);
    for (let f = 0; f < nFrames; f++) {
      let s = 0;
      for (let i = f * frame, e = i + frame; i < e; i++) s += samples[i] * samples[i];
      energy[f] = s / frame;
    }
    let best = -1, bestVal = Infinity, run = 0;
    for (let f = 0; f < want; f++) run += energy[f];
    for (let f = 0; f + want <= nFrames; f++) {
      if (f > 0) run += energy[f + want - 1] - energy[f - 1];
      if (run / want > 1e-10 && run < bestVal) { bestVal = run; best = f; }
    }
    if (best < 0) best = 0;
    return samples.subarray(best * frame, (best + want) * frame);
  }

  /**
   * Echo (room sound) reduction: suppress late reverberation.
   *
   * In a room, every sound keeps ringing for a while and dies away at a steady rate (the "reverb time",
   * how long it takes to fade by 60 dB). So the echo we hear now is roughly what was heard ~50 ms ago,
   * turned down by how much the room has faded since then. For each slice and frequency we estimate that
   * echo part and remove it (spectral subtraction), never cutting more than `floor` so voices stay natural.
   * Method after Lebart, Boucher & Denbigh (2001), "A new method based on spectral subtraction for speech
   * dereverberation".
   *
   * strength: 'gentle' | 'medium' | 'strong' — assumed reverb time (T60), how much more than the estimate
   * to remove (over-subtraction) and the deepest cut allowed (floor).
   */
  const ECHO = {
    gentle: { T60: 0.4, over: 1.0, floor: 0.25 },  // deepest cut −12 dB
    medium: { T60: 0.6, over: 1.5, floor: 0.15 },  // −16.5 dB
    strong: { T60: 0.9, over: 2.0, floor: 0.1 },   // −20 dB
  };
  function dereverb(samples, sr, strength) {
    const cfg = ECHO[strength] || ECHO.medium;
    const T60 = cfg.T60;
    const N = frameSizeFor(sr);
    const hop = N / 4;
    const bins = N / 2 + 1;
    const { win } = getTables(N);
    const D = Math.max(1, Math.round((0.05 * sr) / hop));      // late echo starts ~50 ms after the sound
    const decayPerSec = (3 * Math.log(10)) / T60;               // fading rate of the room (power falls 60 dB in T60)
    const decay = Math.exp(-2 * decayPerSec * (D * hop) / sr);  // how much it has faded after D slices
    const floor = cfg.floor;                                    // never turn anything down further than this

    const total = samples.length + 2 * N;
    const x = new Float32Array(total);
    x.set(samples, N);
    const out = new Float32Array(total);
    const wsum = new Float32Array(total);
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    const history = Array.from({ length: D }, () => new Float32Array(bins)); // smoothed power, last D slices
    const smooth = new Float32Array(bins);
    const prevGain = new Float32Array(bins).fill(1);
    let frame = 0;

    for (let pos = 0; pos + N <= total; pos += hop, frame++) {
      for (let i = 0; i < N; i++) { re[i] = x[pos + i] * win[i]; im[i] = 0; }
      fft(re, im, false);
      const past = history[frame % D]; // power from D slices ago
      for (let k = 0; k < bins; k++) {
        const p = re[k] * re[k] + im[k] * im[k];
        const echo = cfg.over * decay * past[k];
        let gain = Math.sqrt(Math.max(floor * floor, 1 - echo / (p + 1e-12)));
        // open quickly (new sounds), close more slowly (avoids "watery" artefacts)
        if (gain < prevGain[k]) gain = 0.6 * prevGain[k] + 0.4 * gain;
        prevGain[k] = gain;
        smooth[k] = 0.5 * smooth[k] + 0.5 * p;
        re[k] *= gain; im[k] *= gain;
        if (k > 0 && k < N / 2) { re[N - k] *= gain; im[N - k] *= gain; }
      }
      past.set(smooth); // becomes "D slices ago" for the slice D steps from now
      fft(re, im, true);
      for (let i = 0; i < N; i++) {
        out[pos + i] += re[i] * win[i];
        wsum[pos + i] += win[i] * win[i];
      }
    }
    const result = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const w = wsum[i + N];
      result[i] = w > 1e-6 ? out[i + N] / w : 0;
    }
    return result;
  }

  SAT.denoise = { buildProfile, reduce, findQuietest, fft, dereverb, ECHO };
})();
