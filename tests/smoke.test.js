/*
 * Smoke test: opens the app in a headless browser and runs both workflows end to end.
 *
 *   npm install      (once — installs Playwright)
 *   npx playwright install chromium   (once — downloads the test browser)
 *   npm test
 *
 * It creates its own test audio, so no files are needed. Prints PASS/FAIL for each check
 * and exits with code 1 if anything failed.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slang-audio-test-'));

// ---------- tiny static file server for the app ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

// ---------- test audio: tones ("sentences") separated by quiet hiss ----------
function writeWav(file, seconds, sr, isSpeech) {
  const n = Math.round(seconds * sr);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = (Math.random() * 2 - 1) * 0.01;
    if (isSpeech(t)) v += 0.5 * Math.sin(2 * Math.PI * 300 * t);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}
const long = path.join(TMP, 'long.wav');
const speechAt = (t) => (t > 1 && t < 2.5) || (t > 4 && t < 5.5) || (t > 7 && t < 8.8);
writeWav(long, 10, 44100, speechAt);
const long2 = path.join(TMP, 'second recording.wav');
writeWav(long2, 10, 44100, speechAt);
const clipFiles = ['clip10', 'clip1', 'clip2'].map((n) => {
  const f = path.join(TMP, n + '.wav');
  writeWav(f, 0.8, 22050, () => true);
  return f;
});
// a folder of files that are already named with IDs (as if unzipped from an earlier export), with sub-folders
const namedDir = path.join(TMP, 'named');
fs.mkdirSync(path.join(namedDir, 'english'), { recursive: true });
const namedFiles = ['english/ANI_6062.wav', 'ANI_6061.wav'].map((n) => {
  const f = path.join(namedDir, n);
  writeWav(f, 0.6, 16000, () => true);
  return f;
});
const shorts = ['hello_en', 'greet_tiv', 'thanks_eng'].map((n) => {
  const f = path.join(TMP, n + '.wav');
  writeWav(f, 1, 44100, () => true);
  return f;
});

// ---------- checks ----------
let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  → ' + detail}`);
  if (!ok) failures++;
}
// Read file names out of a ZIP (central directory)
function zipNames(file) {
  const b = fs.readFileSync(file);
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = b.readUInt32LE(end + 16);
  const names = [];
  for (let i = 0, n = b.readUInt16LE(end + 10); i < n; i++) {
    const len = b.readUInt16LE(p + 28), extra = b.readUInt16LE(p + 30), comment = b.readUInt16LE(p + 32);
    names.push(b.toString('utf8', p + 46, p + 46 + len));
    p += 46 + len + extra + comment;
  }
  return names.sort();
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept()); // answer "yes" to confirmation questions
    await page.goto(url);
    const idle = () => page.waitForFunction(() => document.getElementById('overlay').hidden);

    // --- Cut & name ---
    await page.fill('#sentences', 'Good morning\nHow are you\tenglish\nThank you');
    await page.setInputFiles('#cut-file', long);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    const clipCount = () => page.$$eval('#seg-list li[data-i]', (els) => els.length);
    const checkTags = () => page.$$eval('#seg-list .tag.check', (els) => els.length);
    const slice = async (target, maxLen) => {
      await page.fill('#slice-target', target ? String(target) : '');
      if (maxLen !== undefined) {
        if (!(await page.isVisible('#slice-max'))) await page.click('#slice-advanced summary');
        await page.fill('#slice-max', maxLen ? String(maxLen) : '');
      }
      await page.click('#btn-autoslice');
      await idle();
    };

    // Auto-slice: the sentence list has 3 lines, so it aims for 3 clips by default
    check('auto-slice aims for the number of sentences', (await page.getAttribute('#slice-target', 'placeholder')) === '3');
    await slice(0);
    check('auto-slice finds the 3 sentences', (await clipCount()) === 3 && (await checkTags()) === 0, `found ${await clipCount()}`);
    await slice(2);
    check('auto-slice with "expected 2" merges to exactly 2, marked "check"', (await clipCount()) === 2 && (await checkTags()) === 1, `found ${await clipCount()} / ${await checkTags()} marked`);
    await slice(4);
    check('auto-slice with "expected 4" splits to exactly 4', (await clipCount()) === 4 && (await checkTags()) === 2, `found ${await clipCount()} / ${await checkTags()} marked`);
    await page.fill('#sentences', ''); // no sentence list → no target
    await slice(0, 1);
    const lens = await page.$$eval('#seg-list .dur', (els) => els.map((e) => parseFloat(e.textContent)));
    check('auto-slice with "longest clip 1 s" splits every sentence in two', lens.length === 6 && lens.every((l) => l <= 1.3), lens.join(', '));
    await page.fill('#slice-max', '');
    await page.fill('#sentences', 'Good morning\nHow are you\tenglish\nThank you');
    await slice(0);

    // "Slice automatically when a recording opens": replace the file → clips appear without pressing anything
    await page.click('label:has(#slice-on-open)');
    await page.setInputFiles('#cut-file-2', long2);
    await page.waitForFunction(() => document.getElementById('cut-file-info').textContent === 'second recording.wav');
    await idle();
    await page.waitForFunction(() => document.querySelectorAll('#seg-list li[data-i]').length > 0, null, { timeout: 5000 }).catch(() => {});
    check('"slice when a recording opens" slices on its own', (await clipCount()) === 3, `found ${await clipCount()}`);
    await page.click('label:has(#slice-on-open)'); // switch it back off

    const clips = await page.$$eval('#seg-list li[data-i] .seg-name', (els) => els.map((e) => e.textContent));
    check('auto-slice finds 3 clips again', clips.length === 3, `found ${clips.length}`);
    check('clips are named from the sentence list', clips.join('|') === 'Good morning|How are you|Thank you', clips.join('|'));

    let [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-cut')]);
    await dl.saveAs(path.join(TMP, 'cut.zip'));
    const cutNames = zipNames(path.join(TMP, 'cut.zip'));
    check('export puts clips in language folders', JSON.stringify(cutNames) === JSON.stringify(['english/How are you.wav', 'metadata.csv', 'tiv/Good morning.wav', 'tiv/Thank you.wav']), cutNames.join(', '));

    // --- ID sequence naming (ANI_6051, ANI_6052, …) ---
    await page.check('input[name="name-mode"][value="sequence"]', { force: true });
    await page.fill('#seq-start', 'ANI_6051');
    const seqClips = await page.$$eval('#seg-list li[data-i] .seg-name', (els) => els.map((e) => e.textContent));
    check('ID sequence names clips ANI_6051, ANI_6052, ANI_6053', seqClips.join('|') === 'ANI_6051|ANI_6052|ANI_6053', seqClips.join('|'));
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-cut')]);
    await dl.saveAs(path.join(TMP, 'seq.zip'));
    const seqNames = zipNames(path.join(TMP, 'seq.zip'));
    check('ID sequence export uses the IDs as file names', JSON.stringify(seqNames) === JSON.stringify(['english/ANI_6052.wav', 'metadata.csv', 'tiv/ANI_6051.wav', 'tiv/ANI_6053.wav']), seqNames.join(', '));
    const cont = await page.textContent('#seq-continue');
    check('after export it offers to continue from ANI_6054', /ANI_6054/.test(cont || ''), cont);

    // --- Folder of ready-cut clips, named by ID sequence (still ANI_6051) ---
    await page.click('#cut-close');
    check('closing a recording returns to the start screen', await page.isVisible('#cut-empty'));
    await page.setInputFiles('#cut-files', clipFiles);
    await page.waitForSelector('#cut-batch:not([hidden])');
    await idle();
    const batchRows = await page.$$eval('#seg-list li[data-i]', (els) => els.map((e) => e.querySelector('.seg-name').textContent + '<' + e.querySelector('.src').textContent));
    check('folder clips are numbered in natural file order (clip2 before clip10)',
      batchRows.join('|') === 'ANI_6051<clip1.wav|ANI_6052<clip2.wav|ANI_6053<clip10.wav', batchRows.join('|'));
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-cut')]);
    await dl.saveAs(path.join(TMP, 'batch.zip'));
    const batchNames = zipNames(path.join(TMP, 'batch.zip'));
    check('folder export renames files to the IDs', JSON.stringify(batchNames) === JSON.stringify(['english/ANI_6052.wav', 'metadata.csv', 'tiv/ANI_6051.wav', 'tiv/ANI_6053.wav']), batchNames.join(', '));
    const batchZip = fs.readFileSync(path.join(TMP, 'batch.zip'), 'latin1');
    check('metadata.csv records the original file name', batchZip.includes('tiv/ANI_6053.wav,Thank you,tiv,') && batchZip.includes(',clip10.wav'));
    // --- Send to Airtable (against a simulated Airtable; no real network) ---
    const BASE = 'appTESTBASE000001', TABLE = 'tblTESTTABLE00001';
    const calls = [];
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS' };
    await page.route(/https:\/\/(api|content)\.airtable\.com\/.*/, async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      calls.push({ method: req.method(), url: req.url(), auth: req.headers()['authorization'], body: req.postData() });
      const json = (obj) => route.fulfill({ status: 200, headers: Object.assign({ 'Content-Type': 'application/json' }, cors), body: JSON.stringify(obj) });
      if (req.method() === 'GET') {
        return json({ records: [
          { id: 'rec1', fields: { Sentence_ID: 'ANI_6051' } },
          { id: 'rec2', fields: { Sentence_ID: 'ANI_6052', Audio: [{ id: 'att1', filename: 'old.wav' }] } },
          { id: 'rec4', fields: { Sentence_ID: 'ANI_6054' } },
          { id: 'rec5', fields: {} },
          { id: 'rec61', fields: { Sentence_ID: 'ANI_6061' } },
          { id: 'rec62', fields: { Sentence_ID: 'ANI_6062' } },
        ] });
      }
      return json({ id: 'recX', fields: {} });
    });
    await page.click('#btn-airtable');
    await page.fill('#at-link', `https://airtable.com/${BASE}/${TABLE}/viwSOMEVIEW000001?blocks=hide`);
    await page.fill('#at-token', 'patTEST.secret');
    check('Airtable: the default audio column is Audio_File', (await page.inputValue('#at-audio-field')) === 'Audio_File');
    await page.fill('#at-audio-field', 'Audio'); // the simulated table calls it "Audio"
    check('Airtable: the view in the link is recognised', /viwSOMEVIEW000001/.test(await page.textContent('#at-link-info')));
    await page.click('#at-check');
    await page.waitForSelector('#at-result:not([hidden])');
    const result = await page.textContent('#at-result');
    check('Airtable check: 2 of 3 clips match, 1 has no row', /2 of 3 clips match/.test(result) && /no row with that ID/.test(result) && /ANI_6053/.test(result), result);
    check('Airtable check: rows with audio are skipped by default', (await page.textContent('#at-upload')) === 'Upload 1 clip');
    await page.click('text=Replace audio');
    check('Airtable check: choosing Replace includes them', (await page.textContent('#at-upload')) === 'Upload 2 clips');
    await page.click('#at-upload');
    await page.waitForFunction(() => /Done\. Uploaded 2/.test(document.getElementById('at-progress-text').textContent), null, { timeout: 15000 });
    const uploads = calls.filter((c) => c.method === 'POST');
    const patches = calls.filter((c) => c.method === 'PATCH');
    const sent = uploads.map((c) => c.url.split('/')[5] + ':' + JSON.parse(c.body).filename).join(', ');
    check('Airtable upload: each WAV goes to the row with its ID', sent === 'rec1:ANI_6051.wav, rec2:ANI_6052.wav', sent);
    check('Airtable upload: uses the uploadAttachment endpoint', uploads.every((c) => c.url === `https://content.airtable.com/v0/${BASE}/${c.url.split('/')[5]}/Audio/uploadAttachment`), uploads.map((c) => c.url).join(' '));
    check('Airtable upload: files are real WAVs', uploads.every((c) => Buffer.from(JSON.parse(c.body).file, 'base64').toString('ascii', 0, 4) === 'RIFF'));
    check('Airtable upload: Replace empties the old audio first', patches.length === 1 && patches[0].url.endsWith(`/${BASE}/${TABLE}/rec2`) && patches[0].body === JSON.stringify({ fields: { Audio: [] } }), JSON.stringify(patches));
    check('Airtable: the token is only sent to Airtable, with every call', calls.length > 0 && calls.every((c) => c.auth === 'Bearer patTEST.secret'));
    const listUrl = new URL(calls.find((c) => c.method === 'GET').url);
    check('Airtable: only the ID and audio columns are read', listUrl.searchParams.getAll('fields[]').join(',') === 'Sentence_ID,Audio', listUrl.search);
    check('Airtable: only rows in the view from the link are read', listUrl.searchParams.get('view') === 'viwSOMEVIEW000001', listUrl.search);
    calls.length = 0;
    await page.click('#at-use-view-row'); // the toggle switch: turn "only this view" off
    await page.click('#at-check');
    await page.waitForSelector('#at-result:not([hidden])');
    const wholeUrl = new URL(calls.find((c) => c.method === 'GET').url);
    check('Airtable: switching the view off reads the whole table', !wholeUrl.searchParams.has('view') && /whole table/.test(await page.textContent('#at-result')), wholeUrl.search);
    await page.click('#at-use-view-row'); // and back on
    await page.keyboard.press('Escape');

    await page.click('#batch-close');
    check('closing the folder returns to the start screen', await page.isVisible('#cut-empty'));

    // --- A folder of files already named with IDs → keep the names → send originals to Airtable ---
    await page.setInputFiles('#cut-folder', namedDir); // the real "Choose folder" button
    await page.waitForSelector('#cut-batch:not([hidden])');
    await idle();
    check('already-named files: offers "Keep file names"', await page.isVisible('#batch-keep-names'));
    await page.click('#batch-keep-names');
    const kept = await page.$$eval('#seg-list li[data-i] .seg-name', (els) => els.map((e) => e.textContent));
    check('"File names" mode keeps the names (ANI_6061, ANI_6062)', kept.join('|') === 'ANI_6061|ANI_6062', kept.join('|'));
    const langs = await page.$$eval('#seg-list li[data-i] .tag', (els) => els.map((e) => e.textContent));
    check('a language sub-folder sets the language (english/ANI_6062 → english)', langs.join('|') === 'tiv|english', langs.join('|'));
    calls.length = 0;
    await page.click('#btn-airtable');
    check('Airtable: "upload originals" is on for a folder of WAVs', await page.isChecked('#at-original'));
    await page.click('#at-check');
    await page.waitForFunction(() => /2 of 2 clips match/.test(document.getElementById('at-result').textContent));
    await page.click('#at-upload');
    await page.waitForFunction(() => /Done\. Uploaded 2/.test(document.getElementById('at-progress-text').textContent), null, { timeout: 15000 });
    const orig = calls.filter((c) => c.method === 'POST').map((c) => ({ rec: c.url.split('/')[5], body: JSON.parse(c.body) }));
    const sameBytes = orig.length === 2 && orig.every((o) => {
      const src = o.body.filename === 'ANI_6061.wav' ? namedFiles[1] : namedFiles[0];
      return o.body.file === fs.readFileSync(src).toString('base64');
    });
    check('Airtable: original files are uploaded byte-for-byte to the right rows',
      sameBytes && orig.map((o) => o.rec + ':' + o.body.filename).join(',') === 'rec61:ANI_6061.wav,rec62:ANI_6062.wav',
      orig.map((o) => o.rec + ':' + o.body.filename).join(','));
    await page.keyboard.press('Escape');
    await page.click('#batch-close');
    await page.check('input[name="name-mode"][value="sequence"]', { force: true });

    await page.fill('#seq-start', 'ANI_0099');

    // --- Sort & convert ---
    await page.click('[data-tab=sort]');
    await page.setInputFiles('#sort-files', shorts);
    await page.waitForFunction(() => document.querySelectorAll('#sort-list li').length === 3);
    await idle();
    await page.click('#sort-rules');
    await page.click('#sort-names');
    const sortIds = await page.$$eval('#sort-list [data-name]', (els) => els.map((e) => e.value));
    check('Rename in order keeps leading zeros (ANI_0099 → ANI_0100)', sortIds.join('|') === 'ANI_0099|ANI_0100|ANI_0101', sortIds.join('|'));
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-sort')]);
    await dl.saveAs(path.join(TMP, 'sort.zip'));
    const sortNames = zipNames(path.join(TMP, 'sort.zip'));
    // files are listed alphabetically: greet_tiv, hello_en, thanks_eng → ANI_0099, ANI_0100, ANI_0101
    check('files are sorted into language folders', JSON.stringify(sortNames) === JSON.stringify(['english/ANI_0100.wav', 'english/ANI_0101.wav', 'metadata.csv', 'tiv/ANI_0099.wav']), sortNames.join(', '));

    check('no JavaScript errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('test ran to the end', false, e.message);
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
  process.exit(failures ? 1 : 0);
})();
