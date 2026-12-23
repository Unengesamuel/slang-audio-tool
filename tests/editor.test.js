/*
 * Editor test: saving & continuing later, undo/redo, split/join, zoom, overview strip, touch gestures,
 * speed/loop, the Original/Cleaned switch and echo reduction.   (part of `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serveApp, writeWav, checker } = require('./helpers');

const check = checker();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'slang-audio-editor-'));
const long = path.join(TMP, 'interview.wav');
writeWav(long, 10, 16000, (t) => (t > 1 && t < 2.5) || (t > 4 && t < 5.5) || (t > 7 && t < 8.8));
const clips = ['a1', 'a2'].map((n) => { const f = path.join(TMP, n + '.wav'); writeWav(f, 0.7, 16000, () => true); return f; });

(async () => {
  const { server, url } = await serveApp();
  const browser = await chromium.launch();
  const context = await browser.newContext({ acceptDownloads: true }); // one browser profile: saved work survives reloads
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const idle = () => page.waitForFunction(() => document.getElementById('overlay').hidden);
  const cut = () => page.evaluate(() => {
    const c = SAT.state.cut;
    return { n: c.segments.length, segs: c.segments.map((s) => ({ start: s.start, end: s.end, name: s.name })), sel: c.selected, viewStart: c.viewStart, viewDur: c.viewDur, duration: c.duration, playhead: c.playhead };
  });
  const tapWaveAt = async (t) => {
    const box = await page.locator('#wave').boundingBox();
    const c = await cut();
    await page.mouse.click(box.x + ((t - c.viewStart) / c.viewDur) * box.width, box.y + box.height * 0.6);
  };
  // touch gestures, sent as pointer events like a phone browser does
  const touch = (type, id, x) => page.evaluate(([type, id, x]) => {
    const cv = document.getElementById('wave'), r = cv.getBoundingClientRect();
    cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + r.height * 0.6, bubbles: true, isPrimary: id === 1 }));
  }, [type, id, x]);

  try {
    await page.goto(url);
    await page.setInputFiles('#cut-file', long);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    await page.fill('#slice-target', '3');
    await page.click('#btn-autoslice');
    await idle();
    check('3 clips to start with', (await cut()).n === 3);

    // ---------- undo / redo ----------
    check('Undo is available after slicing… (nothing to undo yet)', await page.isDisabled('#btn-undo'));
    await page.click('#seg-delete');
    check('delete removes a clip', (await cut()).n === 2);
    await page.click('#btn-undo');
    check('Undo brings it back', (await cut()).n === 3);
    await page.click('#btn-redo');
    check('Redo deletes it again', (await cut()).n === 2);
    await page.keyboard.press('Control+z');
    check('Ctrl+Z undoes too', (await cut()).n === 3);

    // ---------- split at the playhead, join with next ----------
    let c = await cut();
    const mid = (c.segs[1].start + c.segs[1].end) / 2;
    await tapWaveAt(mid);
    await page.click('#btn-split-here');
    c = await cut();
    check('Split cuts clip 2 in two at the playhead', c.n === 4 && Math.abs(c.segs[1].end - mid) < 0.05 && Math.abs(c.segs[2].start - mid) < 0.05, JSON.stringify(c.segs));
    await page.click('#seg-list li[data-i="1"] .seg-name');
    await page.click('#btn-merge');
    c = await cut();
    check('Join next puts them back together', c.n === 3 && c.segs[1].end > mid + 0.3);

    // ---------- zoom, overview strip ----------
    await page.click('#seg-list li[data-i="1"] .seg-name');
    await page.click('#btn-zoom-clip');
    c = await cut();
    check('Zoom to clip shows just that clip', c.viewDur < 3 && c.viewStart <= c.segs[1].start && c.viewStart + c.viewDur >= c.segs[1].end, `${c.viewStart}+${c.viewDur}`);
    const ob = await page.locator('#overview').boundingBox();
    await page.mouse.click(ob.x + ob.width * 0.85, ob.y + ob.height / 2);
    const afterOv = await cut();
    check('tapping the overview strip moves the view there', Math.abs(afterOv.viewStart + afterOv.viewDur / 2 - 8.5) < 0.3, `${afterOv.viewStart}`);
    await page.click('#btn-zoom-fit');
    c = await cut();
    check('"All" shows the whole recording', Math.abs(c.viewDur - c.duration) < 0.01 && c.viewStart === 0);

    // ---------- touch: pinch to zoom, one-finger scroll ----------
    await touch('pointerdown', 1, 100);
    await touch('pointerdown', 2, 200);
    await touch('pointermove', 2, 300);  // fingers twice as far apart → twice as close
    await touch('pointerup', 2, 300);
    await touch('pointerup', 1, 100);
    c = await cut();
    check('pinch zooms in (fingers apart → closer view)', Math.abs(c.viewDur - c.duration / 2) < 0.2, `${c.viewDur}`);
    check('a pinch does not create a clip', c.n === 3);
    const before = c.viewStart;
    const width = (await page.locator('#wave').boundingBox()).width;
    await touch('pointerdown', 3, 300);
    await touch('pointermove', 3, 200);
    await touch('pointerup', 3, 200);
    c = await cut();
    const expected = before + (100 / width) * c.viewDur; // dragging 100 px left moves the view right by 100 px worth of time
    check('one finger drags the view along', Math.abs(c.viewStart - expected) < 0.02 && c.n === 3, `${before} → ${c.viewStart}, expected ${expected}`);

    // ---------- laptop: layout and mouse wheel / trackpad ----------
    await page.setViewportSize({ width: 1366, height: 768 }); // a common laptop screen
    await page.waitForTimeout(100);
    const wave = await page.locator('#wave').boundingBox();
    const side = await page.locator('.clips-panel').boundingBox();
    check('laptop: the Clips panel is a sidebar beside the waveform', side.x >= wave.x + wave.width && side.y < wave.y + wave.height);
    check('laptop: the selected clip editor is on screen with the waveform', (await page.locator('#seg-panel').boundingBox()).y + 100 < 768);
    await page.mouse.move(wave.x + wave.width / 2, wave.y + wave.height / 2);
    let v0 = await cut();
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(150);
    let v1 = await cut();
    check('laptop: plain scrolling over the waveform does not zoom (the page scrolls)', v1.viewDur === v0.viewDur && v1.viewStart === v0.viewStart);
    await page.locator('#wave').scrollIntoViewIfNeeded();
    const w2 = await page.locator('#wave').boundingBox();
    await page.mouse.move(w2.x + w2.width / 2, w2.y + w2.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -200);
    await page.keyboard.up('Control');
    v1 = await cut();
    check('laptop: Ctrl + scroll (or trackpad pinch) zooms in', v1.viewDur < v0.viewDur * 0.8, `${v0.viewDur} → ${v1.viewDur}`);
    await page.mouse.wheel(150, 0);
    const v2 = await cut();
    check('laptop: sideways scrolling moves along the recording', v2.viewStart > v1.viewStart && Math.abs(v2.viewDur - v1.viewDur) < 1e-9);
    await page.setViewportSize({ width: 1280, height: 720 });

    // ---------- speed, loop, original/cleaned ----------
    await page.selectOption('#speed', '0.5');
    check('playback speed can be set to 0.5×', (await page.evaluate(() => SAT.player.rate)) === 0.5);
    await page.click('#btn-loop');
    check('Loop switches on', (await page.getAttribute('#btn-loop', 'aria-pressed')) === 'true');
    await page.click('#btn-loop');
    await page.click('label:has(> input[name="hear-mode"][value="cleaned"])');
    check('"Cleaned" switches on the clean-up preview', await page.evaluate(() => document.getElementById('set-preview').checked));
    await page.click('label:has(> input[name="hear-mode"][value="original"])');

    // ---------- echo setting ----------
    await page.click('#open-settings');
    await page.click('label:has(> #set-dereverb)');
    await page.selectOption('#set-dereverb-strength', 'strong');
    await page.click('#settings .sheet-foot .btn.primary');
    check('echo reduction appears in the settings summary', /Echo reduction/.test(await page.textContent('#output-summary')));
    const echo = await page.evaluate(() => {
      // a "word", then the same room echo as in a real room (fading noise, reverb time 0.6 s)
      const sr = 16000, n = 3 * sr, dry = new Float32Array(n);
      for (let i = sr * 0.5; i < sr * 0.8; i++) dry[i] = 0.4 * Math.sin(2 * Math.PI * 200 * i / sr) * Math.sin(Math.PI * (i - sr * 0.5) / (sr * 0.3));
      let x = 3; const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280) * 2 - 1;
      const ir = new Float32Array(sr); ir[0] = 1;
      for (let i = 80; i < sr; i++) ir[i] = rnd() * 0.12 * Math.exp(-6.9 * (i / sr) / 0.6);
      const wet = new Float32Array(n);
      for (let i = sr * 0.5; i < sr * 0.8; i++) for (let j = 0; j < sr && i + j < n; j++) wet[i + j] += dry[i] * ir[j];
      const e = (s, a, b) => { let v = 0; for (let i = a * sr; i < b * sr; i++) v += s[i] * s[i]; return v; };
      const clean = SAT.denoise.dereverb(wet, sr, 'strong');
      const ratio = (s) => e(s, 0.9, 1.3) / e(s, 0.5, 0.8); // echo tail compared with the word
      return 10 * Math.log10(ratio(clean) / ratio(wet));
    });
    check('echo reduction makes the room echo quieter compared with the voice (≥ 6 dB)', echo <= -6, `${echo.toFixed(1)} dB`);
    const exported = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-cut')]).then(() => true).catch(() => false);
    check('export works with echo reduction switched on', exported);

    // ---------- save, close the site, come back ----------
    await page.click('#seg-list li[data-i="0"] .seg-name');
    await page.fill('#seg-name', 'My own name');
    await page.waitForFunction(() => document.getElementById('save-status').textContent === 'Saved on this device', null, { timeout: 5000 });
    check('the editor says the work is saved', true);
    await page.reload(); // like closing the website and opening it again
    await page.waitForSelector('#recent:not([hidden])', { timeout: 5000 });
    const recent = await page.textContent('#recent-list');
    check('the start screen offers to continue the recording', /interview\.wav/.test(recent) && /3 clips/.test(recent), recent);
    await page.click('#recent-list [data-resume]');
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    c = await cut();
    check('Continue reopens the recording with all clips — no file needed', c.n === 3 && c.duration > 9.9);
    check('…including names typed by hand', c.segs[0].name === 'My own name', c.segs[0].name);

    // opening the same file again also continues
    await page.click('#cut-close');
    await page.setInputFiles('#cut-file', long);
    await page.waitForSelector('#cut-editor:not([hidden])');
    await idle();
    c = await cut();
    check('opening the same file again continues where you left off', c.n === 3 && c.segs[0].name === 'My own name');

    // a folder of clips is saved too
    await page.click('#cut-close');
    await page.setInputFiles('#cut-files', clips);
    await page.waitForSelector('#cut-batch:not([hidden])');
    await idle();
    await page.click('#seg-list li[data-i="1"] .seg-name');
    await page.click('#seg-delete');
    await page.waitForFunction(() => document.getElementById('batch-save-status').textContent === 'Saved on this device', null, { timeout: 5000 });
    await page.reload();
    await page.waitForSelector('#recent:not([hidden])');
    const items = await page.$$eval('#recent-list li', (els) => els.map((e) => e.querySelector('.recent-name').textContent));
    check('both pieces of work are listed', items.length === 2 && items.includes('interview.wav'), items.join(', '));
    await page.click('#recent-list li:first-child [data-resume]');
    await page.waitForSelector('#cut-batch:not([hidden])');
    await idle();
    c = await cut();
    check('a folder of clips continues too (the deleted clip stays deleted)', c.n === 1, `${c.n} clips`);

    // delete saved work
    await page.click('#batch-close');
    await page.waitForSelector('#recent:not([hidden])');
    await page.click('#recent-list li:first-child [data-menu]'); // the "⋯" menu
    await page.click('#item-menu [data-act="delete"]');
    await page.waitForFunction(() => document.querySelectorAll('#recent-list li').length === 1);
    check('saved work can be deleted from the device', true);

    check('no JavaScript errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('test ran to the end', false, e.message.split('\n')[0]);
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  process.exit(check.report());
})();
