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
  // ---------- text-guided cutting (SAT.audio.alignToText): recordings with text, normal and hard ----------
  //   hard = a third of the sentence pauses are very short (0.18–0.4 s) and some sentences have a comma pause
  const textRows = await page.evaluate(() => {
    const out = [];
    for (const hard of [false, true]) for (let seed = 1; seed <= 6; seed++) {
      let x = seed * 7919 + (hard ? 31 : 0); const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
      const sr = 16000, sentences = [], texts = [];
      let t = 1;
      for (let s = 0; s < 40; s++) {
        const words = Array.from({ length: 2 + Math.floor(rnd() * 9) }, () => 2 + Math.floor(rnd() * 8));
        texts.push(words.map((l) => 'a'.repeat(l)).join(' '));
        const speaker = 0.8 + rnd() * 0.4, ws = [];
        words.forEach((l, i) => {
          const wl = Math.max(0.12, l * 0.065 * speaker * (0.75 + rnd() * 0.5));
          ws.push([t, t + wl]); t += wl;
          if (i < words.length - 1) t += hard && rnd() < 0.12 ? 0.3 + rnd() * 0.3 : 0.05 + rnd() * 0.2;
        });
        sentences.push({ start: ws[0][0], end: ws[ws.length - 1][1], ws });
        t += hard && rnd() < 0.35 ? 0.18 + rnd() * 0.22 : 0.45 + rnd() * 1.0;
      }
      const a = new Float32Array(Math.ceil((t + 1) * sr));
      for (const s of sentences) {
        const gain = Math.pow(10, (rnd() * 10 - 5) / 20) * 0.3;
        for (const [u, v] of s.ws) { const f = 110 + rnd() * 150, wl = v - u;
          for (let i = Math.floor(u * sr); i < Math.floor(v * sr); i++) a[i] += gain * Math.sin(Math.PI * (i / sr - u) / wl) * (Math.sin(2 * Math.PI * f * i / sr) + 0.4 * Math.sin(2 * Math.PI * 2.7 * f * i / sr)); }
      }
      for (let i = 0; i < a.length; i++) a[i] += (rnd() * 2 - 1) * 0.004;
      const right = (c) => sentences.filter((s) => s.start >= c.start - 0.02 && s.end <= c.end + 0.02).length === 1 && sentences.filter((s) => s.start < c.end && s.end > c.start).length === 1;
      const count = SAT.audio.autoSlice(a, sr, { target: 40, minSpeech: 0.3, pad: 0.15, minSilence: 0.6 }).clips.filter(right).length;
      const al = SAT.audio.alignToText(a, sr, texts.map(SAT.audio.textWeight), { pad: 0.15 }).clips;
      const wrong = al.filter((c) => !right(c));
      out.push({ hard, seed, count, text: al.length - wrong.length, wrong: wrong.length, caught: wrong.filter((c) => c.weak).length, flagged: al.filter((c) => c.weak).length });
    }
    return out;
  });
  await browser.close();

  console.log('Text-guided cutting (40 sentences each):');
  for (const r of textRows) console.log(`  ${r.hard ? 'hard  ' : 'normal'} ${r.seed}: pauses only ${r.count}/40 · with the text ${r.text}/40 (${r.caught} of ${r.wrong} mistakes flagged, ${r.flagged} flagged in all)`);
  const normalText = textRows.filter((r) => !r.hard).reduce((s, r) => s + r.text, 0) / 6;
  const hardText = textRows.filter((r) => r.hard).reduce((s, r) => s + r.text, 0) / 6;
  const hardCount = textRows.filter((r) => r.hard).reduce((s, r) => s + r.count, 0) / 6;
  console.log(`  average — normal: ${normalText.toFixed(1)}/40; hard: ${hardText.toFixed(1)}/40 with the text vs ${hardCount.toFixed(1)}/40 by pauses only\n`);
  let textFail = false;
  if (normalText < 39.5) { console.log('FAIL: text-guided cutting dropped below 39.5/40 on normal recordings.'); textFail = true; }
  if (hardText < 30) { console.log('FAIL: text-guided cutting dropped below 30/40 on hard recordings.'); textFail = true; }

  for (const r of rows) {
    console.log(`recording ${r.seed}: no count → ${r.none.ok}/40 right | count 40 → ${r.exact.ok}/40 right, ${r.exact.marked} marked | ` +
      `count 39 → ${r.under.wrong} wrong, ${r.under.wrongMarked} of them marked | count 42 → ${r.over.wrong} wrong, ${r.over.wrongMarked} of them marked`);
  }
  const avg = rows.reduce((s, r) => s + r.exact.ok, 0) / rows.length;
  console.log(`\nWith the right count: ${avg.toFixed(1)}/40 right on average.`);
  if (avg < 39) { console.log('FAIL: accuracy dropped below 39/40.'); process.exit(1); }
  if (textFail) process.exit(1);
  console.log('PASS');
})();
