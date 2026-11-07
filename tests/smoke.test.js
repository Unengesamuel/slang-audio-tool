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
writeWav(long, 10, 44100, (t) => (t > 1 && t < 2.5) || (t > 4 && t < 5.5) || (t > 7 && t < 8.8));
const clipFiles = ['clip10', 'clip1', 'clip2'].map((n) => {
  const f = path.join(TMP, n + '.wav');
  writeWav(f, 0.8, 22050, () => true);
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
    await page.goto(url);
    const idle = () => page.waitForFunction(() => document.getElementById('overlay').hidden);

    // --- Cut & name ---
    await page.fill('#sentences', 'Good morning\nHow are you\tenglish\nThank you');
    await page.setInputFiles('#cut-file', long);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    await page.click('text=Split automatically at pauses');
    await page.click('#btn-split-auto');
    await page.click('#btn-split');
    await idle();
    const clips = await page.$$eval('#seg-list li[data-i] .seg-name', (els) => els.map((e) => e.textContent));
    check('auto-split finds 3 clips', clips.length === 3, `found ${clips.length}`);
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
    await page.click('#batch-close');
    check('closing the folder returns to the start screen', await page.isVisible('#cut-empty'));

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
