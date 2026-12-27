/*
 * Notes about a recording, and "Clips to fix" (clips reported with a problem).   (part of `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serveApp, writeWav, checker, zipNames } = require('./helpers');

const check = checker();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slang-audio-notes-'));
const rec = path.join(TMP, 'Healthcare day 2.wav');
writeWav(rec, 8, 16000, (t) => (t > 0.5 && t < 1.8) || (t > 2.8 && t < 4.0) || (t > 5.0 && t < 6.6));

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
    if (await page.isHidden('#sentences')) await page.click('#names-toggle');
    await page.fill('#sentences', 'HEA_101\tWash your hands\nHEA_102\tDrink clean water\nHEA_103\tSee a doctor when you are sick');
    await page.click('#btn-autoslice');
    await idle();
    check('three clips', (await page.$$('#seg-list li[data-i]')).length === 3);

    // ---------- notes about the recording ----------
    check('the Notes box is closed at first', await page.isHidden('#rec-notes'));
    await page.click('#cut-head [data-notes]');
    check('"Notes" opens a box in the file bar', await page.isVisible('#rec-notes-text') && (await page.$eval('#rec-notes', (e) => !!e.closest('#cut-head'))));
    const note = 'Speaker is too far from the mic in the second half. Ask the team to redo sentences 2-3.';
    await page.fill('#rec-notes-text', note);
    check('the button shows there are notes', /Notes ✓/.test(await page.textContent('#cut-head [data-notes]')));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-cut')]);
    const zipPath = path.join(TMP, 'out.zip');
    await dl.saveAs(zipPath);
    check('export: notes.txt is in the ZIP', zipNames(zipPath).includes('notes.txt') && fs.readFileSync(zipPath, 'utf8').includes(note));

    // ---------- report a problem with a clip ----------
    await page.click('#seg-list li[data-i="1"] .seg-name');
    check('each clip has "Report a problem"', await page.isVisible('#seg-problem summary') && /Report a problem/.test(await page.textContent('#seg-problem summary')));
    await page.click('#seg-problem summary');
    await page.selectOption('#seg-problem-reason', 'Background noise');
    await page.fill('#seg-problem-note', 'generator in the background');
    await page.click('#seg-problem-save');
    const row = (await page.textContent('#seg-list li[data-i="1"]')).replace(/\s+/g, ' ');
    check('the clip gets a "problem" label in the list', /problem/.test(row), row);
    check('the clip editor shows the problem', /Problem: Background noise — generator in the background/.test(await page.textContent('#seg-problem summary')));
    const item = (await page.textContent('#problems-list')).replace(/\s+/g, ' ');
    check('"Clips to fix" lists it with sentence and recording', await page.isVisible('#problems') && /HEA_102 Background noise — generator in the background/.test(item) && /Drink clean water/.test(item) && /Healthcare day 2\.wav/.test(item), item);
    check('"Clips to fix" is separate from "To record again"', await page.isHidden('#rerecord'));
    await page.evaluate(() => { window.__copied = ''; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
    await page.click('#pb-copy');
    const msg = await page.evaluate(() => window.__copied);
    check('"Copy list" gives a message to send', /This clip needs fixing/.test(msg) && /From Healthcare day 2\.wav:\n1\. HEA_102 \(.+\) — Background noise: generator in the background — “Drink clean water”/.test(msg), msg);
    const [cdl] = await Promise.all([page.waitForEvent('download'), page.click('#pb-csv')]);
    const csvPath = path.join(TMP, 'pb.csv'); await cdl.saveAs(csvPath);
    check('"Download CSV" has the clip, problem and note', /Clip,Problem,Note,Sentence,Recording/.test(fs.readFileSync(csvPath, 'utf8')) && /HEA_102,Background noise,generator in the background,Drink clean water/.test(fs.readFileSync(csvPath, 'utf8')));
    await page.click('#btn-undo');
    check('Undo takes the report back', (await page.$$('#problems-list li')).length === 0 && !(await page.evaluate(() => SAT.state.cut.segments[1].problem)));
    await page.click('#btn-redo');
    check('Redo puts it back', (await page.$$('#problems-list li')).length === 1);

    // ---------- kept after closing the page ----------
    await page.waitForTimeout(800); // let the background save finish
    await page.reload();
    await page.waitForSelector('#recent:not([hidden])');
    const card = await page.textContent('#recent-list');
    check('My work shows the recording\'s note', /📝 Speaker is too far from the mic/.test(card), card.replace(/\s+/g, ' ').slice(0, 200));
    await page.click('#recent-list [data-resume]');
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    check('the note is back when the recording is opened again (box open)', (await page.inputValue('#rec-notes-text')) === note && await page.isVisible('#rec-notes'));
    check('the problem report is kept with the clip and in the list', !!(await page.evaluate(() => SAT.state.cut.segments[1].problem)) && (await page.$$('#problems-list li')).length === 1);

    // ---------- fixed ----------
    await page.click('#seg-list li[data-i="1"] .seg-name');
    await page.click('#seg-problem summary');
    await page.click('#seg-problem-clear');
    check('"Problem fixed — remove" clears the label and the list', !/problem/.test(await page.textContent('#seg-list li[data-i="1"]')) && await page.isHidden('#problems'));
    await page.click('#btn-undo');
    await page.click('#problems-list [data-pb-remove="0"]');
    check('× in the list also clears the clip\'s label', !(await page.evaluate(() => SAT.state.cut.segments[1].problem)));

    // ---------- a different recording has its own (empty) notes ----------
    const rec2 = path.join(TMP, 'other.wav');
    writeWav(rec2, 4, 16000, (t) => t > 0.5 && t < 2);
    await page.setInputFiles('#cut-file-2', rec2);
    await page.waitForFunction(() => SAT.state.cut.duration < 5);
    await idle();
    check('another recording starts with no notes (box closed)', (await page.isHidden('#rec-notes')) && (await page.inputValue('#rec-notes-text')) === '' && !/Notes ✓/.test(await page.textContent('#cut-head [data-notes]')));

    // ---------- step 1's text belongs to one recording ----------
    check('the other recording\'s text box is empty', (await page.inputValue('#sentences')) === '');
    if (await page.isHidden('#sentences')) await page.click('#names-toggle');
    await page.fill('#sentences', 'OTH_1\tSomething else');
    await page.waitForTimeout(800); // let the background save finish
    await page.click('#cut-close');
    await page.waitForSelector('#recent:not([hidden])');
    await page.click('#recent-list li:has-text("Healthcare day 2") [data-resume]');
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    check('reopening a recording brings back its own text', /^HEA_101\tWash your hands/.test(await page.inputValue('#sentences')), await page.inputValue('#sentences'));
    await page.click('#cut-close');
    await page.waitForSelector('#recent:not([hidden])');
    await page.click('#recent-list li:has-text("other.wav") [data-resume]');
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    check('…and the other one has its own', (await page.inputValue('#sentences')) === 'OTH_1\tSomething else');

    // ---------- My work: done ticks, and final length next to the recording's length ----------
    await page.waitForTimeout(800);
    await page.click('#cut-close');
    await page.waitForSelector('#recent:not([hidden])');
    const hRow = '#recent-list li:has-text("Healthcare day 2")';
    const lengths = (await page.textContent(`${hRow} .recent-lengths`)).replace(/\s+/g, ' ').trim();
    check('each recording shows its length and the final clips\' length', /^Recording 0:08 → final clips 0:0[3-7]$/.test(lengths), lengths);
    check('a summary line adds them up', /0 of 2 recordings done/.test(await page.textContent('#lib-totals')) && /Final clips .* from .* recorded/.test(await page.textContent('#lib-totals')));
    await page.click(`${hRow} [data-done]`);
    await page.waitForSelector(`${hRow}.is-done`);
    check('the ✓ marks a recording done (with a "Done" label)', /Done/.test(await page.textContent(`${hRow} .recent-name`)) && (await page.getAttribute(`${hRow} [data-done]`, 'aria-pressed')) === 'true');
    check('…and the summary counts it', /1 of 2 recordings done/.test(await page.textContent('#lib-totals')) && /Done: .* of final clips/.test(await page.textContent('#lib-totals')));
    await page.click(`${hRow} [data-resume]`);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    check('inside the recording the file bar shows "Done"', /Done/.test(await page.textContent('#cut-head [data-mark-done]')) && (await page.getAttribute('#cut-head [data-mark-done]', 'aria-pressed')) === 'true');
    await page.click('#cut-head [data-mark-done]');
    await page.waitForFunction(() => /Mark as done/.test(document.querySelector('#cut-head [data-mark-done]').textContent), null, { timeout: 3000 }).catch(() => {});
    check('"Done" in the file bar can be undone', /Mark as done/.test(await page.textContent('#cut-head [data-mark-done]')));
    await page.click('#cut-close');
    await page.waitForSelector('#recent:not([hidden])');
    check('…and My work shows it as not done', !(await page.$(`${hRow}.is-done`)) && /0 of 2 recordings done/.test(await page.textContent('#lib-totals')));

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
