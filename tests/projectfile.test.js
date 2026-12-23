/*
 * Project files: move work between devices. Two separate browser profiles stand in for a phone and a laptop
 * (they share nothing, like two real devices).   (part of `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serveApp, writeWav, checker, zipNames } = require('./helpers');

const check = checker();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slang-audio-projectfile-'));
const rec = path.join(TMP, 'interview.wav');
writeWav(rec, 10, 16000, (t) => (t > 1 && t < 2.5) || (t > 4 && t < 5.5) || (t > 7 && t < 8.8));
const clips = ['a1', 'a2'].map((n) => { const f = path.join(TMP, n + '.wav'); writeWav(f, 0.8, 16000, (t) => t > 0.15 && t < 0.65); return f; });
const notAProject = path.join(TMP, 'notes.slangaudio');
fs.writeFileSync(notAProject, 'hello');

(async () => {
  const { server, url } = await serveApp();
  const browser = await chromium.launch();
  const errors = [];
  const device = async (name) => {
    const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    page.on('dialog', (d) => d.accept());
    await page.goto(url);
    return page;
  };
  const idle = (page) => page.waitForFunction(() => document.getElementById('overlay').hidden, null, { timeout: 30000 });
  const clipNames = (page) => page.$$eval('#seg-list li[data-i] .seg-name', (els) => els.map((e) => e.textContent));
  const saveFile = async (page, button, as) => {
    if (button === '#cut-save-file') await page.click('#cut-head [data-work-menu]'); // it is in the ⋯ menu
    await page.click(button);
    if (button.includes('[data-menu]')) await page.click('#item-menu [data-act="export"]'); // from the "⋯" menu
    await page.waitForSelector('#share-dialog[open]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#share-download')]);
    const out = path.join(TMP, as);
    await dl.saveAs(out);
    await page.click('#share-dialog .sheet-head .icon-btn');
    return out;
  };
  const openFile = async (page, file) => {
    await page.setInputFiles('#project-file', file);
    await page.waitForFunction(() => !document.getElementById('cut-editor').hidden || !document.getElementById('cut-batch').hidden, null, { timeout: 30000 });
    await idle(page);
  };

  try {
    // ---------- device A (e.g. the phone): start the work ----------
    const A = await device('A');
    await A.setInputFiles('#cut-file', rec);
    await A.waitForSelector('#cut-editor:not([hidden])');
    await idle(A);
    await A.click('label:has(> input[name="name-mode"][value="sequence"])'); // step 1: clip names
    await A.fill('#seq-start', 'ANI_7001');
    await A.fill('#slice-target', '3');
    await A.click('#btn-autoslice');
    await idle(A);
    await A.click('#seg-list li[data-i="1"] .seg-name');
    await A.fill('#seg-name', 'My own name');
    await A.click('#open-settings');
    await A.click('label:has(> #set-dereverb)');
    await A.click('#settings .sheet-foot .btn.primary');
    const file1 = await saveFile(A, '#cut-save-file', 'from-phone.slangaudio');
    const names = zipNames(file1);
    check('the project file holds the description and the audio', names.join(',') === 'audio/0/interview.wav,project.json', names.join(','));
    check('…and is about the size of the audio', fs.statSync(file1).size > fs.statSync(rec).size && fs.statSync(file1).size < fs.statSync(rec).size + 20000);

    // ---------- device B (e.g. the laptop): continue ----------
    const B = await device('B');
    check('device B starts empty', (await B.$$eval('#recent-list li', (els) => els.length)) === 0 && await B.isVisible('#lib-empty'));
    await openFile(B, file1);
    check('B opens the recording from the project file', (await B.textContent('#cut-file-info')) === 'interview.wav');
    check('B has the same clips and names', (await clipNames(B)).join('|') === 'ANI_7001|My own name|ANI_7003', (await clipNames(B)).join('|'));
    check('B takes over the ID sequence', (await B.inputValue('#seq-start')) === 'ANI_7001' && await B.isChecked('input[name="name-mode"][value="sequence"]'));
    check('B takes over the output settings (echo reduction on)', /Echo reduction/.test(await B.textContent('#output-summary')));
    await B.waitForFunction(() => document.getElementById('save-status').textContent === 'Saved on this device', null, { timeout: 5000 });
    check('the work is now saved on B too', true);

    // B changes something and sends it back
    await B.click('#seg-list li[data-i="2"] .seg-name');
    await B.click('#seg-delete');
    const file2 = await saveFile(B, '#cut-save-file', 'from-laptop.slangaudio');

    // ---------- back on A: the newer work replaces A's copy ----------
    await A.click('#cut-close');
    await A.waitForSelector('#recent:not([hidden])');
    await openFile(A, file2); // A already has this recording → asked; the test answers OK = use the file
    check('A gets the changes made on B (2 clips now)', (await clipNames(A)).length === 2);
    await A.click('#cut-close');
    await A.waitForSelector('#recent:not([hidden])');
    check('A keeps one copy, not two', (await A.$$eval('#recent-list li', (els) => els.length)) === 1);

    // ---------- a folder of clips, saved from the "Continue" list ----------
    await A.setInputFiles('#cut-files', clips);
    await A.waitForSelector('#cut-batch:not([hidden])');
    await idle(A);
    await A.waitForFunction(() => document.getElementById('batch-save-status').textContent === 'Saved on this device', null, { timeout: 5000 });
    await A.click('#batch-close');
    await A.waitForSelector('#recent:not([hidden])');
    const folderFile = await saveFile(A, '#recent-list li:first-child [data-menu]', 'folder.slangaudio');
    check('a folder project file holds every clip', zipNames(folderFile).join(',') === 'audio/0/a1.wav,audio/1/a2.wav,project.json', zipNames(folderFile).join(','));
    await B.click('#cut-close');
    await openFile(B, folderFile);
    check('B opens the folder of clips', !(await B.isHidden('#cut-batch')) && (await B.$$eval('#seg-list li[data-i]', (els) => els.length)) === 2);

    // ---------- a file that is not a project file ----------
    await B.click('#batch-close');
    await B.setInputFiles('#project-file', notAProject);
    await B.waitForFunction(() => !document.getElementById('toast').hidden && /not a/.test(document.getElementById('toast').textContent), null, { timeout: 5000 });
    check('a wrong file gives a clear message', /not a project file|not a Slang Audio project file/.test(await B.textContent('#toast')), await B.textContent('#toast'));
    check('…and nothing else happens', await B.isHidden('#cut-editor') && await B.isHidden('#cut-batch'));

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
