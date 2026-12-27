/*
 * Back up everything / Restore from backup: move all of "My work" to a new web address (a fresh browser here).
 *   (part of `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serveApp, writeWav, checker } = require('./helpers');

const check = checker();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slang-audio-backup-'));
const rec1 = path.join(TMP, 'Agriculture part 1.wav');
writeWav(rec1, 8, 16000, (t) => (t > 0.5 && t < 1.8) || (t > 2.8 && t < 4.0) || (t > 5.0 && t < 6.6));
const rec2 = path.join(TMP, 'Healthcare.wav');
writeWav(rec2, 4, 16000, (t) => t > 0.5 && t < 2.5);

/** The files inside a stored (uncompressed) ZIP: { name: Buffer }. */
function unzipStored(file) {
  const b = fs.readFileSync(file), out = {};
  for (let o = 0; o + 30 < b.length && b.readUInt32LE(o) === 0x04034b50;) {
    const size = b.readUInt32LE(18 + o), nl = b.readUInt16LE(26 + o), xl = b.readUInt16LE(28 + o);
    const name = b.slice(o + 30, o + 30 + nl).toString('utf8');
    out[name] = b.slice(o + 30 + nl + xl, o + 30 + nl + xl + size);
    o += 30 + nl + xl + size;
  }
  return out;
}

