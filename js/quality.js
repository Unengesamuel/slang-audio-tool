/* Quality checks for training clips.

   measure(samples, sr) looks at one clip and returns numbers (levels in dBFS: 0 = the loudest a file can hold).
   judge(m, ctx) turns those numbers into issues, each with a level:
     'problem' — the clip is probably not usable as it is (distorted, silent, far too short, very noisy, very quiet)
     'warning' — worth a listen (quiet, noisy, maybe cut off, much shorter/longer than the other clips)

   All limits are in LIMITS below, so they can be tuned in one place. The clip is measured as recorded,
   before any clean-up, because that is what tells us whether the recording itself is good. */
(function () {
  const SAT = (window.SAT = window.SAT || {});

  const LIMITS = {
    clipLevel: 0.97,          // a sample this close to full scale counts as "at the limit"
    clipRun: 3,               // …and this many such samples in a row means the waveform was flattened (clipping)
    distortedRuns: 3,         // flattened places → problem (1–2 → warning)
    quietWarnDb: -35,         // speech level below this → "quiet"
    quietProblemDb: -45,      // …below this → "very quiet"
    noisyWarnDb: 20,          // speech less than this many dB above the background → "noisy"
    noisyProblemDb: 12,       // …less than this → "very noisy"
    minSpeechShare: 0.15,     // less than this share of the clip clearly above the background → "no speech"
    tooShortSec: 0.5,         // shorter than this → "very short" (problem)
    shortVsTypical: 0.35,     // shorter than this × the typical clip → "short" (warning)
    longVsTypical: 2.5,       // longer than this × the typical clip (and over longMinSec) → "long" (warning)
    longMinSec: 5,
    edgeDb: 6,                // first/last 40 ms within this many dB of the speech level → "may be cut off"
  };
  const FRAME = 0.02;

  function measure(samples, sr) {
    const n = samples.length;
    const duration = n / sr;
    const hop = Math.max(1, Math.round(sr * FRAME));
    const frames = Math.max(1, Math.floor(n / hop));
    const db = new Float32Array(frames);
    let peak = 0;
    for (let f = 0; f < frames; f++) {
      let s = 0;
      for (let i = f * hop, e = Math.min(n, i + hop); i < e; i++) {
        const v = samples[i];
        s += v * v;
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
      db[f] = 10 * Math.log10(s / hop + 1e-12);
    }
    // flattened tops: runs of samples stuck at (nearly) full scale
    let clippedRuns = 0, run = 0;
    for (let i = 0; i < n; i++) {
      const a = samples[i] < 0 ? -samples[i] : samples[i];
      if (a >= LIMITS.clipLevel) { run++; if (run === LIMITS.clipRun) clippedRuns++; } else run = 0;
    }
    const sorted = Array.from(db).sort((a, b) => a - b);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    const noiseDb = pct(0.1);
    // speech level: energy average of the loudest 30% of the clip
    const top = sorted.slice(Math.floor(sorted.length * 0.7));
    const speechDb = 10 * Math.log10(top.reduce((s, d) => s + Math.pow(10, d / 10), 0) / Math.max(1, top.length) + 1e-12);
    const speechShare = Array.from(db).filter((d) => d > noiseDb + 10).length / frames;
    const edgeFrames = Math.max(1, Math.round(0.04 / FRAME));
    const maxOf = (a, b) => { let m = -120; for (let f = a; f < b; f++) if (db[f] > m) m = db[f]; return m; };
    return {
      duration, peakDb: 20 * Math.log10(peak + 1e-12), speechDb, noiseDb, snrDb: speechDb - noiseDb, clippedRuns, speechShare,
      startDb: maxOf(0, Math.min(frames, edgeFrames)), endDb: maxOf(Math.max(0, frames - edgeFrames), frames),
    };
  }

  /** ctx.typical = the typical (median) clip length in this set, in seconds (optional). */
  function judge(m, ctx) {
    const L = LIMITS, issues = [];
    const add = (code, level, label, advice) => issues.push({ code, level, label, advice });
    if (m.clippedRuns >= L.distortedRuns) add('distorted', 'problem', 'Distorted', 'The recording was too loud, so the sound is flattened. This cannot be repaired — record this sentence again, a little further from the microphone.');
    else if (m.clippedRuns > 0) add('distorted', 'warning', 'Slightly distorted', 'The recording touched its loudest limit. Listen for a crackle; if you hear one, record it again.');
    const silent = m.speechShare < L.minSpeechShare || m.snrDb < 6;
    if (silent) add('silent', 'problem', 'No speech', 'This clip is mostly silence or background. Delete it, or move its edges onto the sentence.');
    if (!silent) {
      if (m.snrDb < L.noisyProblemDb) add('noisy', 'problem', 'Very noisy', 'The voice is barely louder than the background. Try “Reduce background noise”, or record it again somewhere quieter.');
      else if (m.snrDb < L.noisyWarnDb) add('noisy', 'warning', 'Noisy', 'There is a lot of background sound. “Reduce background noise” in Output settings can help.');
    }
    if (m.speechDb < L.quietProblemDb) add('quiet', 'problem', 'Very quiet', 'The voice is very quiet. Evening out the volume will also make the background louder — recording it again closer to the microphone is better.');
    else if (m.speechDb < L.quietWarnDb) add('quiet', 'warning', 'Quiet', 'The voice is quiet. It will be made louder on export (“Even out volume”), but noise gets louder too.');
    if (m.duration < L.tooShortSec) add('short', 'problem', 'Very short', 'This clip is very short — it may be a cough, a click or half a word. Delete it or join it with its neighbour.');
    else if (ctx && ctx.typical && m.duration < ctx.typical * L.shortVsTypical) add('short', 'warning', 'Short', 'Much shorter than the other clips. It may be only part of a sentence.');
    if (ctx && ctx.typical && m.duration > ctx.typical * L.longVsTypical && m.duration > L.longMinSec) add('long', 'warning', 'Long', 'Much longer than the other clips. It may hold two sentences — listen, and use Split if so.');
    if (!silent) {
      if (m.startDb > m.speechDb - L.edgeDb) add('cut-start', 'warning', 'Cut off at start', 'The sound is already loud at the very start, so the first word may be cut. Use “Hear start” and move the start a little earlier.');
      if (m.endDb > m.speechDb - L.edgeDb) add('cut-end', 'warning', 'Cut off at end', 'The sound is still loud at the very end, so the last word may be cut. Use “Hear end” and move the end a little later.');
    }
    const level = issues.some((i) => i.level === 'problem') ? 'problem' : issues.length ? 'warning' : 'ok';
    return { level, issues };
  }

  const median = (arr) => {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };

  SAT.quality = { measure, judge, median, LIMITS };
})();
