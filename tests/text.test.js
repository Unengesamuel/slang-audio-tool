/*
 * Text: upload the sentences (Word table / text lines), cut the recording to match them, review side by side.
 *   (part of `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');
const { serveApp, writeWav, checker, zipNames } = require('./helpers');

const check = checker();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slang-audio-text-'));

// ---------- the text: three sentences of different lengths ----------
const sentences = [
  ['ANI_6051', 'Good morning to you all, my friends'], // long, with a comma pause in the recording
  ['ANI_6052', 'Thank you'],                           // short
  ['ANI_6053', 'How are you today'],                    // medium — follows sentence 2 after only a short pause
];
// ---------- the recording: lengths follow the text (0.08 s per letter-ish), with two traps ----------
//   sentence 1: 0.50–1.50 speech, 1.50–2.00 comma pause (0.5 s), 2.00–3.06 speech
//   pause 0.9 s
//   sentence 2: 3.96–4.92
//   pause only 0.3 s  (shorter than the comma pause!)
//   sentence 3: 5.22–6.66
const truth = [[0.5, 3.06], [3.96, 4.92], [5.22, 6.66]];
const speech = (t) => (t > 0.5 && t < 1.5) || (t > 2.0 && t < 3.06) || (t > 3.96 && t < 4.92) || (t > 5.22 && t < 6.66);
// a second recording where sentence 2 is said twice: 5 takes for 4 sentences
const takes = [[0.5, 1.6], [2.4, 3.0], [3.8, 4.4], [5.2, 6.4], [7.2, 8.0]];
const recRepeat = path.join(TMP, 'repeat.wav');
writeWav(recRepeat, 9, 16000, (t) => takes.some(([a, b]) => t > a && t < b));
const rec = path.join(TMP, 'greetings.wav');
writeWav(rec, 7.5, 16000, speech);

// ---------- a real Word file (.docx = a ZIP of XML, compressed) with a table: ID | English ----------
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function zipDeflated(files) {
  const parts = [], central = []; let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text, 'utf8'), comp = zlib.deflateRawSync(data), nm = Buffer.from(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc32(data), 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nm.length, 26);
    parts.push(h, nm, comp);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc32(data), 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nm);
    offset += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, e]);
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const cell = (t) => `<w:tc><w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p></w:tc>`;
const row = (cells) => `<w:tr>${cells.map(cell).join('')}</w:tr>`;
const docXml = (body) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`;
const docx = (body) => zipDeflated([
  ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
  ['word/document.xml', docXml(body)],
]);
const tableDocx = path.join(TMP, 'Table 1-Greetings.docx');
fs.writeFileSync(tableDocx, docx(`<w:p><w:r><w:t>Table 1 — Greetings</w:t></w:r></w:p><w:tbl>${row(['Sentence_ID', 'English'])}${sentences.map(row).join('')}</w:tbl>`));
const paraDocx = path.join(TMP, 'paragraphs.docx');
fs.writeFileSync(paraDocx, docx(sentences.map(([, t]) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')));
const txt = path.join(TMP, 'sentences.txt');
fs.writeFileSync(txt, sentences.map(([, t]) => t).join('\n') + '\n');
// ---------- a real Excel file (.xlsx): sheet 1 "Notes", sheet 2 "Agriculture" with Sentence_ID | English | Tiv ----------
const xRows = [['Sentence_ID', 'English', 'Tiv'], ['AGR_001', 'Good morning to you all, my friends', 'Ula ...'], ['AGR_002', 'Thank you', 'Ha ...'], ['AGR_003', 'How are you today', 'U ...']];
const shared = [...new Set(xRows.flat())];
const si = (v) => shared.indexOf(v);
const sheetXml = (rows) => `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) =>
  `<row r="${i + 1}">${r.map((v, j) => `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="s"><v>${si(v)}</v></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
const xlsx = path.join(TMP, 'Agriculture sentences.xlsx');
fs.writeFileSync(xlsx, zipDeflated([
  ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
  ['xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Notes" sheetId="1" r:id="rId1"/><sheet name="Agriculture" sheetId="2" r:id="rId2"/></sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>'],
  ['xl/sharedStrings.xml', `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${[...shared, 'Recorded by the Agriculture team'].map((v) => `<si><t>${v}</t></si>`).join('')}</sst>`],
  ['xl/worksheets/sheet1.xml', `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>${shared.length}</v></c></row></sheetData></worksheet>`],
  ['xl/worksheets/sheet2.xml', sheetXml(xRows)],
]));
const oldDoc = path.join(TMP, 'old.doc');
fs.writeFileSync(oldDoc, 'not really');

(async () => {
  const { server, url } = await serveApp();
  const browser = await chromium.launch();
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const idle = () => page.waitForFunction(() => document.getElementById('overlay').hidden);
  const toastText = () => page.textContent('#toast');
  try {
    await page.goto(url);
    await page.setInputFiles('#cut-file', rec);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();

    // ---------- upload the Word table ----------
    await page.setInputFiles('#csv-file', tableDocx);
    await page.waitForSelector('#csv-map:not([hidden])');
    check('Word table: the ID column is recognised', (await page.$eval('#csv-id-col', (s) => s.selectedOptions[0].textContent)) === 'A · Sentence_ID');
    check('Word table: the sentence column is recognised', (await page.$eval('#csv-name-col', (s) => s.selectedOptions[0].textContent)) === 'B · English');
    const preview = await page.textContent('#csv-preview');
    check('a preview shows the first rows', /ANI_6051 · Good morning to you all, my friends/.test(preview), preview);
    await page.click('#csv-apply');
    const names = await page.$$eval('#seg-list li[data-i] .seg-name', (els) => els.map((e) => e.textContent));
    check('the sentences are loaded (step 1 summary)', /3 sentences/.test(await page.textContent('#sentence-count')));

    // ---------- cut to match the text ----------
    check('Auto-slice becomes "Cut to match text"', /Cut to match text/.test(await page.textContent('#btn-autoslice')));
    await page.click('#btn-autoslice');
    await idle();
    const clips = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end, s.name]));
    const okCut = clips.length === 3 && clips.every(([a, b], i) => a <= truth[i][0] + 0.02 && b >= truth[i][1] - 0.02 && (i === 0 || a > truth[i - 1][1]) && (i === 2 || b < truth[i + 1][0]));
    check('the cuts match the sentences (despite the comma pause and the short pause)', okCut, JSON.stringify(clips.map(([a, b]) => [a.toFixed(2), b.toFixed(2)])));
    const countOnly = await page.evaluate(() => {
      const c = SAT.state.cut;
      return SAT.audio.autoSlice(c.samples, c.sr, { target: 3, minSpeech: 0.3, pad: 0.15, minSilence: 0.6 }).clips.map((x) => [x.start, x.end]);
    });
    const countRight = countOnly.filter(([a, b], i) => a <= truth[i][0] + 0.02 && b >= truth[i][1] - 0.02 && (i === 2 || b < truth[i + 1][0])).length;
    check('(cutting by pauses alone gets this recording wrong — so the text really helped)', countRight < 3, `${countRight}/3 right without the text`);
    check('clips are named with the IDs from the text', clips.map((c) => c[2]).join() === 'ANI_6051,ANI_6052,ANI_6053', clips.map((c) => c[2]).join());

    // ---------- side by side ----------
    const rows = await page.$$eval('#seg-list li[data-i]', (els) => els.map((e) => e.querySelector('.seg-name').textContent + ' | ' + (e.querySelector('.seg-text') || { textContent: '' }).textContent));
    check('each clip is listed next to its sentence', rows.join(' / ') === 'ANI_6051 | Good morning to you all, my friends / ANI_6052 | Thank you / ANI_6053 | How are you today', rows.join(' / '));
    await page.click('#seg-list li[data-i="1"] .seg-name');
    const sent = await page.textContent('#seg-sentence');
    check('the selected clip shows its sentence', /Sentence 2 · ANI_6052/.test(sent) && /Thank you/.test(sent), sent);

    // ---------- "Expand": the clip list across the whole page, and back ----------
    await page.click('#clips-expand');
    await page.waitForTimeout(150);
    const wideBox = await page.locator('#seg-list').boundingBox();
    const waveBox = await page.locator('#wave').boundingBox();
    check('Expand: the clip list becomes wide (wider than half the page)', wideBox.width > 600 && (await page.textContent('#clips-expand')).includes('Side panel'), `${Math.round(wideBox.width)} px`);
    check('Expand: the waveform also uses the whole width', waveBox.width > 1100, `${Math.round(waveBox.width)} px`);
    const rowGrid = await page.$eval('#seg-list li[data-i="0"] .seg-main', (e) => getComputedStyle(e).display);
    check('Expand: each row shows ID and sentence side by side', rowGrid === 'grid');
    await page.waitForTimeout(800); // let the background save finish
    await page.reload();
    await page.waitForSelector('#recent:not([hidden])');
    check('Expand is remembered', await page.evaluate(() => document.getElementById('tab-cut').classList.contains('wide-clips')));
    await page.click('#recent-list [data-resume]');
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    await page.click('#clips-expand');
    check('"Side panel" puts it back', !(await page.evaluate(() => document.getElementById('tab-cut').classList.contains('wide-clips'))));

    // ---------- waveform and list stay in sync ----------
    await page.evaluate(() => { const c = SAT.state.cut; c.viewDur = 1.5; c.viewStart = 0; });
    await page.click('#seg-list li[data-i="2"] .seg-name');
    const vs = await page.evaluate(() => SAT.state.cut.viewStart);
    check('selecting a clip in the list moves the waveform to it', vs > 4.5 && vs < 5.3, vs.toFixed(2));
    await page.click('label:has(> input[name="hear-mode"][value="cleaned"])');
    await page.evaluate(() => { SAT.state.cut.playhead = 0; });
    await page.click('#seg-panel [data-seg-play], #seg-play').catch(() => page.click('#seg-list li[data-i="2"] [data-play-seg]'));
    await page.waitForTimeout(500);
    const ph = await page.evaluate(() => SAT.state.cut.playhead);
    check('playing a Cleaned clip moves the red playhead through that clip', ph > truth[2][0] - 0.3 && ph < truth[2][1] + 0.3, ph.toFixed(2));
    await page.click('label:has(> input[name="hear-mode"][value="original"])');
    await page.waitForTimeout(1800); // let the clip finish playing
    await page.evaluate(() => { SAT.state.cut.selected = 0; SAT.state.cut.playhead = 3.9; });
    await page.click('#btn-play');
    await page.waitForTimeout(600);
    const followed = await page.evaluate(() => SAT.state.cut.selected);
    await page.click('#btn-play');
    check('while the recording plays, the clip under the playhead is selected in the list', followed === 1, String(followed));

    // ---------- fixing one clip re-fits the clips after it ----------
    const good = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    const fits = (segs, k) => segs[k][0] <= truth[k][0] + 0.02 && segs[k][1] >= truth[k][1] - 0.02 && (k === 0 || segs[k][0] > truth[k - 1][1]) && (k === 2 || segs[k][1] < truth[k + 1][0]);
    const messUp = () => page.evaluate(() => { // clip 1 swallowed sentence 2, so clips 2 and 3 are out of line
      const s = SAT.state.cut.segments;
      Object.assign(s[0], { start: 0.35, end: 5.0, edited: false, reviewed: false });
      Object.assign(s[1], { start: 5.1, end: 6.0, edited: false, reviewed: false });
      Object.assign(s[2], { start: 6.0, end: 6.8, edited: false, reviewed: false });
    });
    await messUp();
    await page.click('#seg-list li[data-i="0"] .seg-name');
    check('the re-fit button and the Auto re-fit switch show when the clips match the text; auto is off at first', await page.isVisible('#refit-now') && await page.isVisible('#refit-on') && !(await page.isChecked('#refit-on')));
    await page.fill('#seg-end', '3.2');
    await page.press('#seg-end', 'Tab');
    let after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('with Auto re-fit off, fixing an end moves no other clip', after[0][1] === 3.2 && after[1][0] === 5.1 && after[2][0] === 6.0, JSON.stringify(after));
    await page.click('#refit-now');
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('"Re-fit the clips after this one" re-fits clips 2 and 3 to their sentences', fits(after, 1) && fits(after, 2), JSON.stringify(after.map((p) => p.map((x) => x.toFixed(2)))));
    await page.click('#btn-undo');
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('…and Undo takes only the re-fit back', after[0][1] === 3.2 && after[1][0] === 5.1 && after[2][0] === 6.0, JSON.stringify(after));
    await page.click('#seg-list li[data-i="1"] .seg-name');
    await page.evaluate(() => { SAT.state.cut.segments[2].reviewed = true; });
    await page.click('#refit-now');
    check('…a ticked next clip is not moved, and it says why', /ticked/.test(await toastText()) && (await page.evaluate(() => SAT.state.cut.segments[2].start)) === 6.0);
    await page.evaluate(() => { SAT.state.cut.segments[2].reviewed = false; });
    await page.check('#refit-on');
    await page.waitForTimeout(500);
    check('Auto re-fit can be switched on (and is remembered)', await page.evaluate(() => JSON.parse(localStorage.getItem('slang-audio-tool:v1')).settings.autoRefit === true));
    await messUp();
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.fill('#seg-end', '3.2');
    await page.press('#seg-end', 'Tab');
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('fixing where clip 1 ends re-fits clips 2 and 3 to their sentences', fits(after, 1) && fits(after, 2), JSON.stringify(after.map((p) => p.map((x) => x.toFixed(2)))));
    check('…and says so', /re-fitted to the text/.test(await toastText()));
    check('…leaving a gap after the edited end (the next clip never touches it)', after[1][0] >= 3.2 + 0.11, after[1][0].toFixed(3));
    await page.click('#btn-undo');
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => s[1] ? [s.start, s.end] : [s.start, s.end]));
    check('one Undo puts all three back', after[0][1] === 5.0 && after[1][0] === 5.1 && after[2][0] === 6.0, JSON.stringify(after));
    // a checked clip is never moved
    await messUp();
    await page.evaluate(() => { SAT.state.cut.segments[2].reviewed = true; });
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.fill('#seg-end', '3.2');
    await page.press('#seg-end', 'Tab');
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('a checked ✓ clip stays where it is; only the clips before it are re-fitted', after[2][0] === 6.0 && after[2][1] === 6.8 && after[1][0] > 3.2 && after[1][1] <= 6.0 && after[1][0] <= truth[1][0] + 0.02, JSON.stringify(after));
    // switched off: nothing else moves
    await messUp();
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.uncheck('#refit-on');
    await page.fill('#seg-end', '3.2');
    await page.press('#seg-end', 'Tab');
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('with the switch off, only the edited clip changes', after[1][0] === 5.1 && after[2][0] === 6.0);
    await page.check('#refit-on');
    // "Keep them where they were": the re-fit is put back, the edit stays
    await messUp();
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.fill('#seg-end', '3.2');
    await page.press('#seg-end', 'Tab');
    await page.click('#toast .toast-action');
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('"Keep them where they were" puts the next clips back and keeps the edit', after[0][1] === 3.2 && after[1][0] === 5.1 && after[2][0] === 6.0, JSON.stringify(after));
    const reset = () => page.evaluate((g) => SAT.state.cut.segments.forEach((s, k) => Object.assign(s, { start: g[k][0], end: g[k][1], edited: false, reviewed: false })), good);
    // a small trim (a tail, a breath, a little of the last word) leaves the next clips alone
    await reset();
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.fill('#seg-end', String(truth[0][1] - 0.2));
    await page.press('#seg-end', 'Tab');
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('a small trim of a clip\'s end leaves the clips after it where they are', after[1][0] === good[1][0] && after[1][1] === good[1][1] && after[2][0] === good[2][0], JSON.stringify(after));
    // the same by dragging the end a little on the waveform: nothing else moves
    await reset();
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.click('#btn-zoom-fit');
    await page.waitForTimeout(100);
    await page.$eval('#wave', (cv) => cv.scrollIntoView({ block: 'center' }));
    const box = await page.$eval('#wave', (cv) => { const r = cv.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    const vw = await page.evaluate(() => [SAT.state.cut.viewStart, SAT.state.cut.viewDur]);
    const xAt = (t) => box.x + ((t - vw[0]) / vw[1]) * box.w;
    await page.mouse.move(xAt(good[0][1]), box.y + box.h / 2);
    await page.mouse.down();
    await page.mouse.move(xAt(good[0][1] - 0.3), box.y + box.h / 2, { steps: 5 });
    await page.mouse.up();
    after = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('dragging a clip\'s end back a little on the waveform leaves the next clips alone', after[0][1] < good[0][1] - 0.1 && after[1][0] === good[1][0] && after[2][0] === good[2][0], JSON.stringify(after));
    await reset();
    await page.uncheck('#refit-on');

    // ---------- a clip that does not fit its text ----------
    await page.click('#names-toggle').catch(() => {}); // open step 1 if folded
    if (await page.isHidden('#sentences')) await page.click('#names-toggle');
    await page.fill('#sentences', 'ANI_6051\tGood morning to you all, my friends\nANI_6052\tThank you\nANI_6053\tHow are you today, and how is your family, and how are the children at school this week');
    const tag3 = await page.$eval('#seg-list li[data-i="2"]', (e) => e.textContent);
    check('a clip much shorter than its sentence is labelled', /Shorter than its text/.test(tag3), tag3.replace(/\s+/g, ' '));
    await page.fill('#sentences', 'ANI_6051\tGood morning to you all, my friends\nANI_6052\tThank you\nANI_6053\tHow are you today');

    // ---------- go through and mark clips as checked ----------
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.click('#seg-ok');
    check('"Looks right — next clip" marks it checked and moves on', (await page.evaluate(() => [SAT.state.cut.segments[0].reviewed, SAT.state.cut.selected])).join() === 'true,1');
    await page.focus('#seg-list');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /All 3 clips are checked/.test(document.getElementById('toast').textContent));
    check('Enter does the same; at the end it says all clips are checked', true);
    check('the checked count shows in the summary', /3 of 3 checked/.test(await page.textContent('#quality-summary')));
    check('step 3 "Check" is done', await page.$eval('#steps [data-step="check"]', (b) => b.classList.contains('done')));
    await page.click('#seg-list li[data-i="2"] [data-review]');
    check('a checked mark can be taken back', (await page.evaluate(() => SAT.state.cut.segments[2].reviewed)) === false);

    // ---------- export: the sentence goes in metadata.csv ----------
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-cut')]);
    const zipPath = path.join(TMP, 'out.zip');
    await dl.saveAs(zipPath);
    const zipText = fs.readFileSync(zipPath, 'utf8');
    check('export: files are named with the IDs', zipNames(zipPath).filter((n) => n.endsWith('.wav')).join() === 'tiv/ANI_6051.wav,tiv/ANI_6052.wav,tiv/ANI_6053.wav');
    check('export: metadata.csv has each sentence next to its file', /tiv\/ANI_6052\.wav,Thank you,tiv/.test(zipText));

    // ---------- Excel: choose the sheet and two columns (ID + sentence) ----------
    await page.setInputFiles('#csv-file', xlsx);
    await page.waitForSelector('#csv-map:not([hidden])');
    check('Excel: the sheets are offered when there are several', await page.isVisible('#csv-sheet') && (await page.$$eval('#csv-sheet option', (o) => o.map((x) => x.textContent))).join(' | ') === 'Notes (1 rows) | Agriculture (4 rows)');
    await page.selectOption('#csv-sheet', '1');
    check('Excel: the ID column is recognised (with its column letter)', (await page.$eval('#csv-id-col', (s) => s.selectedOptions[0].textContent)) === 'A · Sentence_ID');
    check('Excel: the sentence column is recognised', (await page.$eval('#csv-name-col', (s) => s.selectedOptions[0].textContent)) === 'B · English');
    await page.click('#csv-apply');
    const xNames = await page.$$eval('#seg-list li[data-i]', (els) => els.map((e) => e.querySelector('.seg-name').textContent + ' | ' + (e.querySelector('.seg-text') || { textContent: '' }).textContent));
    check('Excel: clips are named with the IDs, side by side with the sentences', xNames.join(' / ') === 'AGR_001 | Good morning to you all, my friends / AGR_002 | Thank you / AGR_003 | How are you today', xNames.join(' / '));

    // ---------- IDs only ----------
    await page.setInputFiles('#csv-file', xlsx);
    await page.waitForSelector('#csv-map:not([hidden])');
    await page.selectOption('#csv-sheet', '1');
    await page.selectOption('#csv-name-col', '-1');
    const idPreview = await page.textContent('#csv-preview');
    check('IDs only: the preview shows just the IDs', /AGR_001/.test(idPreview) && !/Good morning/.test(idPreview), idPreview);
    await page.click('#csv-apply');
    const idOnly = await page.$$eval('#seg-list li[data-i] .seg-name', (els) => els.map((e) => e.textContent));
    check('IDs only: clips are named with the IDs', idOnly.join() === 'AGR_001,AGR_002,AGR_003', idOnly.join());

    // ---------- typing IDs while "ID sequence" is chosen: the app offers to use them ----------
    await page.click('label:has(> input[name="name-mode"][value="sequence"])');
    await page.fill('#seq-start', 'AGR_001');
    await page.fill('#sentences', 'CUL_1386\nCUL_1387\nCUL_1388');
    check('ID sequence + a list of IDs: "Use the IDs from the list" is offered', await page.isVisible('#seq-use-ids-btn'));
    await page.click('#seq-use-ids-btn');
    const used = await page.$$eval('#seg-list li[data-i] .seg-name', (els) => els.map((e) => e.textContent));
    check('…and then the clips get those IDs', used.join() === 'CUL_1386,CUL_1387,CUL_1388', used.join());

    // ---------- other text files ----------
    await page.setInputFiles('#csv-file', paraDocx);
    await page.waitForFunction(() => /Loaded 3 sentences/.test(document.getElementById('toast').textContent));
    check('a Word document with one sentence per paragraph works', (await page.inputValue('#sentences')).split('\n')[1] === 'Thank you');
    await page.setInputFiles('#csv-file', txt);
    await page.waitForFunction(() => /Loaded 3 sentences from sentences\.txt/.test(document.getElementById('toast').textContent));
    check('a plain text file (one sentence per line) works', true);
    await page.setInputFiles('#csv-file', oldDoc);
    await page.waitForFunction(() => /Old Word files/.test(document.getElementById('toast').textContent));
    check('an old .doc file gets a clear message', /save it as \.docx/.test(await toastText()));

    // ---------- a sentence said twice: delete the repeat, every sentence keeps its clip ----------
    await page.setInputFiles('#cut-file-2', recRepeat);
    await page.waitForFunction(() => SAT.state.cut.duration > 8.5);
    await idle();
    if (await page.isHidden('#sentences')) await page.click('#names-toggle');
    const inTake = (s, k) => s[0] <= takes[k][0] + 0.02 && s[1] >= takes[k][1] - 0.02 && s[1] - s[0] < takes[k][1] - takes[k][0] + 0.6;
    await page.evaluate((tk) => { // the clips as they come out when the repeat is taken for sentence 3
      const c = SAT.state.cut;
      c.segments = tk.slice(0, 4).map(([a, b]) => ({ start: a - 0.15, end: b + 0.15, name: '', lang: '', customName: false, customLang: false }));
      c.selected = 0;
    }, takes);
    await page.fill('#sentences', 'REP_1\tWe planted the maize early\nREP_2\tThank you\nREP_3\tThe rain came late this year\nREP_4\tGood night');
    await page.click('#seg-list li[data-i="2"] .seg-name');
    await page.click('#seg-delete');
    let rs = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end, s.name]));
    check('deleting the repeated take keeps 4 clips for the 4 sentences', rs.length === 4 && rs.map((s) => s[2]).join() === 'REP_1,REP_2,REP_3,REP_4', rs.map((s) => s[2]).join());
    check('…and the clips after it move to the right takes', inTake(rs[0], 0) && inTake(rs[1], 1) && inTake(rs[2], 3) && inTake(rs[3], 4), JSON.stringify(rs.map((s) => [s[0].toFixed(2), s[1].toFixed(2)])));
    check('…and it explains what happened', /every sentence still has its clip/.test(await toastText()));
    await page.click('#btn-undo');
    rs = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('Undo brings the deleted clip back', rs.length === 4 && inTake(rs[2], 2));
    // deleting the last clip: nothing after it to fit
    await page.click('#seg-list li[data-i="3"] .seg-name');
    await page.click('#seg-delete');
    rs = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('deleting the last clip moves it to the take after it', rs.length === 4 && inTake(rs[3], 4), JSON.stringify(rs));
    await page.click('#seg-delete');
    rs = await page.evaluate(() => SAT.state.cut.segments.length);
    check('deleting a clip with no speech after it: deleted, and it says the last sentence has no clip', rs === 3 && /now has no clip/.test(await toastText()), await toastText());

    // ---------- a sentence was skipped: remove it, the clips after it re-fit ----------
    //   the recording (5 takes) has sentences 1, 2, 4, 5, 6 — sentence 3 was skipped
    await page.evaluate((tk) => { // 6 clips for 6 sentences: the last take was split in two to make up the count
      const c = SAT.state.cut, mid = (tk[4][0] + tk[4][1]) / 2;
      c.segments = [...tk.slice(0, 4).map(([a, b]) => [a - 0.15, b + 0.15]), [tk[4][0] - 0.15, mid], [mid, tk[4][1] + 0.15]]
        .map(([a, b]) => ({ start: a, end: b, name: '', lang: '', customName: false, customLang: false }));
      c.selected = 0;
    }, takes);
    await page.fill('#sentences', 'SK_1\tWe planted the maize early\nSK_2\tThank you\nSK_3\tWhere is the market\nSK_4\tThank you\nSK_5\tThe rain came late this year\nSK_6\tGood night');
    await page.click('#seg-list li[data-i="2"] .seg-name');
    check('the sentence box has "Not in the recording"', await page.isVisible('#seg-sentence [data-skip-sentence]'));
    await page.click('#seg-sentence [data-skip-sentence]');
    rs = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end, s.name]));
    check('the skipped sentence is removed: 5 clips for the 5 spoken sentences', rs.length === 5 && rs.map((s) => s[2]).join() === 'SK_1,SK_2,SK_4,SK_5,SK_6', rs.map((s) => s[2]).join());
    check('…each on its own take', rs.every((s, k) => inTake(s, k)), JSON.stringify(rs.map((s) => [s[0].toFixed(2), s[1].toFixed(2)])));
    check('…the sentence is gone from the text in step 1', !/SK_3/.test(await page.inputValue('#sentences')) && /SK_3.*To record again/.test(await toastText()));
    check('the skipped sentence goes to "To record again" (with its recording)', await page.isVisible('#rerecord') && /SK_3\s*Where is the market\s*repeat\.wav/.test((await page.textContent('#rerecord-list')).replace(/\s+/g, ' ')), (await page.textContent('#rerecord-list')).replace(/\s+/g, ' '));
    await page.evaluate(() => { window.__copied = ''; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
    await page.click('#rr-copy');
    const msg = await page.evaluate(() => window.__copied);
    check('"Copy list" gives a message ready to send to the team', /Please record this sentence again/.test(msg) && /From repeat\.wav:\n1\. SK_3 — Where is the market/.test(msg), msg);
    const [rrDl] = await Promise.all([page.waitForEvent('download'), page.click('#rr-csv')]);
    const rrPath = path.join(TMP, 'rr.csv'); await rrDl.saveAs(rrPath);
    check('"Download CSV" has ID, sentence and recording', /Sentence_ID,Sentence,Recording,Date/.test(fs.readFileSync(rrPath, 'utf8')) && /SK_3,Where is the market,repeat\.wav/.test(fs.readFileSync(rrPath, 'utf8')));
    await page.click('#btn-undo');
    rs = await page.evaluate(() => [SAT.state.cut.segments.length, SAT.state.sentences.length]);
    check('Undo brings back the sentence and the clips', rs.join() === '6,6' && /SK_3/.test(await page.inputValue('#sentences')), rs.join());
    check('…and takes it off "To record again"', await page.isHidden('#rerecord'));
    await page.click('#seg-list li[data-i="2"] .seg-name');
    await page.click('#seg-sentence [data-skip-sentence]');
    await page.waitForTimeout(800); // let the background save finish
    await page.reload();
    await page.waitForSelector('#rerecord:not([hidden])', { state: 'attached' });
    check('the list is kept after closing the page', /SK_3/.test(await page.textContent('#rerecord-list')));
    await page.click('#recent-list [data-resume]');
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    await page.click('#rerecord-list [data-rr-remove="0"]');
    check('an item can be removed when it has been recorded', await page.isHidden('#rerecord'));

    // ---------- Split / Join keep the clips matched to the text ----------
    const setClips = (list) => page.evaluate((l) => {
      const c = SAT.state.cut;
      c.segments = l.map(([a, b]) => ({ start: a, end: b, name: '', lang: '', customName: false, customLang: false }));
      c.selected = 0;
    }, list);
    const fiveText = 'SP_1\tWe planted the maize early\nSP_2\tThank you\nSP_3\tThank you\nSP_4\tThe rain came late this year\nSP_5\tGood night';
    // clip 1 swallowed takes 1+2, so every clip after it is one take late (the last one is a piece of take 5)
    await setClips([[0.35, 3.15], [3.65, 4.55], [5.05, 6.55], [7.05, 7.6], [7.6, 8.15]]);
    if (await page.isHidden('#sentences')) await page.click('#names-toggle');
    await page.fill('#sentences', fiveText);
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.evaluate(() => { SAT.state.cut.playhead = 2.0; });
    await page.click('#btn-split-here');
    rs = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end, s.name]));
    check('Split with the text: still one clip per sentence', rs.length === 5 && rs.map((s) => s[2]).join() === 'SP_1,SP_2,SP_3,SP_4,SP_5', rs.map((s) => s[2]).join());
    check('…the first part keeps its sentence and the rest are re-fitted onto the right takes', rs.every((s, k) => inTake(s, k)), JSON.stringify(rs.map((s) => [s[0].toFixed(2), s[1].toFixed(2)])));
    check('…and it says so', /re-fitted from the cut/.test(await toastText()));
    // take 1 was cut in two pieces, and the last clip swallowed takes 4+5
    await setClips([[0.35, 1.05], [1.05, 1.75], [2.25, 3.15], [3.65, 4.55], [5.05, 8.15]]);
    if (await page.isHidden('#sentences')) await page.click('#names-toggle');
    await page.fill('#sentences', fiveText);
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.click('#btn-merge');
    rs = await page.evaluate(() => SAT.state.cut.segments.map((s) => [s.start, s.end]));
    check('Join with the text: the joined clip is one sentence and the rest are re-fitted', rs.length === 5 && rs.every((s, k) => inTake(s, k)), JSON.stringify(rs.map((s) => [s[0].toFixed(2), s[1].toFixed(2)])));
    // an extra clip added by hand: the app says the clips no longer match
    await page.evaluate(() => { const c = SAT.state.cut; c.segments.push({ start: 8.3, end: 8.9, name: '', lang: '', customName: false, customLang: false }); });
    await page.click('#seg-list li[data-i="0"] .seg-name');
    const warn = await page.textContent('#text-mismatch');
    check('when clips and sentences stop matching, it says so', await page.isVisible('#text-mismatch') && /6 clips, 5 sentences/.test(warn), warn);

    check('no JavaScript errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('test ran to the end', false, e.message.split('\n').slice(0, 6).join(' / '));
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  process.exit(check.report());
})();
