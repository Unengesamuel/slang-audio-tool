/*
 * Quality checks (js/quality.js): known-bad clips must be flagged, normal sentences must not be.
 * Also checks the labels, the "only clips that need attention" filter and metadata.csv in the app.   (part of `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serveApp, writeWav, checker } = require('./helpers');

const check = checker();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slang-audio-quality-'));
// a folder of 4 clips: two good, one overloaded (distorted), one with no speech
const speech = (t) => t > 0.3 && t < 1.7;
const files = [
  ['01_good.wav', speech, {}],
  ['02_good.wav', speech, {}],
  ['03_distorted.wav', speech, { amp: 3 }],
  ['04_silence.wav', () => false, {}],
].map(([name, fn, opts]) => { const f = path.join(TMP, name); writeWav(f, 2, 16000, fn, opts); return f; });

(async () => {
  const { server, url } = await serveApp();
  const browser = await chromium.launch();
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  try {
    await page.goto(url);

    // ---------- the checks themselves, on made-up clips with known faults ----------
    const r = await page.evaluate(() => {
      let x = 11; const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
      const sr = 16000;
      // speech-like clip: 0.15 s quiet, words with short gaps, 0.15 s quiet
      const make = ({ gain = 0.3, noise = 0.003, dur = 2.4, lead = 0.15, tail = 0.15, clip = false } = {}) => {
        const n = Math.round(dur * sr), a = new Float32Array(n);
        let t = lead;
        while (t < dur - tail - 0.15) {
          const wl = Math.min(0.2 + rnd() * 0.3, dur - tail - t), f = 120 + rnd() * 150;
          for (let i = Math.floor(t * sr); i < Math.floor((t + wl) * sr); i++) {
            const env = Math.sin((Math.PI * (i / sr - t)) / wl);
            a[i] += gain * env * (Math.sin((2 * Math.PI * f * i) / sr) + 0.4 * Math.sin((2 * Math.PI * 2.7 * f * i) / sr));
          }
          t += wl + 0.06 + rnd() * 0.15;
        }
        for (let i = 0; i < n; i++) { a[i] += (rnd() * 2 - 1) * noise; if (clip) a[i] = Math.max(-1, Math.min(1, a[i])); }
        return a;
      };
      const judge = (a, typical) => SAT.quality.judge(SAT.quality.measure(a, sr), { typical: typical || 2.4 });
      const codes = (q) => q.issues.map((i) => i.level + ':' + i.code).join(',') || 'ok';
      const out = {
        good: codes(judge(make())),
        quiet: codes(judge(make({ gain: 0.012, noise: 0.0001 }))),
        veryQuiet: codes(judge(make({ gain: 0.003, noise: 0.00002 }))),
        noisy: codes(judge(make({ noise: 0.04 }))),
        veryNoisy: codes(judge(make({ noise: 0.12 }))),
        distorted: codes(judge(make({ gain: 2.5, clip: true }))),
        silent: codes(judge(make({ gain: 0 }))),
        // a real cut-off goes through the middle of a word: start 0.1 s after the first word begins / end 0.1 s before the last one ends
        cutStart: (() => { const a = make(); let i = 0; while (Math.abs(a[i]) < 0.1) i++; return codes(judge(a.subarray(i + 0.1 * sr))); })(),
        cutEnd: (() => { const a = make(); let i = a.length - 1; while (Math.abs(a[i]) < 0.1) i--; return codes(judge(a.subarray(0, i - 0.1 * sr))); })(),
        tooShort: codes(judge(make({ dur: 0.4, lead: 0.05, tail: 0.05 }))),
        long: codes(judge(make({ dur: 9 }), 2.4)),
      };

      // false alarms: 40 normal sentences, cut by the auto-slicer, should almost all be "ok"
      const sentences = []; let t = 1;
      for (let s = 0; s < 40; s++) { const st = t; const w = 3 + Math.floor(rnd() * 6); for (let k = 0; k < w; k++) t += 0.2 + rnd() * 0.3 + (k < w - 1 ? 0.06 + rnd() * 0.2 : 0); sentences.push([st, t]); t += 0.45 + rnd() * 1.05; }
      const rec = new Float32Array(Math.ceil((t + 1) * sr));
      for (const [s0, s1] of sentences) {
        const gain = Math.pow(10, (rnd() * 12 - 6) / 20) * 0.3;
        let u = s0;
        while (u < s1 - 0.12) {
          const wl = Math.min(0.2 + rnd() * 0.3, s1 - u), f = 120 + rnd() * 150;
          for (let i = Math.floor(u * sr); i < Math.floor((u + wl) * sr); i++) rec[i] += gain * Math.sin((Math.PI * (i / sr - u)) / wl) * (Math.sin((2 * Math.PI * f * i) / sr) + 0.4 * Math.sin((2 * Math.PI * 2.7 * f * i) / sr));
          u += wl + 0.06 + rnd() * 0.2;
        }
      }
      for (let i = 0; i < rec.length; i++) rec[i] += (rnd() * 2 - 1) * 0.004;
      const sliced = SAT.audio.autoSlice(rec, sr, { target: 40, minSpeech: 0.5, pad: 0.15, minSilence: 0.6 }).clips;
      const typical = SAT.quality.median(sliced.map((c) => c.end - c.start));
      const flagged = sliced.map((c) => judge(rec.subarray(Math.floor(c.start * sr), Math.ceil(c.end * sr)), typical)).filter((q) => q.level !== 'ok');
      out.falseAlarms = flagged.length;
      out.falseAlarmLabels = flagged.map(codes).join(' | ');
      return out;
    });
    check('a normal clip is "ok"', r.good === 'ok', r.good);
    check('quiet voice → warning "Quiet"', r.quiet === 'warning:quiet', r.quiet);
    check('very quiet voice → problem', /problem:quiet/.test(r.veryQuiet), r.veryQuiet);
    check('noisy background → warning "Noisy"', r.noisy === 'warning:noisy', r.noisy);
    check('very noisy background → problem', /problem:noisy/.test(r.veryNoisy), r.veryNoisy);
    check('overloaded recording → problem "Distorted"', /problem:distorted/.test(r.distorted), r.distorted);
    check('no speech → problem "No speech"', /problem:silent/.test(r.silent), r.silent);
    check('speech right from the first moment → "Cut off at start"', r.cutStart === 'warning:cut-start', r.cutStart);
    check('speech up to the last moment → "Cut off at end"', /warning:cut-end/.test(r.cutEnd) && !/cut-start/.test(r.cutEnd), r.cutEnd);
    check('0.4 s clip → problem "Very short"', /problem:short/.test(r.tooShort), r.tooShort);
    check('clip far longer than the others → warning "Long"', /warning:long/.test(r.long), r.long);
    check('40 normal auto-sliced sentences: no false alarms', r.falseAlarms === 0, `${r.falseAlarms} flagged: ${r.falseAlarmLabels}`);

    // ---------- in the app ----------
    await page.setInputFiles('#cut-files', files);
    await page.waitForSelector('#cut-batch:not([hidden])');
    await page.waitForFunction(() => document.getElementById('overlay').hidden);
    const tags = await page.$$eval('#seg-list li[data-i]', (els) => els.map((e) => (e.querySelector('.qtag') || { textContent: '' }).textContent));
    check('labels: good, good, Distorted, No speech', tags[0] === '' && tags[1] === '' && /Distorted/.test(tags[2]) && /No speech/.test(tags[3]), JSON.stringify(tags));
    const summary = await page.textContent('#quality-summary');
    check('summary counts the clips', /2 good/.test(summary) && /2 problems/.test(summary), summary);
    await page.click('#seg-list li[data-i="2"] .seg-name');
    check('the clip editor explains the problem and what to do', /cannot be repaired/.test(await page.textContent('#seg-quality')));
    await page.click('label:has(> #quality-filter)');
    await page.click('#seg-list li[data-i="2"] .seg-name');
    const visible = await page.$$eval('#seg-list li[data-i]', (els) => els.filter((e) => getComputedStyle(e).display !== 'none').length);
    check('"Only clips that need attention" hides the good clips', visible === 2, `${visible} visible`);
    await page.keyboard.press('n'); // a folder has no waveform toolbar; N = next clip
    check('Next (N) jumps to the next clip that needs attention', (await page.evaluate(() => SAT.state.cut.selected)) === 3);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-cut')]);
    const zipPath = path.join(TMP, 'q.zip');
    await dl.saveAs(zipPath);
    const zip = fs.readFileSync(zipPath, 'utf8');
    check('metadata.csv has quality columns', /quality,quality_issues,voice_db,voice_above_background_db/.test(zip) && /,problem,Distorted/.test(zip));

    check('no JavaScript errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('test ran to the end', false, e.message.split('\n').slice(0, 12).join(' / '));
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  process.exit(check.report());
})();
