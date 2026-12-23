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

  // ---------------------------------------------------------------- slicing at pauses
  // Everything below works on 10 ms "frames" of loudness (dB). A "run" is [firstFrame, endFrame)
  // of speech; the gaps between runs are pauses.
  const STEP = 0.01;

  /** Speech runs: frames louder than `thr`, joined across pauses shorter than `minGap`, dropping runs shorter than `minLen`. */
  function speechRuns(db, thr, minGap, minLen) {
    const runs = [];
    let s = -1;
    for (let i = 0; i < db.length; i++) {
      const voiced = db[i] > thr;
      if (voiced && s < 0) s = i;
      if (!voiced && s >= 0) { runs.push([s, i]); s = -1; }
    }
    if (s >= 0) runs.push([s, db.length]);
    const merged = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && r[0] - last[1] < minGap) last[1] = r[1];
      else merged.push(r.slice());
    }
    return merged.filter((r) => r[1] - r[0] >= minLen);
  }

  /**
   * Mark the clips worth a listen ("check"). People pause clearly longer between sentences than between words,
   * so, compared with this recording's typical pause between clips (the median):
   *   - a clip that contains a pause longer than 45% of it probably holds two sentences;
   *   - a cut made at a pause shorter than 45% of it probably splits a sentence (both clips are marked).
   * Clips made by forced merging or splitting are marked too.
   * With fewer than 4 clips there is no "typical" pause, so instead each clip is compared with ordinary pause
   * detection (`minLen` frames shortest clip, at most 0.6 s pause): joining or splitting its sentences marks it.
   */
  function markUncertain(db, runs, thr, gap, minLen) {
    if (runs.length < 4) {
      const plain = speechRuns(db, thr, Math.min(gap, 0.6) / STEP, minLen);
      const overlaps = (a, b) => a[0] < b[1] && b[0] < a[1];
      for (const r of runs) {
        const hits = plain.filter((p) => overlaps(p, r));
        if (hits.length > 1) r.forced = true;
        else if (hits.length === 1 && runs.filter((o) => overlaps(o, hits[0])).length > 1) r.forced = true;
      }
      return;
    }
    const gaps = [];
    for (let i = 0; i < runs.length - 1; i++) gaps.push(runs[i + 1][0] - runs[i][1]);
    const typical = gaps.slice().sort((x, y) => x - y)[Math.floor(gaps.length / 2)];
    const limit = typical * 0.45;
    runs.forEach((r, i) => {
      // longest quiet stretch inside the clip
      let run = 0, longest = 0;
      for (let f = r[0]; f < r[1]; f++) {
        if (db[f] <= thr) { run++; if (run > longest) longest = run; } else run = 0;
      }
      if (longest > limit) r.forced = true;
      if (i < runs.length - 1 && gaps[i] < limit) { r.forced = true; runs[i + 1].forced = true; }
    });
  }

  /**
   * Soft beginnings and endings (a quiet first or last word) often fall just under the silence level.
   * Stretch each run's edges outwards while the sound is no more than 10 dB under the level, by up to 0.4 s,
   * never past the middle of the pause to the neighbouring run.
   */
  function extendEdges(db, runs, thr) {
    const low = thr - 10, maxExt = 40;
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      const minA = i > 0 ? Math.ceil((runs[i - 1][1] + r[0]) / 2) : 0;
      const maxB = i < runs.length - 1 ? Math.floor((r[1] + runs[i + 1][0]) / 2) : db.length;
      let a = r[0], b = r[1];
      while (a - 1 >= minA && r[0] - (a - 1) <= maxExt && db[a - 1] > low) a--;
      while (b < maxB && b + 1 - r[1] <= maxExt && db[b] > low) b++;
      r[0] = a; r[1] = b;
    }
    return runs;
  }

  /** Runs (frames) → clips (seconds), widened by `pad` but never past the middle of the pause to the next clip. */
  function runsToClips(runs, dur, pad) {
    return runs.map((r, i) => {
      const prevEnd = i > 0 ? runs[i - 1][1] * STEP : 0;
      const nextStart = i < runs.length - 1 ? runs[i + 1][0] * STEP : dur;
      const a = r[0] * STEP, b = r[1] * STEP;
      const clip = {
        start: Math.max(0, a - pad, i > 0 ? (prevEnd + a) / 2 : 0),
        end: Math.min(dur, b + pad, i < runs.length - 1 ? (b + nextStart) / 2 : dur),
      };
      if (r.forced) clip.forced = true;
      return clip;
    });
  }

  /**
   * Where inside a run is the best place to cut it in two? The quietest 0.3 s stretch (a gap between words),
   * keeping at least `minLen` frames on each side. When nothing is clearly quieter, a small preference
   * (up to 3 dB) for the middle keeps both halves a similar length. Returns a frame index, or -1 if too short.
   */
  function quietestCut(db, run, minLen) {
    const w = 15; // half-window: 15 frames = 0.15 s each side
    const lo = run[0] + minLen, hi = run[1] - minLen;
    if (hi <= lo) return -1;
    const mid = (run[0] + run[1]) / 2, half = (run[1] - run[0]) / 2;
    const at = (i) => (i >= 0 && i < db.length ? db[i] : -120);
    let best = -1, bestScore = Infinity, sum = 0;
    for (let i = lo - w; i < lo + w; i++) sum += at(i);
    for (let i = lo; i < hi; i++) {
      if (i > lo) sum += at(i + w - 1) - at(i - w - 1);
      const score = sum / (2 * w) + 3 * Math.abs(i - mid) / half;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  /** Split where there are pauses, with fixed settings. Returns [{start, end}] in seconds. */
  function autoSplit(samples, sr, opts) {
    const db = frameDb(samples, sr, STEP);
    const runs = speechRuns(db, opts.thresholdDb, opts.minSilence / STEP, opts.minSpeech / STEP);
    extendEdges(db, runs, opts.thresholdDb);
    return runsToClips(runs, samples.length / sr, opts.pad);
  }

  /**
   * The automatic slicer: one clip per sentence.
   *   opts.target   — expected number of clips (0 = no target). The slicer tries silence levels and pause lengths
   *                   to get as close as possible, then merges the closest clips / splits the longest at its
   *                   quietest point to hit the number exactly. Clips that look uncertain (see markUncertain)
   *                   are marked `forced`, so people can listen to those first.
   *   opts.maxLen   — longest allowed clip in seconds (0 = no limit); longer ones are cut at their quietest point.
   *   opts.minSpeech, opts.pad — as in autoSplit. opts.thresholdDb / opts.minSilence — used when there is no target.
   * Returns { clips, thresholdDb, minSilence, forced }.
   */
  function autoSlice(samples, sr, opts) {
    const db = frameDb(samples, sr, STEP);
    const dur = samples.length / sr;
    const minLen = Math.max(1, Math.round((opts.minSpeech || 0.5) / STEP));
    const base = opts.thresholdDb != null ? opts.thresholdDb : suggestThreshold(samples, sr);
    let thr = base;
    let gap = opts.minSilence || 0.6;
    let runs;

    if (opts.target > 0) {
      // search: which silence level and pause length give a count closest to the target?
      // ties go to settings closest to the usual ones (base level, 0.6 s pause)
      // never search below the background noise (+6 dB), or the hiss itself starts to count as speech
      const sorted = Array.from(db).filter((d) => d > -110).sort((x, y) => x - y);
      const noiseFloor = sorted.length ? sorted[Math.floor(sorted.length * 0.1)] : -90;
      const lowest = Math.max(base - 12, Math.ceil(noiseFloor + 6));
      let bestScore = Infinity;
      for (let t = Math.min(lowest, base); t <= base + 12; t++) {
        for (const g of [0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.3, 1.7]) {
          const r = speechRuns(db, t, g / STEP, minLen);
          const score = Math.abs(r.length - opts.target) * 100 + Math.abs(t - base) / 6 + Math.abs(g - 0.6);
          if (score < bestScore) { bestScore = score; thr = t; gap = g; runs = r; }
        }
      }
    } else {
      runs = speechRuns(db, thr, gap / STEP, minLen);
    }
    runs = runs.map((r) => r.slice());

    const splitRun = (idx) => {
      const r = runs[idx];
      const cut = quietestCut(db, r, minLen);
      if (cut < 0) return false;
      const left = [r[0], cut], right = [cut, r[1]];
      left.forced = right.forced = true;
      runs.splice(idx, 1, left, right);
      return true;
    };

    // too long → cut at the quietest point (repeat until every clip fits)
    if (opts.maxLen > 0) {
      const maxFrames = opts.maxLen / STEP;
      for (let i = 0, guard = 0; i < runs.length && guard < 10000; guard++) {
        if (runs[i][1] - runs[i][0] > maxFrames && splitRun(i)) continue;
        i++;
      }
    }

    // hit the target exactly
    if (opts.target > 0) {
      while (runs.length > opts.target && runs.length > 1) {
        // merge the two clips with the shortest pause between them
        let k = 0, smallest = Infinity;
        for (let i = 0; i < runs.length - 1; i++) {
          const g = runs[i + 1][0] - runs[i][1];
          if (g < smallest) { smallest = g; k = i; }
        }
        const merged = [runs[k][0], runs[k + 1][1]];
        merged.forced = true;
        runs.splice(k, 2, merged);
      }
      while (runs.length < opts.target && runs.length) {
        // split the longest clip
        let k = 0;
        for (let i = 1; i < runs.length; i++) if (runs[i][1] - runs[i][0] > runs[k][1] - runs[k][0]) k = i;
        if (!splitRun(k)) break;
      }
    }

    markUncertain(db, runs, thr, gap, minLen);
    extendEdges(db, runs, thr);
    const clips = runsToClips(runs, dur, opts.pad || 0);
    return { clips, thresholdDb: thr, minSilence: gap, forced: clips.filter((c) => c.forced).length };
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
    if (opts.dereverb) x = SAT.denoise.dereverb(x, sr, opts.dereverbStrength);
    if (opts.trim) x = trimSilence(x, sr);
    let outSr = sr;
    if (opts.rate && opts.rate !== sr) { x = await resample(x, sr, opts.rate); outSr = opts.rate; }
    if (opts.normalize) normalize(x, -1);
    fade(x, outSr, 0.005);
    return { samples: x, sr: outSr };
  }

  // ---------------------------------------------------------------- cutting to match a text
  /**
   * How long a sentence should take to say, in arbitrary units: its letters and digits, plus a little for every
   * sentence (very short sentences still take a moment). Works across scripts (\p{L} = any letter).
   */
  function textWeight(text) {
    const letters = (String(text || '').match(/[\p{L}\p{N}]/gu) || []).length;
    return Math.max(1, letters) + 4;
  }

  /**
   * Cut a recording into exactly weights.length clips, one per sentence, using the text as a guide.
   *
   * 1. Find every stretch of speech, joining only very short gaps (inside words): a list of "runs" with the
   *    gaps between them. Every gap is a place where a cut could go.
   * 2. Choose which gaps to cut at with dynamic programming, scoring each choice by
   *      – how well each clip's length matches its sentence's expected length (weight × speaking rate),
   *      – a reward for cutting at long pauses,
   *      – a penalty for leaving long pauses inside a clip.
   *    The speaking rate is estimated from the whole recording, then re-estimated from the first result.
   * 3. Pad the clips (as Auto-slice does) and report, for each clip, how well its length fits its text.
   *
   * Returns { clips: [{ start, end, fit, weak }], thresholdDb } — fit = actual / expected length (1 = perfect),
   * weak = placed on a short pause or with a poor length fit. Falls back to autoSlice if there is too little speech.
   */
  function alignToText(samples, sr, weights, opts) {
    opts = opts || {};
    const N = weights.length;
    const db = frameDb(samples, sr, STEP);
    const dur = samples.length / sr;
    const thr = opts.thresholdDb != null ? opts.thresholdDb : suggestThreshold(samples, sr);
    const runs = speechRuns(db, thr, Math.round(0.12 / STEP), Math.round(0.05 / STEP)).map((r) => r.slice());
    if (!N) return { clips: [], thresholdDb: thr };
    if (runs.length < N) {
      const r = autoSlice(samples, sr, { target: N, minSpeech: 0.3, pad: opts.pad || 0.15 });
      return { clips: r.clips, thresholdDb: r.thresholdDb, fallback: true };
    }
    const R = runs.length;
    const gapSec = new Float64Array(R); // gapSec[j] = pause after run j
    for (let j = 0; j < R - 1; j++) gapSec[j] = (runs[j + 1][0] - runs[j][1]) * STEP;
    // prefix sums of "too long for inside a sentence" pause time, to price long pauses left inside a clip
    const longInside = new Float64Array(R + 1);
    for (let j = 0; j < R - 1; j++) longInside[j + 1] = longInside[j] + Math.max(0, gapSec[j] - 0.45);
    longInside[R] = longInside[R - 1];
    const totalW = weights.reduce((s, w) => s + w, 0);
    const speechSec = (runs[R - 1][1] - runs[0][0]) * STEP;
    // weights of the three scores: length fit, reward for cutting at a long pause, penalty for long pauses inside
    // (tuned on simulated recordings: tests/slicer-accuracy.test.js has the text-guided measurement)
    const A = opts.fitWeight != null ? opts.fitWeight : 1.0;
    const C = opts.pauseWeight != null ? opts.pauseWeight : 0.15;
    const D = opts.insideWeight != null ? opts.insideWeight : 0.5;

    const solve = (rate) => {
      const INF = 1e18;
      let prev = new Float64Array(R).fill(INF); // prev[b] = best cost with the previous sentence ending at run b
      const back = Array.from({ length: N }, () => new Int32Array(R).fill(-1));
      let cur;
      for (let k = 0; k < N; k++) {
        cur = new Float64Array(R).fill(INF);
        const expect = weights[k] * rate;
        for (let b = k; b <= R - (N - k); b++) {
          // sentence k = runs a..b; a goes back while the clip is not absurdly long
          for (let a = b; a >= k; a--) {
            const len = (runs[b][1] - runs[a][0]) * STEP;
            if (len > expect * 4 + 1) break;
            if (len < expect * 0.2 - 0.3) continue;
            const before = k === 0 ? (a === 0 ? 0 : INF) : prev[a - 1];
            if (before >= INF) continue;
            const ratio = Math.log((len + 0.15) / (expect + 0.15));
            let cost = before + A * ratio * ratio + D * (longInside[b] - longInside[a]);
            if (k > 0) cost -= C * Math.log(Math.max(0.05, Math.min(gapSec[a - 1], 2)) / 0.3); // cut at the pause before run a
            if (cost < cur[b]) { cur[b] = cost; back[k][b] = a; }
          }
        }
        prev = cur;
      }
      if (prev[R - 1] >= INF) return null;
      const segs = [];
      for (let k = N - 1, b = R - 1; k >= 0; k--) {
        const a = back[k][b];
        segs.unshift([a, b]);
        b = a - 1;
      }
      return segs;
    };

    // first guess: speaking rate with ~15% of the time being pauses between sentences
    let rate = (speechSec * 0.85) / totalW;
    let segs = solve(rate);
    if (!segs) {
      const r = autoSlice(samples, sr, { target: N, minSpeech: 0.3, pad: opts.pad || 0.15 });
      return { clips: r.clips, thresholdDb: r.thresholdDb, fallback: true };
    }
    // better guess: the typical (median) rate of the first result, then solve again
    const rates = segs.map(([a, b], k) => ((runs[b][1] - runs[a][0]) * STEP) / weights[k]).sort((x, y) => x - y);
    rate = rates[Math.floor(rates.length / 2)] || rate;
    segs = solve(rate) || segs;

    // How sure is each cut? Try moving it one pause earlier or later: if the two clips around it would score almost
    // as well, the cut is a guess between neighbouring pauses — mark both clips so they get listened to.
    const segCost = (k, a, b) => {
      const len = (runs[b][1] - runs[a][0]) * STEP, expect = weights[k] * rate;
      const ratio = Math.log((len + 0.15) / (expect + 0.15));
      return A * ratio * ratio + D * (longInside[b] - longInside[a]);
    };
    const cutCost = (a) => -C * Math.log(Math.max(0.05, Math.min(gapSec[a - 1], 2)) / 0.3);
    const unsure = new Array(N).fill(false);
    for (let k = 1; k < N; k++) {
      const [a1, b1] = segs[k - 1], [a2, b2] = segs[k];
      const here = segCost(k - 1, a1, b1) + segCost(k, a2, b2) + cutCost(a2);
      let alt = Infinity;
      if (b1 - 1 >= a1) alt = Math.min(alt, segCost(k - 1, a1, b1 - 1) + segCost(k, a2 - 1, b2) + cutCost(a2 - 1));
      if (a2 + 1 <= b2) alt = Math.min(alt, segCost(k - 1, a1, b1 + 1) + segCost(k, a2 + 1, b2) + cutCost(a2 + 1));
      if (alt - here < (opts.sureMargin != null ? opts.sureMargin : 0.12)) unsure[k - 1] = unsure[k] = true;
    }

    const spans = segs.map(([a, b]) => [runs[a][0], runs[b][1]]);
    extendEdges(db, spans, thr);
    const clips = runsToClips(spans, dur, opts.pad != null ? opts.pad : 0.15);
    segs.forEach(([a], k) => {
      const len = (spans[k][1] - spans[k][0]) * STEP;
      const fit = len / (weights[k] * rate);
      clips[k].fit = fit;
      clips[k].unsure = unsure[k];
      clips[k].weak = unsure[k] || fit > 1.8 || fit < 0.55;
    });
    return { clips, thresholdDb: thr, rate };
  }

  SAT.audio = {
    decodeFile, toBuffer, resample, encodeWav, frameDb, suggestThreshold, textWeight, alignToText,
    autoSplit, autoSlice, highpass, trimSilence, normalize, fade, process, render,
  };
})();
