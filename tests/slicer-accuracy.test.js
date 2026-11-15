/*
 * Auto-slice accuracy check on simulated speech:   npm run test:slicer
 *
 * Builds 5 fake recordings of 40 "sentences" (3–8 word-like bursts each, 0.06–0.26 s between words,
 * 0.45–1.5 s between sentences, ±6 dB loudness, background hiss) and measures how many clips contain
 * exactly one whole sentence. Run it after changing anything in the slicer (js/audio.js).
 * Fails if, with the right expected count, fewer than 39 of 40 clips are right on average.
 */
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  const rows = await page.evaluate(() => {
    const out = [];
    for (let seed = 1; seed <= 5; seed++) {
      let x = seed * 9301;
      const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
      const sr = 16000, sentences = [];
      let t = 1.0;
      for (let s = 0; s < 40; s++) {
        const words = 3 + Math.floor(rnd() * 6), start = t;
        for (let w = 0; w < words; w++) t += 0.2 + rnd() * 0.3 + (w < words - 1 ? 0.06 + rnd() * 0.2 : 0);
        sentences.push([start, t]);
        t += 0.45 + rnd() * 1.05;
      }
      const a = new Float32Array(Math.ceil((t + 1) * sr));
      for (const sen of sentences) {
        const gain = Math.pow(10, (rnd() * 12 - 6) / 20) * 0.3;
        let u = sen[0], lastEnd = sen[0];
        while (u < sen[1] - 0.12) {
          const wl = Math.min(0.2 + rnd() * 0.3, sen[1] - u), f = 120 + rnd() * 150;
          lastEnd = u + wl;
          for (let i = Math.floor(u * sr); i < Math.floor((u + wl) * sr); i++) {
            const env = Math.sin((Math.PI * (i / sr - u)) / wl);
            a[i] += gain * env * (Math.sin((2 * Math.PI * f * i) / sr) + 0.4 * Math.sin((2 * Math.PI * 2.7 * f * i) / sr));
          }
          u += wl + 0.06 + rnd() * 0.2;
        }
        sen[1] = lastEnd; // the sentence ends where its last word ends
      }
      for (let i = 0; i < a.length; i++) a[i] += (rnd() * 2 - 1) * 0.004;

      const right = (c) =>
        sentences.filter(([s0, s1]) => s0 >= c.start - 0.02 && s1 <= c.end + 0.02).length === 1 &&
        sentences.filter(([s0, s1]) => s0 < c.end && s1 > c.start).length === 1;
      const run = (target) => {
        const r = SAT.audio.autoSlice(a, sr, { target, minSpeech: 0.5, pad: 0.15, minSilence: 0.6,
          thresholdDb: target ? undefined : SAT.audio.suggestThreshold(a, sr) });
        const wrong = r.clips.filter((c) => !right(c));
        return { n: r.clips.length, ok: r.clips.length - wrong.length, marked: r.forced, wrongMarked: wrong.filter((c) => c.forced).length, wrong: wrong.length };
      };
      out.push({ seed, none: run(0), exact: run(40), under: run(39), over: run(42) });
    }
    return out;
  });
  await browser.close();

  for (const r of rows) {
    console.log(`recording ${r.seed}: no count → ${r.none.ok}/40 right | count 40 → ${r.exact.ok}/40 right, ${r.exact.marked} marked | ` +
      `count 39 → ${r.under.wrong} wrong, ${r.under.wrongMarked} of them marked | count 42 → ${r.over.wrong} wrong, ${r.over.wrongMarked} of them marked`);
  }
  const avg = rows.reduce((s, r) => s + r.exact.ok, 0) / rows.length;
  console.log(`\nWith the right count: ${avg.toFixed(1)}/40 right on average.`);
  if (avg < 39) { console.log('FAIL: accuracy dropped below 39/40.'); process.exit(1); }
  console.log('PASS');
})();
