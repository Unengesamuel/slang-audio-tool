/*
 * "My work": saved recordings organised in folders inside folders.   (part of `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serveApp, writeWav, checker } = require('./helpers');

const check = checker();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slang-audio-library-'));
const speech = (t) => (t > 0.5 && t < 1.5) || (t > 2.2 && t < 3.2);
const recA = path.join(TMP, 'interview.wav');
const recB = path.join(TMP, 'zebra talk.wav');
writeWav(recA, 4, 16000, speech);
writeWav(recB, 4, 16000, speech);

(async () => {
  const { server, url } = await serveApp();
  const browser = await chromium.launch();
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());

    // ---------- an older version's saved work (database version 1, no folders) survives the upgrade ----------
    await page.goto(url + 'tests-blank.html').catch(() => {}); // any page on the same site, before the app opens its database
    await page.evaluate(() => new Promise((res, rej) => {
      const req = indexedDB.open('slang-audio', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('projects', { keyPath: 'id' });
        db.createObjectStore('files', { keyPath: 'key' }).createIndex('projectId', 'projectId');
      };
      req.onsuccess = () => {
        const t = req.result.transaction(['projects'], 'readwrite');
        t.objectStore('projects').put({ id: 'pold', kind: 'recording', name: 'old work.wav', created: 1, updated: 2, bytes: 1000, fileCount: 1, clipCount: 7, duration: 60, state: {} });
        t.oncomplete = () => { req.result.close(); res(); };
        t.onerror = () => rej(t.error);
      };
      req.onerror = () => rej(req.error);
    }));
    await page.goto(url);
    await page.waitForSelector('#recent:not([hidden])');
    const names = () => page.$$eval('#recent-list li .recent-name', (els) => els.map((e) => e.textContent));
    check('saved work from the previous version is still there, at the top level', (await names()).includes('old work.wav'), (await names()).join(', '));

    // ---------- folders inside folders ----------
    const newFolder = async (name) => {
      await page.click('#lib-new-folder');
      await page.fill('#name-input', name);
      await page.keyboard.press('Enter');
      await page.waitForFunction((n) => [...document.querySelectorAll('#recent-list li[data-folder] .recent-name')].some((e) => e.textContent === n), name);
    };
    const openFolder = async (name) => {
      await page.click(`#recent-list li[data-folder]:has(.name-text:text-is("${name}"))`);
      await page.waitForFunction((n) => document.querySelector('#lib-path [aria-current="page"]').textContent === n, name);
    };
    const pathText = () => page.$$eval('#lib-path button', (els) => els.map((e) => e.textContent).join(' › '));
    await newFolder('Animals and Livestock');
    await openFolder('Animals and Livestock');
    await newFolder('Batch 1');
    await openFolder('Batch 1');
    check('folders inside folders, with a path bar', (await pathText()) === 'My work › Animals and Livestock › Batch 1', await pathText());
    check('an empty folder says what to do', /This folder is empty/.test(await page.textContent('#lib-empty')));

    // new work is saved in the open folder, and the editor says where
    await page.setInputFiles('#cut-file', recA);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await page.waitForFunction(() => document.getElementById('save-where').textContent.length > 0, null, { timeout: 5000 });
    check('the editor shows where the work is saved', (await page.textContent('#save-where')) === 'in My work › Animals and Livestock › Batch 1', await page.textContent('#save-where'));
    await page.click('#cut-close');
    await page.waitForFunction(() => document.querySelectorAll('#recent-list li[data-project]').length === 1);
    check('the recording is listed in Batch 1', (await names()).join() === 'interview.wav');

    // the folder is remembered after closing the site
    await page.reload();
    await page.waitForSelector('#recent:not([hidden])');
    await page.waitForFunction(() => document.querySelector('#lib-path [aria-current="page"]').textContent === 'Batch 1');
    check('after a reload it opens in the same folder', (await pathText()) === 'My work › Animals and Livestock › Batch 1');

    // counts on the way up
    await page.click('#lib-path button:text-is("My work")');
    await page.waitForFunction(() => document.querySelector('#lib-path [aria-current="page"]').textContent === 'My work');
    const meta = await page.textContent('#recent-list li[data-folder] .recent-meta');
    check('a folder shows what is inside it (at any depth)', meta === '1 folder · 1 recording', meta);

    // ---------- rename ----------
    const menu = async (rowName, act) => {
      await page.click(`#recent-list li:has(.name-text:text-is("${rowName}")) [data-menu]`);
      await page.click(`#item-menu [data-act="${act}"]`);
    };
    await openFolder('Animals and Livestock');
    await openFolder('Batch 1');
    await menu('interview.wav', 'rename');
    await page.fill('#name-input', 'ANI 6051–6098 (Monday)');
    await page.click('#name-ok');
    await page.waitForFunction(() => document.querySelector('#recent-list li[data-project] .recent-name').textContent === 'ANI 6051–6098 (Monday)');
    check('a recording can be renamed', true);
    // opening the same file again still continues it (and does not make a second copy)
    await page.setInputFiles('#cut-file', recA);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await page.waitForFunction(() => /Batch 1/.test(document.getElementById('save-where').textContent));
    await page.click('#cut-close');
    await page.waitForFunction(() => document.querySelectorAll('#recent-list li[data-project]').length === 1);
    const all = await page.evaluate(() => SAT.store.listProjects().then((l) => l.length));
    check('after renaming, opening the same file again continues it (no second copy)', all === 2, `${all} saved`);

    // ---------- move ----------
    await menu('ANI 6051–6098 (Monday)', 'move');
    await page.waitForSelector('#move-dialog[open]');
    check('Move is off until a different folder is picked', await page.isDisabled('#move-ok'));
    await page.click('#move-tree [data-target=""]');
    await page.click('#move-ok');
    await page.waitForFunction(() => !document.querySelector('#recent-list li[data-project]'));
    await page.click('#lib-path button:text-is("My work")');
    await page.waitForFunction(() => document.querySelector('#lib-path [aria-current="page"]').textContent === 'My work');
    check('a recording can be moved to another folder', (await names()).includes('ANI 6051–6098 (Monday)'));

    await menu('Animals and Livestock', 'move');
    await page.waitForSelector('#move-dialog[open]');
    const blocked = await page.$$eval('#move-tree button[disabled]', (els) => els.map((e) => e.textContent.trim()));
    check('a folder cannot be moved into itself or its own folders', blocked.length === 2 && blocked.some((t) => t.startsWith('Batch 1')), blocked.join(' | '));
    await page.click('#move-dialog .sheet-head .icon-btn');

    // ---------- laptop: drag & drop onto a folder ----------
    await page.locator('#recent-list li:has(.name-text:text-is("old work.wav"))').dragTo(page.locator('#recent-list li[data-folder]:has(.name-text:text-is("Animals and Livestock"))'));
    await page.waitForFunction(() => ![...document.querySelectorAll('#recent-list .recent-name')].some((e) => e.textContent === 'old work.wav'));
    await openFolder('Animals and Livestock');
    check('dragging a recording onto a folder moves it there', (await names()).includes('old work.wav'));
    await page.click('#lib-path button:text-is("My work")');

    // ---------- search and sort ----------
    await page.setInputFiles('#cut-file', recB);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await page.waitForFunction(() => document.getElementById('save-status').textContent === 'Saved on this device');
    await page.click('#cut-close');
    await page.waitForFunction(() => document.querySelectorAll('#recent-list li[data-project]').length === 2);
    await page.fill('#lib-search', 'old');
    await page.waitForFunction(() => document.querySelectorAll('#recent-list li[data-project]').length === 1);
    const found = await page.textContent('#recent-list li[data-project]');
    check('search finds work in any folder, and says where it is', /old work\.wav/.test(found) && /in My work › Animals and Livestock/.test(found), found.replace(/\s+/g, ' '));
    await page.fill('#lib-search', '');
    await page.selectOption('#lib-sort', 'name');
    await page.waitForFunction(() => document.querySelector('#recent-list li[data-project] .recent-name').textContent.startsWith('ANI'));
    check('sort by name', (await page.$$eval('#recent-list li[data-project] .recent-name', (els) => els.map((e) => e.textContent))).join(' | ') === 'ANI 6051–6098 (Monday) | zebra talk.wav');

    // ---------- rename right in the list ----------
    const zRow = '#recent-list li[data-project]:has(.name-text:text-is("zebra talk.wav"))';
    await page.click(`${zRow} [data-rename]`);
    check('the pencil turns the name into a box to type in', (await page.inputValue('#recent-list .rename-input')) === 'zebra talk.wav');
    await page.fill('#recent-list .rename-input', 'Zebra interview (Tuesday)');
    await page.press('#recent-list .rename-input', 'Enter');
    await page.waitForSelector('#recent-list .name-text:text-is("Zebra interview (Tuesday)")');
    check('Enter saves the new name', /Renamed to “Zebra interview \(Tuesday\)”/.test(await page.textContent('#toast')));
    const zNew = '#recent-list li[data-project]:has(.name-text:text-is("Zebra interview (Tuesday)"))';
    await page.dblclick(`${zNew} .name-text`);
    await page.fill('#recent-list .rename-input', 'something else');
    await page.press('#recent-list .rename-input', 'Escape');
    check('double-click also renames, and Esc cancels', !!(await page.$(zNew)) && !(await page.$('#recent-list .rename-input')));
    await page.click(`${zNew} [data-resume]`);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await page.waitForFunction(() => document.getElementById('overlay').hidden);
    check('the file bar shows the new name (the file name on hover)', (await page.textContent('#cut-file-info')) === 'Zebra interview (Tuesday)' && (await page.getAttribute('#cut-file-info', 'title')) === 'File: zebra talk.wav');
    await page.click('#cut-close');
    await page.waitForSelector('#recent:not([hidden])');
    await page.click(`${zNew} [data-rename]`);
    await page.fill('#recent-list .rename-input', '');
    await page.press('#recent-list .rename-input', 'Enter');
    await page.waitForSelector(zRow);
    check('an empty name goes back to the file name', true);
    const fRow = '#recent-list li[data-folder]:has(.name-text:text-is("Animals and Livestock"))';
    await page.click(`${fRow} [data-rename]`);
    await page.fill('#recent-list .rename-input', 'Animals 2026');
    await page.press('#recent-list .rename-input', 'Enter');
    await page.waitForSelector('#recent-list li[data-folder] .name-text:text-is("Animals 2026")');
    check('folders can be renamed the same way (without opening them)', !!(await page.$('#recent-list li[data-folder] .name-text:text-is("Animals 2026")')) && await page.isVisible('#recent-list li[data-project]'));
    await page.click('#recent-list li[data-folder]:has(.name-text:text-is("Animals 2026")) [data-rename]');
    await page.fill('#recent-list .rename-input', 'Animals and Livestock');
    await page.press('#recent-list .rename-input', 'Enter');
    await page.waitForSelector(fRow);

    // ---------- delete a folder with everything in it ----------
    await menu('Animals and Livestock', 'delete'); // the test answers OK to "Delete … and everything in it?"
    await page.waitForFunction(() => !document.querySelector('#recent-list li[data-folder]'));
    const left = await page.evaluate(() => Promise.all([SAT.store.listProjects(), SAT.store.listFolders()]).then(([p, f]) => ({ p: p.map((x) => x.name).sort(), f: f.length })));
    check('deleting a folder removes its folders and recordings, and nothing else', left.f === 0 && left.p.join() === 'interview.wav,zebra talk.wav', JSON.stringify(left));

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