(async () => {
  const { server, url } = await serveApp();
  const browser = await chromium.launch();
  const errors = [];
  const newPage = async () => {
    const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } }); // a fresh browser: empty My work
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    return page;
  };
  try {
    // ================= the old site: some work =================
    let page = await newPage();
    const idle = () => page.waitForFunction(() => document.getElementById('overlay').hidden);
    await page.goto(url);
    await page.setInputFiles('#cut-file', rec1);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    if (await page.isHidden('#sentences')) await page.click('#names-toggle');
    await page.fill('#sentences', 'AGR_001\tThe farmer plants yams\nAGR_002\tWe need rain\nAGR_003\tThe goats are in the field');
    await page.fill('#default-lang', 'english');
    await page.click('#btn-autoslice');
    await idle();
    await page.click('#cut-head [data-notes]');
    await page.fill('#rec-notes-text', 'Redo the last sentence.');
    await page.click('#seg-list li[data-i="1"] .seg-name');
    await page.click('#seg-problem summary');
    await page.fill('#seg-problem-note', 'a dog barks');
    await page.click('#seg-problem-save');
    await page.click('#seg-list li[data-i="2"] [data-review]');
    await page.waitForTimeout(500);
    await page.click('#cut-head [data-mark-done]');
    await page.waitForFunction(() => /Done/.test(document.querySelector('#cut-head [data-mark-done]').textContent));
    // a second recording, which also gives a sentence to record again
    await page.setInputFiles('#cut-file-2', rec2);
    await page.waitForFunction(() => SAT.state.cut.duration < 5);
    await idle();
    await page.fill('#sentences', 'HEA_1\tWash your hands\nHEA_2\tDrink clean water');
    await page.click('#btn-autoslice');
    await idle();
    await page.click('#seg-list li[data-i="1"] .seg-name').catch(() => {});
    if (await page.isVisible('#seg-sentence [data-skip-sentence]')) await page.click('#seg-sentence [data-skip-sentence]');
    await page.waitForTimeout(800);
    await page.click('#cut-close');
    await page.waitForSelector('#recent:not([hidden])');
    // put the first recording in a folder (and a folder inside it)
    await page.evaluate(async () => {
      const f = await SAT.store.createFolder('Agriculture');
      await SAT.store.createFolder('Week 1', f.id);
      const p = (await SAT.store.listProjects()).find((x) => x.name === 'Agriculture part 1.wav');
      await SAT.store.updateProject(p.id, { folderId: f.id, title: 'Agriculture — Monday' });
    });
    await page.reload();
    await page.waitForSelector('#recent:not([hidden])');
    check('the old site: "Not backed up yet"', /Not backed up yet/.test(await page.textContent('#backup-info')));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#backup-all')]);
    const backupPath = path.join(TMP, dl.suggestedFilename());
    await dl.saveAs(backupPath);
    check('"Back up everything" downloads one .slangbackup file', /^slang-audio-backup-\d{4}-\d\d-\d\d\.slangbackup$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    check('…and remembers when', /Last backup: just now/.test(await page.textContent('#backup-info')));
    const z = unzipStored(backupPath);
    const json = JSON.parse(z['backup.json'].toString('utf8'));
    check('the backup holds both recordings with their audio', json.projects.length === 2 && Object.keys(z).filter((n) => n.startsWith('audio/')).length === 2
      && z['audio/' + json.projects.findIndex((p) => p.name === 'Healthcare.wav') + '/0/Healthcare.wav'].length === fs.statSync(rec2).size);
    check('…its folders, lists and settings', json.folders.length === 2 && json.local.rerecord.length === 1 && json.local.problems.length === 1 && json.local.defaultLang === 'english');
    check('…but never the Airtable token', !('token' in (json.local.airtable || {})) && !/"token"/.test(z['backup.json'].toString('utf8')));
    const oldIds = json.projects.map((p) => p.id);
    await page.context().close();

    // ================= the new site: empty =================
    page = await newPage();
    const idle2 = () => page.waitForFunction(() => document.getElementById('overlay').hidden);
    await page.goto(url);
    await page.waitForSelector('#recent:not([hidden])');
    check('the new site starts empty, and says how to bring work over', /Restore from backup/.test(await page.textContent('#lib-empty')) && await page.isHidden('#backup-all'));
    await page.setInputFiles('#restore-file', backupPath);
    await page.waitForFunction(() => /Restored 2 recordings/.test(document.getElementById('toast').textContent), null, { timeout: 20000 });
    const st = await page.evaluate(async () => ({ p: await SAT.store.listProjects(), f: await SAT.store.listFolders() }));
    const agri = st.p.find((p) => p.name === 'Agriculture part 1.wav');
    const agriFolder = st.f.find((f) => f.name === 'Agriculture');
    check('restore brings back both recordings and the folders inside folders', st.p.length === 2 && st.f.length === 2 && !!st.f.find((f) => f.name === 'Week 1' && f.parentId === agriFolder.id));
    check('…each in its folder, with its name, done tick, notes and lengths', agri.folderId === agriFolder.id && agri.title === 'Agriculture — Monday' && agri.done === true && agri.notes === 'Redo the last sentence.' && agri.clipCount === 3 && agri.clipDuration > 2);
    check('…as new copies on this site', !oldIds.includes(agri.id));
    check('…with "To record again" and "Clips to fix"', (await page.$$('#rerecord-list li')).length === 1 && (await page.$$('#problems-list li')).length === 1);
    check('…and the settings (this site had none yet)', (await page.inputValue('#default-lang')) === 'english');
    // open the restored recording: everything is there
    await page.click('#recent-list li[data-folder]:has(.name-text:text-is("Agriculture"))');
    await page.click('#recent-list li[data-project] [data-resume]');
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle2();
    check('the restored recording opens with its clips, text, ticks and notes', (await page.$$('#seg-list li[data-i]')).length === 3
      && /^AGR_001\tThe farmer plants yams/.test(await page.inputValue('#sentences'))
      && (await page.evaluate(() => SAT.state.cut.segments[2].reviewed)) === true
      && (await page.inputValue('#rec-notes-text')) === 'Redo the last sentence.');
    check('…its problem label is still linked to "Clips to fix"', /problem/.test(await page.textContent('#seg-list li[data-i="1"]')));
    await page.click('#problems-list [data-pb-remove="0"]');
    check('…(removing it from the list clears the label)', !(await page.evaluate(() => SAT.state.cut.segments[1].problem)));
    await page.waitForTimeout(800);
    await page.click('#cut-close');
    await page.waitForSelector('#recent:not([hidden])');
    // restoring the same backup again doesn't make copies
    await page.setInputFiles('#restore-file', backupPath);
    await page.waitForFunction(() => /Restored 0 recordings \(2 already here, skipped\)/.test(document.getElementById('toast').textContent), null, { timeout: 20000 });
    const again = await page.evaluate(async () => [(await SAT.store.listProjects()).length, (await SAT.store.listFolders()).length]);
    check('restoring twice skips what is already here (no copies)', again.join() === '2,2', again.join());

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
