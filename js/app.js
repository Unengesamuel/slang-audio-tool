/* Slang Audio Tool – UI */
(function () {
  const SAT = window.SAT;
  const $ = (id) => document.getElementById(id);
  const STORE = 'slang-audio-tool:v1';
  const APP_VERSION = '1.29.0'; // keep in step with package.json; written into project files

  // ------------------------------------------------------------------ utils
  function fmt(t) {
    if (!isFinite(t)) t = 0;
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
  }
  const AUDIO_TYPES = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.webm': 'audio/webm' };
  const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|webm|wma|aif|aiff|amr|3gp)$/i;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let toastTimer;
  /** A short message at the bottom. action: { label, run } adds a button (the message then closes when it's pressed). */
  function toast(msg, ms, action) {
    const t = $('toast');
    t.textContent = msg;
    if (action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'toast-action';
      b.textContent = action.label;
      b.addEventListener('click', () => { t.hidden = true; clearTimeout(toastTimer); action.run(); });
      t.append(' ', b);
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms || 3000);
  }
  function busy(text, frac) {
    $('overlay').hidden = false;
    $('overlay-text').textContent = text;
    const p = $('overlay-progress');
    if (frac == null) p.removeAttribute('value');
    else p.value = frac;
  }
  function done() { $('overlay').hidden = true; }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function safeName(name) {
    let n = String(name || '')
      .normalize('NFC')
      .replace(/[\/\\:*?"<>|\x00-\x1f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '');
    if (S.settings.underscores) n = n.replace(/ /g, '_');
    // keep file names a sane length (most systems allow 255 bytes)
    while (new TextEncoder().encode(n).length > 180) n = n.slice(0, -1);
    return n.replace(/[. ]+$/, '');
  }

  function buildName(template, vars) {
    const raw = template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    return safeName(raw);
  }

  function uniquePath(used, folder, base) {
    let name = base || 'clip';
    let path = (folder ? folder + '/' : '') + name + '.wav';
    let i = 2;
    while (used.has(path.toLowerCase())) {
      path = (folder ? folder + '/' : '') + name + '_' + i++ + '.wav';
    }
    used.add(path.toLowerCase());
    return path;
  }

  // ------------------------------------------------------------------ state
  const S = {
    settings: {
      rate: 16000, bits: 16, template: '{name}', underscores: false, folders: true,
      denoise: false, denoiseStrength: 18, highpass: true, trim: false, normalize: true, preview: false,
      dereverb: false, dereverbStrength: 'medium',
      refit: true, // fixing where a clip ends re-fits the clips after it to their sentences
    },
    sentences: [], // [{text, lang}]
    problems: [], // "Clips to fix": [{ name, text, recording, project, start, end, reason, note, date }]
    rerecord: [], // "To record again": [{ id, text, recording, date }] — sentences marked "Not in the recording"

    // How clips get their names: 'sentences' (from the list) or 'sequence' (ANI_6051, ANI_6052, …)
    naming: { mode: 'sentences', start: 'ANI_6051', next: null },
    cut: {
      file: null, buffer: null, samples: null, sr: 0, duration: 0, peaks: null,
      segments: [], selected: -1, playhead: 0, markIn: null,
      viewStart: 0, viewDur: 1, noise: null, profile: null, key: null,
      // batch = true when a folder of ready-cut clips is open: every clip has its own `buffer` and `source` file
      batch: false, batchName: '',
      projectId: null, // the saved project this work belongs to (see js/store.js)
    },
    sort: { items: [], nextId: 1 },
  };

  // ------------------------------------------------------------------ persistence
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { saved = {}; }
  let saveTimer = null;
  /** Save to this browser. Normally waits 0.3 s so typing doesn't save on every key; save(true) saves right away. */
  function save(now) {
    clearTimeout(saveTimer);
    const run = () => {
      saveTimer = null;
      saved.settings = S.settings;
      saved.rerecord = S.rerecord;
      saved.problems = S.problems;
      saved.defaultLang = $('default-lang').value;
      saved.languages = $('languages').value;
      saved.rules = $('lang-rules').value;
      saved.naming = S.naming;
      saved.library = { folderId: lib.folderId, sort: lib.sort };
      saved.split = {
        thr: $('split-thr').value, gap: $('split-gap').value, min: $('split-min').value, pad: $('split-pad').value,
        max: $('slice-max').value, onOpen: $('slice-on-open').checked,
      };
      if (S.cut.key) {
        saved.files = saved.files || {};
        saved.files[S.cut.key] = {
          t: Date.now(),
          segments: S.cut.segments.map((s) => ({ start: s.start, end: s.end, forced: s.forced, name: s.name, lang: s.lang, customName: s.customName, customLang: s.customLang })),
        };
        // only remember the 20 most recent files
        const keys = Object.keys(saved.files).sort((a, b) => saved.files[b].t - saved.files[a].t);
        for (const k of keys.slice(20)) delete saved.files[k];
      }
      try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) { /* storage full or blocked */ }
      if (S.cut.projectId) saveProject();
    };
    if (S.cut.projectId) setSaveStatus('saving'); // honest straight away: not saved until the write is done
    if (now) run(); else saveTimer = setTimeout(run, 300);
  }
  // closing the tab, switching app or locking the phone: save at once, don't wait for the 0.3 s pause
  const flushSave = () => { if (saveTimer) save(true); };
  window.addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });

  // ------------------------------------------------------------------ saved projects
  // A "project" is one recording (or folder of clips) plus all the work on it, kept in this browser's
  // database (js/store.js), so people can close the site and continue later — even after a restart.
  const serializeSeg = (s) => ({
    start: s.start, end: s.end, forced: !!s.forced, name: s.name, lang: s.lang,
    customName: !!s.customName, customLang: !!s.customLang, folderLang: s.folderLang || '', source: s.source || '', fileIndex: s.fileIndex,
    reviewed: !!s.reviewed, edited: !!s.edited, problem: s.problem || null,
  });
  function projectState() {
    const c = S.cut;
    return {
      segments: c.segments.map(serializeSeg), selected: c.selected, playhead: c.playhead,
      viewStart: c.viewStart, viewDur: c.viewDur, noise: c.noise, sliceTarget: $('slice-target').value,
      notes: c.notes || '',
      sentencesText: $('sentences').value, // the text of THIS recording (step 1)
    };
  }
  function projectSummary() {
    const c = S.cut;
    const duration = c.batch ? c.segments.reduce((sum, s) => sum + (s.end - s.start), 0) : c.duration;
    const clipDuration = c.segments.reduce((sum, s) => sum + Math.max(0, s.end - s.start), 0);
    return { clipCount: c.segments.length, duration, clipDuration, notes: (c.notes || '').slice(0, 300) };
  }
  function setSaveStatus(kind) {
    const el = S.cut.batch ? $('batch-save-status') : $('save-status');
    const other = S.cut.batch ? $('save-status') : $('batch-save-status');
    other.textContent = '';
    el.classList.toggle('warn', kind === 'failed' || kind === 'off');
    el.textContent = { saving: 'Saving…', saved: 'Saved on this device', failed: 'Not saved — device storage is full', off: 'Not saved on this device' }[kind] || '';
    if (kind === 'saved') el.title = 'Last saved ' + new Date().toLocaleTimeString();
  }
  let projectWrite = Promise.resolve();
  function saveProject() {
    const id = S.cut.projectId;
    const state = projectState(), extra = projectSummary(); // read now, the save happens a moment later
    setSaveStatus('saving');
    projectWrite = projectWrite
      .then(() => SAT.store.saveState(id, state, extra))
      .then(() => { if (S.cut.projectId === id) setSaveStatus('saved'); })
      .catch((err) => { console.warn('save failed', err); if (S.cut.projectId === id) setSaveStatus('failed'); });
    return projectWrite;
  }
  /** Find a saved project for the same file(s): same kind, name and total size. */
  async function findProject(kind, name, bytes) {
    try {
      const all = await SAT.store.listProjects();
      return all.find((p) => p.kind === kind && p.name === name && p.bytes === bytes) || null;
    } catch (e) { return null; }
  }
  /** Keep a copy of newly opened audio, so the work can be continued later. */
  async function startProject(kind, name, files) {
    const c = S.cut;
    const marker = {};
    c.projectMarker = marker;
    setSaveStatus('saving');
    try {
      // saved in the "My work" folder that was open on the start screen
      const p = await SAT.store.createProject({ kind, name, files, state: projectState(), folderId: lib.folderId });
      if (c.projectMarker !== marker) return; // something else was opened meanwhile
      c.projectId = p.id;
      saveProject();
      showWhere(p.folderId);
    } catch (err) {
      console.warn('could not save project', err);
      if (c.projectMarker !== marker) return;
      setSaveStatus(/quota|space/i.test(String(err && (err.name + err.message))) ? 'failed' : 'off');
      toast('This browser could not keep a copy of the audio, so you will need to open the file again next time. Clip positions are still remembered.', 7000);
    }
  }
  /**
   * Step 1's text belongs to one recording: put the opened recording's own text in the box (empty for a new one).
   * Projects saved before 1.23 have none; they keep the old shared text only if it has one line per clip.
   */
  function loadRecordingText(state) {
    let text;
    if (state && typeof state.sentencesText === 'string') text = state.sentencesText;
    else {
      const cur = $('sentences').value || legacyText;
      const n = cur.split(/\r?\n/).filter((l) => l.trim()).length;
      text = state && n && n === S.cut.segments.length ? cur : '';
    }
    $('sentences').value = text;
    $('csv-map').hidden = true;
    parseSentences();
  }

  function restoreState(state) {
    const c = S.cut;
    if (!state) return;
    c.selected = state.selected != null ? Math.min(state.selected, c.segments.length - 1) : -1;
    if (!c.batch) {
      c.playhead = clamp(state.playhead || 0, 0, c.duration);
      if (state.viewDur) { c.viewDur = clamp(state.viewDur, Math.min(0.5, c.duration), c.duration); c.viewStart = clamp(state.viewStart || 0, 0, Math.max(0, c.duration - c.viewDur)); }
      c.noise = state.noise || null;
      if (c.noise) $('noise-info').textContent = `Custom: ${fmt(c.noise.start)} – ${fmt(c.noise.end)} is used as the noise sample.`;
    }
    $('slice-target').value = state.sliceTarget || '';
    S.cut.notes = state.notes || '';
  }

  const fmtBytes = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
  function fmtAgo(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    if (s < 86400 * 7) return Math.round(s / 86400) + ' day' + (s < 86400 * 1.5 ? '' : 's') + ' ago';
    return new Date(t).toLocaleDateString();
  }
  const fmtLength = (sec) => { sec = Math.round(sec || 0); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };

  // ---------------------------------------------------------------- My work: saved work in folders (inside folders)
  // The start screen lists saved recordings / folders of clips ("projects", see js/store.js) and library folders.
  // lib.folderId is the folder being looked at (null = top level); new work is saved in it.
  const lib = { folderId: null, query: '', sort: 'recent', folders: [], projects: [] };
  const projectTitle = (p) => p.title || p.name;
  const folderById = (id) => lib.folders.find((f) => f.id === id) || null;
  /** [top … folder] — the folder and the folders it is in. */
  function folderChain(id) {
    const chain = [];
    for (let f = folderById(id), guard = 0; f && guard < 100; f = folderById(f.parentId), guard++) chain.unshift(f);
    return chain;
  }
  const folderPathText = (id) => ['My work', ...folderChain(id).map((f) => f.name)].join(' › ');
  /** Every folder inside `id` (at any depth), plus `id` itself. */
  function folderAndBelow(id) {
    const out = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const f of lib.folders) if (!out.has(f.id) && out.has(f.parentId)) { out.add(f.id); grew = true; }
    }
    return out;
  }
  function folderCounts(id) {
    const inside = folderAndBelow(id);
    return {
      folders: lib.folders.filter((f) => f.id !== id && inside.has(f.parentId)).length,
      projects: lib.projects.filter((p) => inside.has(p.folderId)).length,
    };
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

  async function loadLibrary() {
    try {
      [lib.folders, lib.projects] = await Promise.all([SAT.store.listFolders(), SAT.store.listProjects()]);
    } catch (e) { lib.folders = []; lib.projects = []; } // no storage in this browser
    if (lib.folderId && !folderById(lib.folderId)) lib.folderId = null;
  }

  /**
   * Draw "My work" (kept the old function name: the rest of the app calls renderRecent()).
   * Reads the library from the database again unless `cached` is set — browsing folders, searching and
   * sorting only re-draw what is already loaded, so they stay instant with hundreds of recordings.
   */
  async function renderRecent(cached) {
    if (cached !== true) await loadLibrary();
    else if (lib.folderId && !folderById(lib.folderId)) lib.folderId = null;
    const show = !$('cut-empty').hidden;
    $('recent').hidden = !show;
    if (!show) return;
    const q = lib.query.trim().toLowerCase();

    // the path bar: My work › Animals › Batch 1  (each part can be clicked, and things can be dropped on it)
    const chain = folderChain(lib.folderId);
    const crumbs = [{ id: '', name: 'My work' }, ...chain.map((f) => ({ id: f.id, name: f.name }))];
    $('lib-path').innerHTML = q
      ? `<button type="button" data-go="${esc(lib.folderId || '')}">${icon('chevron')} Back</button><span class="sep">Search results for “${esc(lib.query.trim())}”</span>`
      : crumbs.map((c, i) => `${i ? '<span class="sep">›</span>' : ''}<button type="button" data-go="${esc(c.id)}"${i === crumbs.length - 1 ? ' aria-current="page"' : ''}>${esc(c.name)}</button>`).join('');
    $('lib-path').hidden = !q && !lib.folderId; // at the top level the title already says "My work"
    $('lib-here').hidden = !!q || !lib.folderId;
    $('lib-here').textContent = 'Recordings and folders of clips you open now are saved in this folder.';

    let folders, projects;
    if (q) {
      folders = lib.folders.filter((f) => f.name.toLowerCase().includes(q));
      projects = lib.projects.filter((p) => projectTitle(p).toLowerCase().includes(q) || p.name.toLowerCase().includes(q));
    } else {
      folders = lib.folders.filter((f) => (f.parentId || null) === lib.folderId);
      projects = lib.projects.filter((p) => (p.folderId || null) === lib.folderId);
    }
    folders.sort((a, b) => byName(a.name, b.name));
    if (lib.sort === 'name') projects.sort((a, b) => byName(projectTitle(a), projectTitle(b)));
    else projects.sort((a, b) => b.updated - a.updated);

    const draggable = window.matchMedia('(pointer: fine)').matches ? ' draggable="true"' : '';
    const pathLine = (folderId) => (q ? `<div class="recent-path">in ${esc(folderPathText(folderId || null))}</div>` : '');
    $('recent-list').innerHTML =
      folders.map((f) => {
        const n = folderCounts(f.id);
        const doneHere = lib.projects.filter((p) => (p.folderId || null) === f.id && p.done).length;
        const what = [n.folders ? plural(n.folders, 'folder', 'folders') : '', plural(n.projects, 'recording', 'recordings'), doneHere ? `${doneHere} done` : ''].filter(Boolean).join(' · ');
        return `<li class="lib-folder" data-folder="${esc(f.id)}"${draggable}>
          <span class="file-icon">${icon('folder')}</span>
          <div class="recent-main"><div class="recent-name"><span class="name-text">${esc(f.name)}</span><button class="icon-btn rename-btn" type="button" data-rename title="Rename" aria-label="Rename folder ${esc(f.name)}">${icon('pencil')}</button></div><div class="recent-meta">${what}</div>${pathLine(f.parentId)}</div>
          <button class="icon-btn" data-menu title="More" aria-label="More for folder ${esc(f.name)}">${icon('more')}</button>
        </li>`;
      }).join('') +
      projects.map((p) => `<li data-project="${esc(p.id)}"${draggable}${p.done ? ' class="is-done"' : ''}>
          <button class="rev-btn done-tick" type="button" data-done aria-pressed="${!!p.done}" title="${p.done ? 'Done — click to undo' : 'Mark as done'}" aria-label="${esc(projectTitle(p))} done">${icon('check')}</button>
          <div class="recent-main">
            <div class="recent-name" title="${esc(p.title ? p.title + ' — file: ' + p.name : p.name)}">${icon(p.kind === 'folder' ? 'folder' : 'file')}<span class="name-text">${esc(projectTitle(p))}</span><button class="icon-btn rename-btn" type="button" data-rename title="Rename" aria-label="Rename ${esc(projectTitle(p))}">${icon('pencil')}</button>${p.done ? ' <span class="tag done-tag">Done</span>' : ''}</div>
            <div class="recent-lengths">${lengthsText(p)}</div>
            <div class="recent-meta">${p.kind === 'folder' ? 'Folder of clips · ' : ''}${p.clipCount || 0} clip${p.clipCount === 1 ? '' : 's'} · ${fmtBytes(p.bytes || 0)} · saved ${fmtAgo(p.updated)}</div>
            ${p.notes ? `<div class="recent-note" title="${esc(p.notes)}">📝 ${esc(p.notes)}</div>` : ''}
            ${pathLine(p.folderId)}
          </div>
          <button class="btn sm primary" data-resume>Continue</button>
          <button class="icon-btn" data-menu title="More" aria-label="More for ${esc(projectTitle(p))}">${icon('more')}</button>
        </li>`).join('');

    $('lib-totals').hidden = !projects.length;
    $('backup-all').hidden = !lib.projects.length;
    $('backup-info').textContent = lib.projects.length ? (saved.lastBackup ? `Last backup: ${fmtAgo(saved.lastBackup)}` : 'Not backed up yet') : '';
    if (projects.length) {
      const doneN = projects.filter((p) => p.done).length;
      const rec = projects.filter((p) => p.kind !== 'folder').reduce((s, p) => s + (p.duration || 0), 0);
      const fin = projects.reduce((s, p) => s + clipSeconds(p), 0);
      const finDone = projects.filter((p) => p.done).reduce((s, p) => s + clipSeconds(p), 0);
      $('lib-totals').innerHTML = `<span><b>${doneN}</b> of ${plural(projects.length, 'recording', 'recordings')} done</span>`
        + `<span>Final clips <b>${fmtLength(fin)}</b>${rec ? ` from <b>${fmtLength(rec)}</b> recorded` : ''}</span>`
        + (doneN ? `<span>Done: <b>${fmtLength(finDone)}</b> of final clips</span>` : '');
    }

    const empty = !folders.length && !projects.length;
    $('lib-empty').hidden = !empty;
    $('lib-empty').textContent = q ? `Nothing matches “${lib.query.trim()}”.`
      : lib.folderId ? 'This folder is empty. Open a recording or a folder of clips below — it will be saved here. You can also make folders inside it.'
      : 'Nothing saved yet. Recordings you open are saved here automatically. Make folders (for example one per topic or batch) to keep them tidy. Moving from another address or device? Press “Restore from backup”.';
    if (cached !== true) {
      const u = await SAT.store.usage();
      $('recent-usage').textContent = u && u.used ? `${fmtBytes(u.used)} used` : '';
    }
  }

  /** Total length of a saved project's clips (older saves have no clipDuration: add up the saved clips). */
  function clipSeconds(p) {
    if (p.clipDuration != null) return p.clipDuration;
    const segs = (p.state && p.state.segments) || [];
    return segs.reduce((s, x) => s + Math.max(0, (x.end || 0) - (x.start || 0)), 0);
  }
  /** "Recording 12:30 → final clips 9:45" (a folder of clips: just the clips' length). */
  function lengthsText(p) {
    const fin = clipSeconds(p);
    if (p.kind === 'folder') return `Final clips <b>${fmtLength(fin)}</b>`;
    return `Recording <b>${fmtLength(p.duration)}</b> <span class="arrow">→</span> final clips <b>${p.clipCount ? fmtLength(fin) : '—'}</b>`;
  }
  async function setProjectDone(id, isDone) {
    await SAT.store.updateProject(id, { done: isDone });
    if (S.cut.projectId === id) { S.cut.done = isDone; renderDone(); }
  }

  function openLibraryFolder(id) {
    lib.folderId = id || null;
    lib.query = '';
    $('lib-search').value = '';
    save();
    renderRecent(true);
  }
  $('lib-path').addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (b && b.getAttribute('aria-current') !== 'page') openLibraryFolder(b.dataset.go);
  });
  $('lib-search').addEventListener('input', () => { lib.query = $('lib-search').value; renderRecent(true); });
  $('lib-sort').addEventListener('change', () => { lib.sort = $('lib-sort').value; save(); renderRecent(true); });
  $('lib-new-folder').addEventListener('click', async () => {
    const name = await askName({ title: 'New folder', label: 'Folder name', hint: lib.folderId ? `It will be made inside “${folderById(lib.folderId).name}”.` : 'For example a topic (“Animals and Livestock”) or a batch (“Week 3”).' });
    if (!name) return;
    await SAT.store.createFolder(name, lib.folderId);
    await renderRecent();
    toast(`Folder “${name}” made.`);
  });

  $('recent-list').addEventListener('click', async (e) => {
    const li = e.target.closest('li[data-project], li[data-folder]');
    if (!li) return;
    if (e.target.closest('.rename-input')) return; // typing a new name
    const item = li.dataset.folder ? { type: 'folder', id: li.dataset.folder } : { type: 'project', id: li.dataset.project };
    if (e.target.closest('[data-rename]')) return renameInline(li, item);
    if (e.target.closest('[data-menu]')) return openItemMenu(item, e.target.closest('[data-menu]'));
    if (item.type === 'folder') return openLibraryFolder(item.id);
    if (e.target.closest('[data-done]')) {
      const p = lib.projects.find((x) => x.id === item.id);
      if (!p) return;
      await setProjectDone(item.id, !p.done);
      await renderRecent();
      return toast(p.done ? `“${projectTitle(p)}” is no longer marked done.` : `“${projectTitle(p)}” is marked done ✓`);
    }
    if (e.target.closest('[data-resume]')) return resumeProject(item.id);
  });

  // double-click a recording's name to rename it (laptop; a click on a folder already opens it)
  $('recent-list').addEventListener('dblclick', (e) => {
    const name = e.target.closest('.recent-name');
    const li = name && name.closest('li[data-project]');
    if (!li || e.target.closest('.rename-input')) return;
    e.preventDefault();
    renameInline(li, li.dataset.folder ? { type: 'folder', id: li.dataset.folder } : { type: 'project', id: li.dataset.project });
  });
  /** Rename a recording or folder right in the list: Enter (or clicking away) saves, Esc cancels. */
  function renameInline(li, item) {
    const isFolder = item.type === 'folder';
    const thing = isFolder ? folderById(item.id) : lib.projects.find((p) => p.id === item.id);
    if (!thing) return;
    const box = li.querySelector('.recent-name');
    const old = isFolder ? thing.name : projectTitle(thing);
    const input = document.createElement('input');
    input.className = 'rename-input';
    input.value = old;
    input.setAttribute('aria-label', isFolder ? 'New folder name' : 'New name for this recording');
    input.placeholder = isFolder ? 'Folder name' : thing.name;
    const keepHtml = box.innerHTML;
    box.innerHTML = '';
    box.appendChild(input);
    li.draggable = false;
    li.classList.add('renaming');
    input.focus();
    input.select();
    let finished = false;
    const finish = async (keep) => {
      if (finished) return;
      finished = true;
      const name = input.value.trim().replace(/\s+/g, ' ');
      if (!keep || name === old || (isFolder && !name)) { box.innerHTML = keepHtml; li.classList.remove('renaming'); return renderRecent(true); }
      if (isFolder) await SAT.store.updateFolder(item.id, { name });
      else await SAT.store.updateProject(item.id, { title: !name || name === thing.name ? '' : name });
      await renderRecent();
      toast(name ? `Renamed to “${name}”.` : `Back to the file name “${thing.name}”.`);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('dblclick', (e) => e.stopPropagation());
  }

  // ---- Back up everything / Restore from backup (js/backup.js): to move to a new web address or device
  const PROJECT_META = ['id', 'kind', 'name', 'title', 'folderId', 'created', 'updated', 'done', 'clipCount', 'duration', 'clipDuration', 'notes', 'state'];
  async function backupAll() {
    if (S.cut.projectId) await saveProject(); // the open recording's latest work
    busy('Getting your saved work ready…', 0);
    try {
      const [folders, list] = await Promise.all([SAT.store.listFolders(), SAT.store.listProjects()]);
      const projects = [];
      for (const p of list) {
        const files = (await SAT.store.getFiles(p.id)).map((r) => ({ name: r.name, path: r.path, blob: r.blob }));
        if (!files.length) continue; // its audio was never kept on this device
        const meta = {};
        PROJECT_META.forEach((k) => { if (p[k] !== undefined) meta[k] = p[k]; });
        projects.push({ meta, files });
      }
      const at = saved.airtable || {};
      const local = {
        settings: S.settings, naming: S.naming, defaultLang: $('default-lang').value, languages: $('languages').value, rules: $('lang-rules').value,
        rerecord: S.rerecord, problems: S.problems,
        airtable: { link: at.link || '', useView: !!at.useView, idField: at.idField || '', audioField: at.audioField || '' }, // never the token
      };
      const file = await SAT.backup.build({ folders, projects, local, appVersion: APP_VERSION },
        (d, t) => busy(`Packing the audio… ${Math.round((100 * d) / Math.max(1, t))}%`, d / Math.max(1, t)));
      done();
      download(file, file.name);
      saved.lastBackup = Date.now();
      save();
      renderRecent(true);
      toast(`Backup saved: ${plural(projects.length, 'recording', 'recordings')} and ${plural(folders.length, 'folder', 'folders')} (${fmtBytes(file.size)}). Keep the file safe; on the new site press “Restore from backup”.`, 9000);
    } catch (err) {
      console.error(err);
      done();
      toast('Backup failed: ' + err.message, 9000);
    }
  }
  $('backup-all').addEventListener('click', backupAll);

  async function restoreBackup(file) {
    busy('Reading the backup…');
    let data;
    try { data = await SAT.backup.read(file); } catch (err) { done(); return toast(err.message, 8000); }
    done();
    const when = data.exported ? new Date(data.exported).toLocaleString() : 'an unknown date';
    if (!confirm(`Restore ${plural(data.projects.length, 'recording', 'recordings')} and ${plural(data.folders.length, 'folder', 'folders')} from the backup of ${when}?\n\nNothing here is deleted. Recordings that are already here are skipped.`)) return;
    const hadWork = lib.projects.length > 0;
    try {
      // folders, parents first; one with the same name in the same place is reused
      const have = await SAT.store.listFolders();
      const folderMap = new Map();
      const pending = data.folders.slice();
      for (let guard = 0; pending.length && guard < 1000; guard++) {
        const i = pending.findIndex((f) => !f.parentId || folderMap.has(f.parentId) || !data.folders.some((x) => x.id === f.parentId));
        if (i < 0) break;
        const f = pending.splice(i, 1)[0];
        const parent = f.parentId ? folderMap.get(f.parentId) || null : null;
        let target = have.find((x) => x.name === f.name && (x.parentId || null) === parent);
        if (!target) { target = await SAT.store.createFolder(f.name, parent); have.push(target); }
        folderMap.set(f.id, target.id);
      }
      // recordings
      const existing = await SAT.store.listProjects();
      const idMap = new Map();
      let added = 0, skipped = 0;
      for (let n = 0; n < data.projects.length; n++) {
        const { meta, files } = data.projects[n];
        busy(`Restoring ${n + 1} of ${data.projects.length}: ${meta.title || meta.name}`, n / data.projects.length);
        const bytes = files.reduce((s, f) => s + f.blob.size, 0);
        const same = existing.find((p) => p.kind === meta.kind && p.name === meta.name && p.bytes === bytes);
        if (same) { idMap.set(meta.id, same.id); skipped++; continue; }
        const p = await SAT.store.createProject({ kind: meta.kind, name: meta.name, title: meta.title, folderId: meta.folderId ? folderMap.get(meta.folderId) || null : null, files, state: meta.state || {} });
        idMap.set(meta.id, p.id);
        const extra = {};
        ['created', 'updated', 'done', 'clipCount', 'duration', 'clipDuration', 'notes'].forEach((k) => { if (meta[k] !== undefined) extra[k] = meta[k]; });
        await SAT.store.updateProject(p.id, extra);
        added++;
      }
      // problem reports point at their recording by id: point them at the restored copies
      const remapKey = (key) => { const [old, ...rest] = String(key || '').split('|'); return idMap.has(old) ? [idMap.get(old), ...rest].join('|') : key; };
      for (const [oldId, newId] of idMap) {
        if (oldId === newId) continue;
        const p = await SAT.store.getProject(newId);
        const segs = p && p.state && p.state.segments;
        if (segs && segs.some((s) => s.problem && s.problem.key)) {
          segs.forEach((s) => { if (s.problem && s.problem.key) s.problem.key = remapKey(s.problem.key); });
          await SAT.store.updateProject(newId, { state: p.state });
        }
      }
      const local = data.local || {};
      for (const x of local.rerecord || []) if (!S.rerecord.some((y) => y.id === x.id && y.text === x.text)) S.rerecord.push(x);
      for (const x of local.problems || []) {
        const item = Object.assign({}, x, { project: idMap.get(x.project) || x.project, key: remapKey(x.key) });
        if (!S.problems.some((y) => y.key === item.key)) S.problems.push(item);
      }
      // a fresh site (nothing saved yet) takes over the settings too
      if (!hadWork) {
        if (local.settings) { Object.assign(S.settings, local.settings); settingsToUI(); }
        if (local.naming) {
          Object.assign(S.naming, local.naming);
          $('seq-start').value = S.naming.start;
          document.querySelectorAll('input[name="name-mode"]').forEach((r) => (r.checked = r.value === S.naming.mode));
        }
        if (typeof local.defaultLang === 'string') $('default-lang').value = local.defaultLang;
        if (typeof local.languages === 'string') $('languages').value = local.languages;
        if (typeof local.rules === 'string') $('lang-rules').value = local.rules;
      }
      if (local.airtable && local.airtable.link && !$('at-link').value.trim()) {
        $('at-link').value = local.airtable.link;
        if (local.airtable.idField) $('at-id-field').value = local.airtable.idField;
        if (local.airtable.audioField) $('at-audio-field').value = local.airtable.audioField;
        $('at-use-view').checked = !!local.airtable.useView;
        atSaveConfig();
      }
      renderRerecord(); renderProblems(); save();
      done();
      await renderRecent();
      toast(`Restored ${plural(added, 'recording', 'recordings')}${skipped ? ` (${skipped} already here, skipped)` : ''} and your folders and lists.${local.airtable && local.airtable.link ? ' Enter your Airtable token again when you send to Airtable.' : ''}`, 9000);
    } catch (err) {
      console.error(err);
      done();
      await renderRecent();
      toast('Restore stopped: ' + err.message + ' What was restored so far is kept; you can run it again.', 9000);
    }
  }
  $('restore-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) restoreBackup(f);
  });

  // ---- the "⋯" menu of a folder or recording
  function openItemMenu(item, anchor) {
    const m = $('item-menu');
    const entries = item.type === 'project'
      ? [['resume', 'play', 'Continue'], ['rename', 'pencil', 'Rename…'], ['move', 'move', 'Move to folder…'], ['export', 'devices', 'Save project file'], '-', ['delete', 'trash', 'Delete', 'danger']]
      : [['open', 'folder', 'Open'], ['rename', 'pencil', 'Rename…'], ['move', 'move', 'Move to folder…'], '-', ['delete', 'trash', 'Delete', 'danger']];
    m.innerHTML = entries.map((x) => x === '-' ? '<hr>' : `<button type="button" role="menuitem" data-act="${x[0]}"${x[3] ? ` class="${x[3]}"` : ''}>${icon(x[1])} ${x[2]}</button>`).join('');
    m.hidden = false;
    const r = anchor.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + window.scrollX + 'px';
    m.style.top = r.bottom + 4 + window.scrollY + 'px';
    m.onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      closeItemMenu();
      await itemAction(item, b.dataset.act);
    };
    const first = m.querySelector('button');
    if (first) first.focus();
  }
  function closeItemMenu() { $('item-menu').hidden = true; }
  document.addEventListener('click', (e) => {
    if (!$('item-menu').hidden && !e.target.closest('#item-menu') && !e.target.closest('[data-menu]')) closeItemMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('item-menu').hidden) closeItemMenu(); });

  async function itemAction(item, act) {
    const isFolder = item.type === 'folder';
    const thing = isFolder ? folderById(item.id) : lib.projects.find((p) => p.id === item.id);
    if (!thing) return;
    const label = isFolder ? thing.name : projectTitle(thing);
    if (act === 'open') return openLibraryFolder(item.id);
    if (act === 'resume') return resumeProject(item.id);
    if (act === 'export') return exportSavedProject(item.id);
    if (act === 'rename') {
      const name = await askName(isFolder
        ? { title: 'Rename folder', label: 'Folder name', value: thing.name }
        : { title: 'Rename recording', label: 'Name in My work', value: projectTitle(thing), hint: `This only changes how it is listed here — the audio file stays “${thing.name}”. Leave it empty to use the file name again.`, allowEmpty: true });
      if (name === null) return;
      if (isFolder) await SAT.store.updateFolder(item.id, { name });
      else await SAT.store.updateProject(item.id, { title: name === thing.name ? '' : name });
      await renderRecent();
      return toast('Renamed.');
    }
    if (act === 'move') {
      const target = await chooseFolder(item, label);
      if (target === undefined) return;
      await moveItem(item, target);
      return;
    }
    if (act === 'delete') {
      if (isFolder) {
        const n = folderCounts(item.id);
        const msg = n.folders || n.projects
          ? `Delete the folder “${label}” and everything in it — ${plural(n.projects, 'recording', 'recordings')}${n.folders ? ' in ' + plural(n.folders + 1, 'folder', 'folders') : ''}?\n\nThe saved work is removed from this device. Your original audio files are not affected. This cannot be undone.`
          : `Delete the empty folder “${label}”?`;
        if (!confirm(msg)) return;
        await SAT.store.deleteFolder(item.id);
      } else {
        if (!confirm(`Delete “${label}” and its clips from this device? Your original file is not affected.`)) return;
        await SAT.store.deleteProject(item.id);
      }
      await renderRecent();
      return toast('Deleted from this device.');
    }
  }

  /** Move a recording or folder into folder `target` (null = top level). Folders can't go inside themselves. */
  async function moveItem(item, target) {
    if (item.type === 'folder') {
      if (folderAndBelow(item.id).has(target)) return toast('A folder can’t be moved into itself or into one of its own folders.', 5000);
      await SAT.store.updateFolder(item.id, { parentId: target });
    } else {
      await SAT.store.updateProject(item.id, { folderId: target });
    }
    await renderRecent();
    toast(`Moved to ${folderPathText(target)}.`);
  }

  // ---- small window asking for a name (new folder, rename)
  function askName({ title, label, value, hint, allowEmpty }) {
    return new Promise((resolve) => {
      const d = $('name-dialog');
      $('name-title').textContent = title;
      $('name-label').textContent = label || 'Name';
      $('name-hint').textContent = hint || '';
      $('name-input').value = value || '';
      d.returnValue = '';
      d.onclose = () => {
        const v = $('name-input').value.replace(/\s+/g, ' ').trim();
        if (d.returnValue !== 'ok') return resolve(null);
        if (!v && !allowEmpty) return resolve(null);
        resolve(v);
      };
      if (d.showModal) d.showModal(); else d.setAttribute('open', '');
      $('name-input').focus();
      $('name-input').select();
    });
  }
  $('name-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('name-dialog').close('ok'); } // Enter = Save
  });

  // ---- "Move to…" window: the folder tree; resolves with the chosen folder id (null = top level), or undefined
  function chooseFolder(item, label) {
    return new Promise((resolve) => {
      const d = $('move-dialog');
      let chosen; // undefined until something is picked
      const current = item.type === 'folder' ? (folderById(item.id).parentId || null) : ((lib.projects.find((p) => p.id === item.id) || {}).folderId || null);
      const blocked = item.type === 'folder' ? folderAndBelow(item.id) : new Set();
      const draw = () => {
        const rows = [];
        const walk = (parentId, depth) => {
          lib.folders.filter((f) => (f.parentId || null) === parentId).sort((a, b) => byName(a.name, b.name)).forEach((f) => {
            rows.push({ id: f.id, name: f.name, depth });
            walk(f.id, depth + 1);
          });
        };
        rows.push({ id: null, name: 'My work (top level)', depth: 0 });
        walk(null, 1);
        $('move-title').textContent = `Move “${label}” to…`;
        $('move-tree').innerHTML = rows.map((r) => {
          const off = blocked.has(r.id);
          const here = r.id === current;
          return `<li><button type="button" role="option" data-target="${r.id || ''}" style="padding-left:${0.6 + r.depth * 1.1}rem" aria-selected="${chosen === r.id}"${off ? ' disabled' : ''}>
            ${icon('folder')} ${esc(r.name)}${here ? '<span class="note">here now</span>' : off ? '<span class="note">this folder</span>' : ''}</button></li>`;
        }).join('');
        $('move-ok').disabled = chosen === undefined || chosen === current;
      };
      $('move-tree').onclick = (e) => {
        const b = e.target.closest('[data-target]');
        if (!b || b.disabled) return;
        chosen = b.dataset.target || null;
        draw();
      };
      $('move-new-folder').onclick = async () => {
        const parent = chosen === undefined ? null : chosen;
        d.close('new');
        const name = await askName({ title: 'New folder', label: 'Folder name', hint: `It will be made inside “${folderPathText(parent)}”.` });
        if (name) {
          const f = await SAT.store.createFolder(name, parent);
          await loadLibrary();
          chosen = f.id;
        }
        draw();
        d.showModal();
      };
      d.onclose = () => {
        if (d.returnValue === 'new') return; // reopened above
        resolve(d.returnValue === 'ok' ? chosen : undefined);
      };
      d.returnValue = '';
      draw();
      if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    });
  }

  // ---- laptop: drag a recording or folder onto a folder (or onto the path bar) to move it
  const DRAG_TYPE = 'application/x-slang-item';
  $('recent-list').addEventListener('dragstart', (e) => {
    const li = e.target.closest('li[data-project], li[data-folder]');
    if (!li) return;
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(li.dataset.folder ? { type: 'folder', id: li.dataset.folder } : { type: 'project', id: li.dataset.project }));
    e.dataTransfer.effectAllowed = 'move';
    li.classList.add('dragging');
  });
  $('recent-list').addEventListener('dragend', (e) => {
    const li = e.target.closest('li');
    if (li) li.classList.remove('dragging');
    document.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target'));
  });
  const dropTargetOf = (el) => el.closest('#recent-list li[data-folder], #lib-path [data-go]');
  $('recent').addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    const t = dropTargetOf(e.target);
    document.querySelectorAll('.drop-target').forEach((x) => x !== t && x.classList.remove('drop-target'));
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    t.classList.add('drop-target');
  });
  $('recent').addEventListener('drop', async (e) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    document.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target'));
    const t = dropTargetOf(e.target);
    if (!t) return;
    const item = JSON.parse(e.dataTransfer.getData(DRAG_TYPE));
    const target = t.dataset.folder || t.dataset.go || null;
    if (item.type === 'folder' && item.id === target) return;
    await moveItem(item, target);
  });

  /** Under the file name in the editor: which folder in "My work" the open work is saved in. */
  async function showWhere(folderId) {
    await loadLibrary();
    const text = folderId ? 'in ' + folderPathText(folderId) : '';
    $('save-where').textContent = S.cut.batch ? '' : text;
    $('batch-save-where').textContent = S.cut.batch ? text : '';
  }

  async function resumeProject(id) {
    busy('Opening your saved work…');
    try {
      const p = await SAT.store.getProject(id);
      const rows = await SAT.store.getFiles(id);
      if (!p || !rows.length) { done(); return toast('That saved work could not be found.'); }
      const files = rows.map((r) => {
        const f = new File([r.blob], r.name, { type: r.blob.type });
        f.relPath = r.path;
        return f;
      });
      if (p.kind === 'folder') await loadCutBatch(files, p.name, p);
      else await loadCutFile(files[0], p);
    } catch (err) {
      console.error(err);
      done();
      toast('Could not open the saved work: ' + err.message, 6000);
    }
  }

  // ------------------------------------------------------------------ project files: move work between devices
  // See js/projectfile.js for the file format. "Workspace" = the things outside the project that its clip names
  // depend on (sentence list, ID sequence, default language) plus the output settings, so the other device
  // produces exactly the same clips.
  function workspaceSnapshot() {
    return {
      sentencesText: $('sentences').value, naming: Object.assign({}, S.naming),
      defaultLang: $('default-lang').value, settings: Object.assign({}, S.settings),
    };
  }
  /** Take over the sentence list, ID sequence, default language and settings from a project file. */
  function applyWorkspace(ws) {
    if (!ws) return;
    if (typeof ws.sentencesText === 'string') { $('sentences').value = ws.sentencesText; }
    if (ws.naming) {
      Object.assign(S.naming, ws.naming);
      $('seq-start').value = S.naming.start;
      document.querySelectorAll('input[name="name-mode"]').forEach((r) => (r.checked = r.value === S.naming.mode));
    }
    if (typeof ws.defaultLang === 'string') $('default-lang').value = ws.defaultLang;
    if (ws.settings) { Object.assign(S.settings, ws.settings); settingsToUI(); }
    parseSentences();
    save();
  }

  /** The files of the open work: from this device's saved copy, or (if it could not be saved) from memory. */
  async function currentFiles() {
    const c = S.cut;
    if (c.projectId) {
      const rows = await SAT.store.getFiles(c.projectId);
      if (rows.length) return rows.map((r) => ({ name: r.name, path: r.path, blob: r.blob }));
    }
    if (c.batch) return c.batchFiles || [];
    return c.file ? [{ name: c.file.name, path: c.file.name, blob: c.file }] : [];
  }

  async function saveProjectFile() {
    const c = S.cut;
    if (!c.file && !c.batch) return;
    busy('Preparing the project file…');
    try {
      save(true);
      await projectWrite; // make sure the latest changes are in
      const p = c.projectId ? await SAT.store.getProject(c.projectId) : null;
      const file = await SAT.projectFile.build({
        kind: c.batch ? 'folder' : 'recording', name: c.batch ? c.batchName : c.file.name, title: p && p.title, created: p && p.created,
        state: projectState(), workspace: workspaceSnapshot(), files: await currentFiles(), appVersion: APP_VERSION,
      });
      done();
      showShareDialog(file);
    } catch (err) {
      console.error(err);
      done();
      toast('Could not make the project file: ' + err.message, 7000);
    }
  }
  $('cut-save-file').addEventListener('click', saveProjectFile);
  $('batch-save-file').addEventListener('click', saveProjectFile);

  async function exportSavedProject(id) {
    busy('Preparing the project file…');
    try {
      const p = await SAT.store.getProject(id);
      const rows = await SAT.store.getFiles(id);
      const file = await SAT.projectFile.build({
        kind: p.kind, name: p.name, title: p.title, created: p.created, state: p.state, workspace: workspaceSnapshot(),
        files: rows.map((r) => ({ name: r.name, path: r.path, blob: r.blob })), appVersion: APP_VERSION,
      });
      done();
      showShareDialog(file);
    } catch (err) {
      console.error(err);
      done();
      toast('Could not make the project file: ' + err.message, 7000);
    }
  }

  let shareFile = null;
  function showShareDialog(file) {
    shareFile = file;
    $('share-name').textContent = file.name;
    $('share-size').textContent = fmtBytes(file.size);
    // phones (and some computers) can hand the file straight to WhatsApp, Drive, email…
    const canShare = !!(navigator.canShare && navigator.share && (() => { try { return navigator.canShare({ files: [file] }); } catch (e) { return false; } })());
    $('share-send').hidden = !canShare;
    $('share-download').classList.toggle('primary', !canShare); // the main button when it is the only way
    $('share-how').textContent = canShare ? 'press Share… and choose WhatsApp, Google Drive, email, Nearby Share…' : 'with WhatsApp, email, Google Drive or a USB cable';
    const d = $('share-dialog');
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  $('share-download').addEventListener('click', () => {
    if (!shareFile) return;
    download(shareFile, shareFile.name);
    toast('Saved to your Downloads.');
  });
  $('share-send').addEventListener('click', async () => {
    if (!shareFile) return;
    try {
      await navigator.share({ files: [shareFile], title: shareFile.name });
    } catch (err) {
      if (err && err.name === 'AbortError') return; // the person closed the share menu
      download(shareFile, shareFile.name);
      toast('Sharing did not work here, so the file was downloaded instead.', 5000);
    }
  });

  /** Open a project file from another device: keep a copy on this device, then continue the work. */
  async function importProjectFile(file) {
    busy('Opening the project file…');
    let data;
    try {
      data = await SAT.projectFile.read(file);
    } catch (err) {
      done();
      return toast(err.message, 8000);
    }
    const bytes = data.files.reduce((sum, f) => sum + f.blob.size, 0);
    const existing = await findProject(data.kind, data.name, bytes);
    let folderId = lib.folderId, title = data.title || ''; // a new copy goes in the folder that is open
    if (existing) {
      folderId = existing.folderId || null; // a replaced copy keeps its place and name in My work
      title = data.title || existing.title || '';
      done();
      const useFile = confirm(`“${data.name}” is already on this device (saved ${fmtAgo(existing.updated)}).\n\nOK — replace it with the work in this project file.\nCancel — keep the version on this device.`);
      if (!useFile) return resumeProject(existing.id);
      busy('Opening the project file…');
      await SAT.store.deleteProject(existing.id);
    }
    applyWorkspace(data.workspace); // before opening, so the clips get the same names as on the other device
    try {
      const p = await SAT.store.createProject({ kind: data.kind, name: data.name, title, folderId, files: data.files, state: data.state });
      await resumeProject(p.id);
      toast(`Opened “${data.name}” from the project file (${(data.state.segments || []).length} clips). It is saved on this device now too.`, 6000);
    } catch (err) {
      // not enough space to keep a copy: open it anyway, without saving
      console.warn('could not store imported project', err);
      const files = data.files.map((f) => { const x = new File([f.blob], f.name, { type: f.blob.type }); x.relPath = f.path; return x; });
      const project = { id: null, state: data.state };
      if (data.kind === 'folder') await loadCutBatch(files, data.name, project);
      else await loadCutFile(files[0], project);
      toast('Opened the project file, but this device has no room to keep a copy — save a project file again before closing.', 8000);
    }
  }
  $('project-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f && SAT.backup.isBackupFile(f)) return restoreBackup(f);
    if (f) importProjectFile(f);
  });

  // ------------------------------------------------------------------ player
  const player = (SAT.player = {
    ctx: null, src: null, startedAt: 0, offset: 0, owner: null, onStop: null,
    rate: 1,          // playback speed (0.5 – 1.5); the pitch changes with it, like a tape
    loop: null,       // { start, end } while a looping clip plays
    ensure() {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    },
    /** Play `buffer` from `start` to `end` (seconds; end = null plays to the end). opts.loop repeats that range. */
    play(buffer, start, end, owner, onStop, opts) {
      this.stop();
      // a cleaned copy of a clip is its own little buffer: mapTo = where it starts on the long recording,
      // so the playhead on the waveform can still move along with it
      this.mapTo = opts && opts.mapTo != null ? opts.mapTo : null;
      const ctx = this.ensure();
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.playbackRate.value = this.rate;
      s.connect(ctx.destination);
      start = clamp(start || 0, 0, buffer.duration);
      this.loop = null;
      if (opts && opts.loop) {
        const ls = opts.loopStart != null ? opts.loopStart : start;
        const le = end != null ? end : buffer.duration;
        s.loop = true;
        s.loopStart = ls;
        s.loopEnd = le;
        this.loop = { start: ls, end: le };
        s.start(0, start);
      } else if (end != null) s.start(0, start, Math.max(0.01, end - start)); // duration is in buffer time
      else s.start(0, start);
      this.src = s;
      this.startedAt = ctx.currentTime;
      this.offset = start;
      this.owner = owner;
      this.onStop = onStop || null;
      s.onended = () => { if (this.src === s) this.stop(); };
      updatePlayButtons();
    },
    stop() {
      const s = this.src;
      const cb = this.onStop;
      this.src = null; this.owner = null; this.onStop = null; this.loop = null; this.mapTo = null;
      if (s) { try { s.stop(); } catch (e) { /* already stopped */ } }
      if (cb) cb();
      updatePlayButtons();
    },
    get playing() { return !!this.src; },
    /** Where playback is now, in seconds of the buffer (allows for speed and looping). */
    position() {
      const p = this.offset + (this.ctx.currentTime - this.startedAt) * this.rate;
      if (this.loop && p > this.loop.end) {
        const len = this.loop.end - this.loop.start;
        return len > 0 ? this.loop.start + ((p - this.loop.start) % len) : this.loop.start;
      }
      return p;
    },
  });

  const icon = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;

  function updatePlayButtons() {
    const mainOn = player.playing && player.owner === 'main';
    $('btn-play').innerHTML = icon(mainOn ? 'pause' : 'play');
    $('btn-play').setAttribute('aria-label', mainOn ? 'Pause' : 'Play');
    const segOn = player.playing && (player.owner === 'seg' || player.owner === 'segprev');
    $('seg-play').innerHTML = icon(segOn ? 'stop' : 'play') + (segOn ? ' Stop' : ' Play');
    document.querySelectorAll('[data-play-seg]').forEach((b) => {
      const on = segOn && S.cut.selected === +b.dataset.playSeg;
      b.innerHTML = icon(on ? 'stop' : 'play');
      b.classList.toggle('on', on);
    });
    document.querySelectorAll('[data-play-item]').forEach((b) => {
      const on = player.playing && player.owner === 'item' + b.dataset.playItem;
      b.innerHTML = icon(on ? 'stop' : 'play');
      b.classList.toggle('on', on);
    });
  }

  // ------------------------------------------------------------------ settings UI
  /** Show S.settings in the settings window (at start-up, and when a project file brings its own settings). */
  function settingsToUI() {
    const s = S.settings;
    $('set-rate').value = s.rate;
    $('set-bits').value = s.bits;
    $('set-template').value = s.template;
    $('set-underscores').checked = s.underscores;
    $('set-folders').checked = s.folders;
    $('set-denoise').checked = s.denoise;
    $('set-strength').value = s.denoiseStrength;
    $('set-strength-out').textContent = s.denoiseStrength + ' dB';
    $('set-highpass').checked = s.highpass;
    $('set-trim').checked = s.trim;
    $('set-normalize').checked = s.normalize;
    $('set-preview').checked = s.preview;
    $('set-dereverb').checked = s.dereverb;
    $('set-dereverb-strength').value = s.dereverbStrength;
    syncHearMode();
    updateSummary();
  }

  function bindSettings() {
    const s = Object.assign(S.settings, saved.settings || {});
    settingsToUI();

    const read = () => {
      s.rate = +$('set-rate').value;
      s.bits = +$('set-bits').value;
      s.template = $('set-template').value || '{name}';
      s.underscores = $('set-underscores').checked;
      s.folders = $('set-folders').checked;
      s.denoise = $('set-denoise').checked;
      s.denoiseStrength = +$('set-strength').value;
      s.highpass = $('set-highpass').checked;
      s.trim = $('set-trim').checked;
      s.normalize = $('set-normalize').checked;
      s.preview = $('set-preview').checked;
      s.dereverb = $('set-dereverb').checked;
      s.dereverbStrength = $('set-dereverb-strength').value;
      syncHearMode();
      $('set-strength-out').textContent = s.denoiseStrength + ' dB';
      S.cut.profile = null; // clean-up settings changed: rebuild noise fingerprint
      updateSummary();
      save();
    };
    $('settings').querySelectorAll('input,select').forEach((el) => el.addEventListener('input', read));
    updateSummary();
  }

  /** The clip's "Original / Cleaned" switch and the "Preview with clean-up" setting are the same thing. */
  function syncHearMode() {
    const v = S.settings.preview ? 'cleaned' : 'original';
    document.querySelectorAll('input[name="hear-mode"]').forEach((r) => (r.checked = r.value === v));
  }
  document.querySelectorAll('input[name="hear-mode"]').forEach((r) =>
    r.addEventListener('change', () => {
      S.settings.preview = r.value === 'cleaned';
      $('set-preview').checked = S.settings.preview;
      save();
      const s = S.settings;
      if (S.settings.preview && !s.denoise && !s.dereverb && !s.highpass && !s.normalize && !s.trim) {
        toast('No clean-up is switched on yet — choose it in Output settings (top right).', 5000);
      }
      // play the clip again so the difference can be heard straight away
      if (S.cut.selected >= 0) playSegment(S.cut.selected, true);
    })
  );

  /** Short text in the top bar, e.g. "WAV · 16 kHz · 16-bit · Noise reduction" */
  function updateSummary() {
    const s = S.settings;
    const parts = ['WAV', (s.rate / 1000).toString().replace(/\.0+$/, '') + ' kHz', s.bits + '-bit'];
    if (s.denoise) parts.push('Noise reduction');
    if (s.dereverb) parts.push('Echo reduction');
    $('output-summary').textContent = parts.join(' · ');
  }

  function openSettings(e) {
    if (e) e.preventDefault();
    const d = $('settings');
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  $('open-settings').addEventListener('click', openSettings);
  document.addEventListener('click', (e) => { if (e.target.closest('[data-open-settings]')) openSettings(e); });
  // clicking the dark area around the settings window closes it
  $('settings').addEventListener('click', (e) => { if (e.target === $('settings')) $('settings').close(); });

  // ------------------------------------------------------------------ tabs
  document.querySelectorAll('.tab').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
      document.querySelectorAll('.tabpanel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + b.dataset.tab));
      if (b.dataset.tab === 'cut') requestAnimationFrame(drawWave);
    })
  );

  // ------------------------------------------------------------------ languages
  function languages() {
    return $('languages').value.split(',').map((x) => x.trim()).filter(Boolean);
  }
  function refreshLangList() {
    const set = new Set(languages());
    set.add($('default-lang').value.trim());
    S.sentences.forEach((x) => x.lang && set.add(x.lang));
    S.cut.segments.forEach((x) => x.lang && set.add(x.lang));
    S.sort.items.forEach((x) => x.lang && set.add(x.lang));
    set.delete('');
    $('lang-list').innerHTML = [...set].map((l) => `<option value="${esc(l)}">`).join('');
    const bulk = $('sort-bulk-lang');
    const cur = bulk.value;
    bulk.innerHTML = languages().map((l) => `<option>${esc(l)}</option>`).join('') + '<option value="">(none)</option>';
    if (cur && [...bulk.options].some((o) => o.value === cur)) bulk.value = cur;
  }

  // ------------------------------------------------------------------ sentences
  function parseSentences() {
    S.sentences = $('sentences').value
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+$/, ''))
      .filter((l) => l.trim() !== '')
      .map((l) => {
        // "text", "text<TAB>language", or — when the first part looks like an ID (ANI_6051) — "ID<TAB>text[<TAB>language]"
        const parts = l.split('\t').map((x) => x.trim());
        if (parts.length >= 2 && looksLikeId(parts[0]) && parts[1] && !looksLikeId(parts[1])) {
          return { id: parts[0], text: parts[1], lang: parts[2] || '' };
        }
        if (looksLikeId(parts[0]) && !parts.slice(1).some(Boolean)) return { id: parts[0], text: '', lang: '' }; // just an ID
        return { id: '', text: parts[0], lang: parts[1] || '' };
      });
    syncAuto();
    renderNaming();
    refreshLangList();
  }

  // ---- uploading the text: Word (.docx), CSV / TSV or TXT (js/textfile.js)
  let csvRows = null;
  $('csv-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    busy('Reading ' + f.name + '…');
    let data;
    try { data = await SAT.textFile.read(f); } catch (err) { done(); return toast(err.message, 8000); }
    done();
    if (data.kind === 'lines') {
      if (!data.lines.length) return toast('That file has no text in it.');
      $('sentences').value = data.lines.map((l) => l.replace(/\t+/g, ' ')).join('\n');
      $('csv-map').hidden = true;
      parseSentences(); renderSegments(); save();
      return toast(`Loaded ${S.sentences.length} sentences from ${f.name}.`);
    }
    csvSheets = data.sheets || null;
    $('csv-sheet-row').hidden = !csvSheets || csvSheets.length < 2;
    if (csvSheets) $('csv-sheet').innerHTML = csvSheets.map((sh, i) => `<option value="${i}">${esc(sh.name)} (${sh.rows.length} rows)</option>`).join('');
    showTable(data.rows);
  });
  let csvSheets = null;
  $('csv-sheet').addEventListener('change', () => showTable(csvSheets[+$('csv-sheet').value].rows));
  const colLetter = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  /** Fill the column picker for a table (an Excel sheet, a Word table or a CSV) and guess the columns. */
  function showTable(rows) {
    csvRows = rows;
    if (!csvRows.length) return toast('That sheet looks empty.');
    const header = csvRows[0];
    const width = Math.max(...csvRows.map((r) => r.length));
    const col = (i) => esc(colLetter(i) + (header[i] ? ' · ' + header[i] : ''));
    const opts = Array.from({ length: width }, (_, i) => `<option value="${i}">${col(i)}</option>`).join('');
    $('csv-id-col').innerHTML = '<option value="-1">(no IDs)</option>' + opts;
    $('csv-name-col').innerHTML = '<option value="-1">(none — IDs only)</option>' + opts;
    $('csv-lang-col').innerHTML = '<option value="-1">(none — use default)</option>' + opts;
    // guess the columns: by their heading, else by what is in them
    const body = csvRows.slice(1);
    const share = (i, test) => body.filter((r) => test((r[i] || '').trim())).length / Math.max(1, body.length);
    const byHead = (re) => header.findIndex((h) => re.test(h || ''));
    let idCol = byHead(/(^|_|\b)(id|code|no\.?|number)\b/i);
    if (idCol < 0) idCol = Array.from({ length: width }, (_, i) => i).find((i) => share(i, looksLikeId) > 0.6) ?? -1;
    let textCol = byHead(/sentence|text|phrase|transcript|english|tiv|translation/i);
    if (textCol < 0 || textCol === idCol) {
      const avg = (i) => body.reduce((s, r) => s + (r[i] || '').length, 0) / Math.max(1, body.length);
      textCol = Array.from({ length: width }, (_, i) => i).filter((i) => i !== idCol).sort((a, b) => avg(b) - avg(a))[0] ?? -1;
    }
    if (textCol >= 0 && share(textCol, (v) => v) < 0.3) textCol = -1; // an (almost) empty column is no sentence column
    const langCol = byHead(/^lang|language/i);
    $('csv-id-col').value = idCol;
    $('csv-name-col').value = textCol;
    $('csv-lang-col').value = langCol >= 0 ? langCol : -1;
    $('csv-header').checked = !looksLikeId((header[idCol] || '').trim()); // a first row that is data has an ID in it
    renderCsvPreview();
    $('csv-map').hidden = false;
    $('csv-map').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  /** The table as sentence lines: "ID<TAB>text[<TAB>language]" or "text[<TAB>language]". */
  function csvLines() {
    const ic = +$('csv-id-col').value, nc = +$('csv-name-col').value, lc = +$('csv-lang-col').value;
    const clean = (v) => (v || '').replace(/[\t\r\n]+/g, ' ').trim();
    const rows = $('csv-header').checked ? csvRows.slice(1) : csvRows;
    return rows.map((r) => {
      const id = ic >= 0 ? clean(r[ic]) : '', t = nc >= 0 ? clean(r[nc]) : '', l = lc >= 0 ? clean(r[lc]) : '';
      if (!t) return id; // IDs only (or an empty row)
      return (id ? id + '\t' : '') + t + (l ? '\t' + l : '');
    }).filter(Boolean);
  }
  function renderCsvPreview() {
    const lines = csvLines();
    $('csv-preview').innerHTML = lines.slice(0, 3).map((l, i) => {
      const p = l.split('\t');
      const id = +$('csv-id-col').value >= 0 ? p.shift() : '';
      if (!p.length) p.push('');
      return `<div>${i + 1}. ${id ? `<b>${esc(id)}</b> · ` : ''}${esc(p[0] || '')}${p[1] ? ` <span class="muted">(${esc(p[1])})</span>` : ''}</div>`;
    }).join('') + (lines.length > 3 ? `<div>… ${lines.length} sentences in all</div>` : '');
  }
  ['csv-id-col', 'csv-name-col', 'csv-lang-col', 'csv-header'].forEach((id) => $(id).addEventListener('change', renderCsvPreview));
  $('csv-cancel').addEventListener('click', () => ($('csv-map').hidden = true));
  $('csv-apply').addEventListener('click', () => {
    if (!csvRows) return;
    if (+$('csv-id-col').value < 0 && +$('csv-name-col').value < 0) return toast('Choose an ID column, a sentence column, or both.');
    const lines = csvLines();
    $('sentences').value = lines.join('\n');
    $('csv-map').hidden = true;
    // with IDs, clips are named after them (the sentence list mode does that)
    if (+$('csv-id-col').value >= 0 && S.naming.mode !== 'sentences') {
      S.naming.mode = 'sentences';
      document.querySelectorAll('input[name="name-mode"]').forEach((r) => (r.checked = r.value === 'sentences'));
    }
    parseSentences(); renderSegments(); save();
    const ids = S.sentences.filter((x) => x.id).length;
    toast(`Loaded ${S.sentences.length} sentences${ids ? ` with IDs (${S.sentences[0].id}…)` : ''}.`);
  });
  $('sentences').addEventListener('input', () => { parseSentences(); renderSegments(); save(); });
  $('default-lang').addEventListener('input', () => { syncAuto(); renderSegments(); refreshLangList(); save(); });

  // ------------------------------------------------------------------ naming: sentence list or ID sequence
  /**
   * Split an ID like "ANI_6051" into the part before the number, the number and the part after it.
   * The LAST group of digits is the one that counts up, so "ANI2_0099" → ANI2_0100.
   * Returns null when there is no number to count from.
   */
  function parseSeq(start) {
    const m = String(start || '').trim().match(/^(.*?)(\d+)(\D*)$/);
    if (!m) return null;
    return { prefix: m[1], num: parseInt(m[2], 10), width: m[2].length, suffix: m[3] };
  }
  /** The ID for clip number i (0-based): seqId(0) = first ID, seqId(1) = the next, … */
  function seqId(i, start) {
    const p = parseSeq(start == null ? S.naming.start : start);
    if (!p) return '';
    return p.prefix + String(p.num + i).padStart(p.width, '0') + p.suffix;
  }
  /** The automatic name for clip i, following the chosen naming mode. */
  /** File name without folder or extension: "clips/tiv/ANI_6051.wav" → "ANI_6051" */
  const baseName = (p) => String(p || '').split('/').pop().replace(/\.[^.]+$/, '');
  /** Does this look like a sentence ID (letters, then _ or -, then digits), e.g. ANI_6051? */
  const looksLikeId = (n) => /^[A-Za-z][A-Za-z0-9]*[_-]\d+$/.test(n);

  /**
   * The automatic name for clip i, following the chosen naming mode.
   * `source` (optional) is the clip's original file path, used by the "File names" mode.
   */
  function nameFor(i, source) {
    if (S.naming.mode === 'sequence') return seqId(i);
    if (S.naming.mode === 'sentences' && S.sentences[i] && S.sentences[i].id) return S.sentences[i].id; // IDs from the text
    if (S.naming.mode === 'files') {
      const src = source !== undefined ? source : S.cut.segments[i] && S.cut.segments[i].source;
      return baseName(src);
    }
    const sent = S.sentences[i];
    return sent ? sent.text : '';
  }

  function renderNaming() {
    const seq = S.naming.mode === 'sequence';
    const files = S.naming.mode === 'files';
    $('files-box').hidden = !files;
    $('files-note').hidden = !files || S.cut.batch;
    $('batch-keep-names').hidden = files || !batchLooksNamed();
    $('seq-box').hidden = !seq;
    $('seq-use-ids').hidden = !(seq && S.sentences.some((x) => x.id));
    $('sentences-note').hidden = !seq;
    const preview = $('seq-preview');
    const p = parseSeq(S.naming.start);
    if (!seq) {
      // nothing else to show
    } else if (!p) {
      preview.textContent = 'The ID needs a number at the end, e.g. ANI_6051.';
      preview.classList.add('error');
    } else {
      const n = Math.max(S.cut.segments.length, 3);
      const ids = [seqId(0), seqId(1), seqId(2)];
      preview.textContent = ids.join(', ') + (n > 3 ? ' … ' + seqId(n - 1) : '');
      preview.classList.remove('error');
    }
    const cont = $('seq-continue');
    cont.hidden = !(seq && S.naming.next && S.naming.next !== S.naming.start);
    if (!cont.hidden) cont.textContent = `Continue from the last export: start at ${S.naming.next}`;
    const ns = S.sentences.length;
    $('sentence-count').textContent = ns ? ns + ' sentence' + (ns === 1 ? '' : 's') : '';
    renderSliceHint();
    renderNamesSummary();
    updateSteps();
  }

  document.querySelectorAll('input[name="name-mode"]').forEach((r) =>
    r.addEventListener('change', () => {
      S.naming.mode = r.value;
      syncAuto(); renderNaming(); renderSegments(); if (S.cut.batch) renderBatchInfo(); save();
    })
  );
  $('seq-start').addEventListener('input', (e) => {
    S.naming.start = e.target.value.trim();
    syncAuto(); renderNaming(); renderSegments(); save();
  });
  $('seq-use-ids-btn').addEventListener('click', () => {
    S.naming.mode = 'sentences';
    document.querySelectorAll('input[name="name-mode"]').forEach((r) => (r.checked = r.value === 'sentences'));
    syncAuto(); renderNaming(); renderSegments(); save();
    toast('Clips are now named with the IDs from your list.');
  });
  $('seq-continue').addEventListener('click', () => {
    $('seq-start').value = S.naming.start = S.naming.next;
    syncAuto(); renderNaming(); renderSegments(); save();
    toast('First ID set to ' + S.naming.start);
  });

  // ------------------------------------------------------------------ cut: loading
  const NOISE_AUTO_TEXT = 'Automatic — the quietest part of the recording is used to learn what the background noise sounds like.';
  function onCutFilePicked(e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) loadCutFile(f);
  }
  $('cut-file').addEventListener('change', onCutFilePicked);
  $('cut-file-2').addEventListener('change', onCutFilePicked);
  const cutTab = $('tab-cut');
  const isLibraryDrag = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('application/x-slang-item');
  cutTab.addEventListener('dragover', (e) => { if (isLibraryDrag(e)) return; e.preventDefault(); cutTab.classList.add('drop'); });
  cutTab.addEventListener('dragleave', (e) => { if (e.target === cutTab) cutTab.classList.remove('drop'); });
  cutTab.addEventListener('drop', async (e) => {
    if (isLibraryDrag(e)) return; // moving things inside My work, handled there
    e.preventDefault();
    cutTab.classList.remove('drop');
    const dropped = await droppedFiles(e.dataTransfer);
    if (dropped.length === 1 && SAT.backup.isBackupFile(dropped[0])) return restoreBackup(dropped[0]);
    if (dropped.length === 1 && SAT.projectFile.isProjectFile(dropped[0])) return importProjectFile(dropped[0]);
    const files = dropped.filter(isAudio);
    if (!files.length) return toast('That is not an audio file.');
    // one file = a long recording to cut; several files or a folder = clips to name
    if (files.length === 1 && !files[0].fromFolder) loadCutFile(files[0]);
    else loadCutBatch(files, files[0].fromFolder || 'Dropped files');
  });
  $('cut-folder').addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const folder = files.length && files[0].webkitRelativePath ? files[0].webkitRelativePath.split('/')[0] : 'Folder';
    loadCutBatch(files, folder);
  });
  $('cut-files').addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    loadCutBatch(files, files.length === 1 ? files[0].name : files.length + ' files');
  });
  /** Back to the start screen. A closed recording's clips are remembered and come back when it is reopened. */
  function closeCut() {
    player.stop();
    save(true); // write now, while S.cut still describes the recording being closed
    Object.assign(S.cut, { batch: false, segments: [], selected: -1, file: null, key: null, buffer: null, samples: null, peaks: null, markIn: null, projectId: null, projectMarker: null });
    resetHistory();
    $('cut-batch').hidden = true;
    $('cut-editor').hidden = true;
    $('cut-empty').hidden = false;
    renderSegments();
    $('save-where').textContent = '';
    $('batch-save-where').textContent = '';
    projectWrite.then(renderRecent); // after the last save has been written
  }
  $('batch-close').addEventListener('click', closeCut);
  $('cut-close').addEventListener('click', closeCut);

  const isAudio = (f) => AUDIO_EXT.test(f.name) || (f.type || '').startsWith('audio/');
  /** Natural order: clip2 before clip10, so the ID sequence follows the team's numbering. */
  const naturalCompare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

  /** Files from a drag & drop, including the contents of dropped folders. */
  async function droppedFiles(dt) {
    const entries = [...(dt.items || [])].map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    if (!entries.length || !entries.some((en) => en.isDirectory)) return [...dt.files];
    const out = [];
    const walk = async (entry, root) => {
      if (entry.isFile) {
        const f = await new Promise((res, rej) => entry.file(res, rej));
        f.relPath = entry.fullPath.replace(/^\//, '');
        f.fromFolder = root;
        out.push(f);
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        let batch;
        do {
          batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          for (const child of batch) await walk(child, root);
        } while (batch.length);
      }
    };
    for (const en of entries) await walk(en, en.isDirectory ? en.name : 'Dropped files');
    return out;
  }

  /** Open many short files at once. Each file becomes one clip, named by the ID sequence or sentence list. */
  async function loadCutBatch(fileList, label, project) {
    const files = fileList.filter(isAudio);
    const pathOf = (f) => f.relPath || f.webkitRelativePath || f.name;
    // order by file name (so tiv/ANI_6051 comes before english/ANI_6052), then by folder
    files.sort((a, b) => naturalCompare(a.name, b.name) || naturalCompare(pathOf(a), pathOf(b)));
    if (!files.length) return toast('No audio files found in that selection.');
    player.stop();
    const segs = [];
    let failed = 0;
    for (let i = 0; i < files.length; i++) {
      busy(`Reading ${i + 1} of ${files.length}: ${files[i].name}`, i / files.length);
      await sleep(0);
      try {
        const buffer = await SAT.audio.decodeFile(files[i], S.settings.rate);
        // a file inside a sub-folder of the chosen folder (e.g. "clips/english/ANI_6052.wav") takes the
        // sub-folder's name as its language — that is how this app's own exports are laid out
        const parts = pathOf(files[i]).split('/');
        const folderLang = parts.length >= 3 ? parts[parts.length - 2] : '';
        segs.push({ start: 0, end: buffer.duration, buffer, file: files[i], fileIndex: i, source: pathOf(files[i]), folderLang, name: '', lang: '', customName: false, customLang: false });
      } catch (err) {
        console.warn('decode failed', files[i].name, err);
        failed++;
      }
    }
    done();
    const c = S.cut;
    const bytes = files.reduce((sum, f) => sum + f.size, 0);
    if (!project) project = await findProject('folder', label, bytes);
    let clips = segs;
    if (project && project.state.segments) {
      // put back the saved order, names and languages; clips removed earlier stay removed
      const byIndex = new Map(segs.map((s) => [s.fileIndex, s]));
      clips = project.state.segments.map((ss) => byIndex.has(ss.fileIndex) ? Object.assign(byIndex.get(ss.fileIndex), {
        name: ss.name, lang: ss.lang, customName: ss.customName, customLang: ss.customLang, forced: false, reviewed: !!ss.reviewed,
      }) : null).filter(Boolean);
    }
    Object.assign(c, {
      batch: true, batchName: label, segments: clips, batchFiles: files.map((f) => ({ name: f.name, path: pathOf(f), blob: f })), selected: clips.length ? 0 : -1,
      file: null, buffer: null, samples: null, peaks: null, key: null, markIn: null, noise: null, profile: null,
      projectId: null, projectMarker: null,
    });
    resetHistory();
    c.notes = '';
    c.done = !!(project && project.done);
    loadRecordingText(project && project.state);
    if (project) restoreState(project.state);
    renderNotes(true);
    renderDone();
    $('cut-empty').hidden = true;
    $('recent').hidden = true;
    $('cut-editor').hidden = true;
    $('cut-batch').hidden = false;
    setNamesFolded(namesConfigured());
    S.cut.finished = false;
    $('batch-name').textContent = (project && project.title) || label;
    $('batch-name').title = project && project.title ? 'Folder: ' + label : '';
    syncAuto();
    renderBatchInfo();
    renderSegments();
    if (project) {
      c.projectId = project.id || null;
      setSaveStatus(project.id ? 'saved' : 'off');
      showWhere(project.folderId);
      toast(`Continuing where you left off: ${clips.length} clips.`);
    } else {
      startProject('folder', label, files.map((f) => ({ blob: f, name: f.name, path: pathOf(f) })));
      if (failed) toast(`${failed} file(s) could not be opened and were skipped.`, 6000);
      else toast(`Loaded ${segs.length} clips.`);
    }
  }

  /** True when most files in the open folder are already named like IDs (ANI_6051.wav …). */
  function batchLooksNamed() {
    const segs = S.cut.batch ? S.cut.segments : [];
    if (!segs.length) return false;
    return segs.filter((s) => looksLikeId(baseName(s.source))).length >= segs.length * 0.8;
  }
  function renderBatchInfo() {
    const n = S.cut.segments.length;
    let info = `${n} clip${n === 1 ? '' : 's'}, in file-name order`;
    if (S.naming.mode !== 'files' && batchLooksNamed()) info += ' — these files are already named like IDs';
    else if (S.naming.mode === 'sentences') info += ' — tip: choose “ID sequence” or “File names” under Clip names';
    $('batch-info').textContent = info;
    renderNaming();
  }
  $('batch-keep-names').addEventListener('click', () => {
    S.naming.mode = 'files';
    document.querySelectorAll('input[name="name-mode"]').forEach((r) => (r.checked = r.value === 'files'));
    syncAuto(); renderNaming(); renderSegments(); renderBatchInfo(); save();
    toast('Clips now keep their file names.');
  });

  /** The audio for one clip: its own file in folder mode, or a slice of the long recording. */
  function clipAudio(seg) {
    if (seg.buffer) return { samples: seg.buffer.getChannelData(0), sr: seg.buffer.sampleRate, ownFile: true };
    const c = S.cut;
    return { samples: c.samples.slice(Math.floor(seg.start * c.sr), Math.ceil(seg.end * c.sr)), sr: c.sr, ownFile: false };
  }

  /** Open a long recording. `project` = continue saved work (from the "Continue where you left off" list). */
  async function loadCutFile(f, project) {
    player.stop();
    busy('Decoding ' + f.name + '…');
    await sleep(30);
    try {
      const sr = S.settings.rate;
      const buffer = await SAT.audio.decodeFile(f, sr);
      const c = S.cut;
      c.file = f;
      c.buffer = buffer;
      c.samples = buffer.getChannelData(0); c._thr = null;
      c.sr = buffer.sampleRate;
      c.duration = buffer.duration;
      c.peaks = buildPeaks(c.samples);
      c.selected = -1;
      c.markIn = null;
      c.playhead = 0;
      c.viewStart = 0;
      c.viewDur = c.duration;
      c.noise = null;
      c.profile = null;
      c.batch = false;
      c.projectId = null;
      c.projectMarker = null;
      resetHistory();
      $('cut-batch').hidden = true;
      $('noise-info').textContent = NOISE_AUTO_TEXT;
      c.key = f.name + '|' + f.size;
      // saved work for this file? (opened from the list, or the same file opened again)
      if (!project) project = await findProject('recording', f.name, f.size);
      const prev = !project && saved.files && saved.files[c.key]; // older versions kept only clip positions
      const savedSegs = project ? project.state.segments || [] : prev ? prev.segments : [];
      c.segments = savedSegs.map((s) => Object.assign({}, s));
      c.notes = '';
      c.done = !!(project && project.done);
      loadRecordingText(project && project.state);
      if (project) restoreState(project.state);
      renderNotes(true);
    renderDone();
      $('cut-editor').hidden = false;
      setNamesFolded(namesConfigured());
      S.cut.finished = false;
      $('cut-empty').hidden = true;
      $('recent').hidden = true;
      $('cut-file-info').textContent = (project && project.title) || f.name; // the name given in My work, if any
      $('cut-file-info').title = project && project.title ? 'File: ' + f.name : '';
      syncAuto();
      renderSegments();
      resizeCanvas();
      $('zoom').value = Math.round(clamp(zoomFrac(), 0, 1) * 1000);
      if (project) {
        c.projectId = project.id || null;
        setSaveStatus(project.id ? 'saved' : 'off');
        showWhere(project.folderId);
        toast(c.segments.length ? `Continuing where you left off: ${c.segments.length} clips.` : 'Continuing your saved work.');
      } else {
        startProject('recording', f.name, [{ blob: f, name: f.name }]);
        if (prev && prev.segments.length) toast(`Restored ${prev.segments.length} clips from last time.`);
        else if ($('slice-on-open').checked) { done(); await runAutoSlice(true); }
      }
    } catch (err) {
      console.error(err);
      toast('Could not open this file. It may be damaged or in an unsupported format.', 6000);
    }
    done();
  }

  function buildPeaks(samples) {
    const block = 256;
    const n = Math.ceil(samples.length / block);
    const min = new Float32Array(n);
    const max = new Float32Array(n);
    for (let b = 0; b < n; b++) {
      let lo = 1, hi = -1;
      const a = b * block, e = Math.min(samples.length, a + block);
      for (let i = a; i < e; i++) { const v = samples[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      min[b] = lo; max[b] = hi;
    }
    return { block, min, max };
  }

  // ------------------------------------------------------------------ cut: segments model
  function sortSegments() {
    if (S.cut.batch) return; // folder clips keep their file-name order
    const sel = S.cut.segments[S.cut.selected];
    S.cut.segments.sort((a, b) => a.start - b.start);
    S.cut.selected = sel ? S.cut.segments.indexOf(sel) : -1;
  }
  /** Clips without a hand-typed name/language follow the sentence list in order. */
  function syncAuto() {
    const def = $('default-lang').value.trim();
    S.cut.segments.forEach((s, i) => {
      const sent = S.sentences[i];
      if (!s.customName) s.name = nameFor(i, s.source);
      if (!s.customLang) s.lang = (sent && sent.lang) || s.folderLang || def;
    });
  }
  function addSegment(start, end) {
    if (end < start) [start, end] = [end, start];
    start = clamp(start, 0, S.cut.duration);
    end = clamp(end, 0, S.cut.duration);
    if (end - start < 0.05) return null;
    checkpoint();
    const seg = { start, end, name: '', lang: '', customName: false, customLang: false };
    S.cut.segments.push(seg);
    S.cut.selected = S.cut.segments.length - 1;
    sortSegments();
    syncAuto();
    renderSegments();
    drawWave();
    save();
    return seg;
  }
  function deleteSegment(i) {
    if (i < 0 || !S.cut.segments[i]) return;
    checkpoint();
    if (deleteExtraAudio(i)) return;
    S.cut.segments.splice(i, 1);
    S.cut.selected = Math.min(i, S.cut.segments.length - 1);
    syncAuto();
    renderSegments();
    drawWave();
    save();
  }
  /** Select clip i. scroll = also move the waveform to it (the clip list always scrolls to it). */
  function selectSegment(i, scroll) {
    S.cut.selected = i;
    renderSegments();
    const seg = S.cut.segments[i];
    if (seg && scroll && !seg.buffer) {
      const c = S.cut;
      if (seg.start < c.viewStart || seg.end > c.viewStart + c.viewDur) {
        c.viewStart = clamp(seg.start - c.viewDur * 0.2, 0, Math.max(0, c.duration - c.viewDur));
      }
    }
    if (seg) scrollListTo(i);
    drawWave();
  }

  // ---- quality checks (js/quality.js): measured once per clip, again only when its start/end change
  function clipMetrics(seg) {
    const key = seg.buffer ? 'file' + seg.fileIndex : seg.start.toFixed(3) + '|' + seg.end.toFixed(3);
    if (seg._qKey !== key || !seg._m) {
      const a = clipAudio(seg);
      seg._m = SAT.quality.measure(a.samples, a.sr);
      seg._qKey = key;
    }
    return seg._m;
  }
  function qualityOf(seg, typical) {
    if (!S.cut.samples && !seg.buffer) return { level: 'ok', issues: [] };
    return SAT.quality.judge(clipMetrics(seg), { typical });
  }
  const typicalLength = (segs) => SAT.quality.median(segs.map((s) => s.end - s.start));
  const qualityTag = (q) => q.level === 'ok' ? '' :
    `<span class="qtag ${q.level}" title="${esc(q.issues.map((i) => i.label).join(', '))}">${esc(q.issues[0].label)}${q.issues.length > 1 ? ' +' + (q.issues.length - 1) : ''}</span>`;
  const needsAttention = (i) => S.cut.segments[i] && S.cut.segments[i]._q && S.cut.segments[i]._q.level !== 'ok';

  /** The sentence of clip i from the uploaded / pasted text ('' if none). */
  const sentenceText = (i) => (S.sentences[i] ? S.sentences[i].text : '');

  /**
   * Compare each clip's length with its sentence: the typical speaking rate (median of length ÷ text weight) times the
   * sentence's weight is what its length should be. Far longer → probably two sentences or a late cut; far shorter →
   * probably cut too early. Adds an amber label to the clip's quality result.
   */
  function addTextFit() {
    const c = S.cut;
    if (c.batch || !S.sentences.length || !c.segments.length) return;
    const n = Math.min(c.segments.length, S.sentences.length);
    const rate = [];
    for (let i = 0; i < n; i++) rate.push((c.segments[i].end - c.segments[i].start) / SAT.audio.textWeight(S.sentences[i].text));
    const typical = SAT.quality.median(rate);
    if (!typical) return;
    for (let i = 0; i < n; i++) {
      const s = c.segments[i], fit = rate[i] / typical;
      s.fit = fit;
      const q = s._q;
      if (fit > 1.8) q.issues.push({ code: 'text-long', level: 'warning', label: 'Longer than its text', advice: 'This clip is much longer than its sentence suggests — it may hold two sentences, or end too late. Listen; use Split or move the end.' });
      else if (fit < 0.55) q.issues.push({ code: 'text-short', level: 'warning', label: 'Shorter than its text', advice: 'This clip is much shorter than its sentence suggests — it may be cut too early, or hold only part of the sentence. Listen; use Join next or move the edges.' });
      else continue;
      if (q.level === 'ok') q.level = 'warning';
    }
  }

  /** "Looks right — next clip": mark the selected clip as checked, then select and play the next unchecked one. */
  function markCheckedAndNext() {
    const c = S.cut;
    const seg = c.segments[c.selected];
    if (!seg) return;
    seg.reviewed = true;
    let next = -1;
    for (let k = 1; k <= c.segments.length; k++) {
      const j = (c.selected + k) % c.segments.length;
      if (!c.segments[j].reviewed) { next = j; break; }
    }
    save();
    if (next < 0) { renderSegments(); return toast(`All ${c.segments.length} clips are checked. Go to step 4 to export or send them.`, 6000); }
    selectSegment(next, true);
    playSegment(next, true);
  }
  // Auto re-fit after fixing an end: off unless switched on (settings.autoRefit; the old settings.refit is ignored)
  $('refit-on').checked = S.settings.autoRefit === true;
  $('refit-on').addEventListener('change', (e) => {
    S.settings.autoRefit = e.target.checked;
    save();
    toast(e.target.checked ? 'Auto re-fit is on: cutting real speech off a clip\'s end re-fits the clips after it.' : 'Auto re-fit is off: the clips after a clip only move when you press “Re-fit the clips after this one”.', 5000);
  });
  $('refit-now').addEventListener('click', () => {
    const c = S.cut, seg = c.segments[c.selected];
    if (!seg) return;
    checkpoint();
    const n = refitAfter(seg, null, true);
    if (!n) {
      history.undo.pop(); renderHistory();
      const next = c.segments[c.selected + 1];
      return toast(!next ? 'This is the last clip: there are no clips after it to re-fit.'
        : next.reviewed || next.edited ? 'The next clip is ticked ✓ or was fixed by hand, so it stays where it is. Untick it first to re-fit it.'
        : 'Couldn\'t re-fit: there isn\'t enough speech after this clip for the sentences that follow.', 6000);
    }
    syncAuto(); renderSegments(); drawWave(); save();
  });
  $('seg-ok').addEventListener('click', markCheckedAndNext);

  function renderQuality() {
    const segs = S.cut.segments;
    const counts = { ok: 0, warning: 0, problem: 0 };
    segs.forEach((s) => counts[s._q ? s._q.level : 'ok']++);
    $('quality-bar').hidden = !segs.length;
    $('quality-summary').innerHTML =
      `<span class="q ok">${counts.ok} good</span>` +
      (counts.warning ? `<span class="q warning">${counts.warning} to check</span>` : '') +
      (counts.problem ? `<span class="q problem">${counts.problem} problem${counts.problem === 1 ? '' : 's'}</span>` : '') +
      `<span class="q-checked">${segs.filter((s) => s.reviewed).length} of ${segs.length} checked</span>`;
    $('seg-list').classList.toggle('only-attention', $('quality-filter').checked);
    // the selected clip: what was found, and what to do about it
    const seg = segs[S.cut.selected];
    const box = $('seg-quality');
    box.hidden = !seg || !seg._q;
    if (!seg || !seg._q) return;
    const m = seg._m;
    const measures = m ? `<div class="measures">Voice ${Math.round(m.speechDb)} dB · background ${Math.round(m.noiseDb)} dB · voice is ${Math.round(m.snrDb)} dB above the background · loudest ${m.peakDb > -0.5 ? '0' : Math.round(m.peakDb)} dB</div>` : '';
    box.className = 'quality-box' + (seg._q.level === 'ok' ? ' ok' : '');
    box.innerHTML = seg._q.level === 'ok'
      ? `<span title="${m ? `Voice ${Math.round(m.speechDb)} dB, background ${Math.round(m.noiseDb)} dB, loudest ${Math.round(m.peakDb)} dB` : ''}">✓ Quality looks good${m ? ` · voice ${Math.round(m.snrDb)} dB above the background` : ''}</span>`
      : `<ul>${seg._q.issues.map((i) => `<li class="${i.level}"><b>${esc(i.label)}</b>${esc(i.advice)}</li>`).join('')}</ul>${measures}`;
  }
  $('quality-filter').addEventListener('change', () => {
    renderQuality();
    if ($('quality-filter').checked && !S.cut.segments.some((s, i) => needsAttention(i))) toast('All clips look good — nothing needs attention.');
  });

  function renderSegments() {
    const c = S.cut;
    const list = $('seg-list');
    const n = c.segments.length;
    const ns = S.sentences.length;
    const showSentences = ns && S.naming.mode === 'sentences';
    $('seg-count').textContent = n ? `${n} clip${n === 1 ? '' : 's'}${showSentences ? ' / ' + ns + ' sentences' : ''}` : '';
    renderNaming(); // keep the "… ANI_6063" preview and hints in step with the clips
    $('seg-empty').hidden = n > 0;
    const typical = typicalLength(c.segments);
    c.segments.forEach((s) => (s._q = qualityOf(s, typical)));
    addTextFit(); // "longer / shorter than its text" (when there is text)
    list.innerHTML = c.segments
      .map((s, i) => {
        return `<li class="${i === c.selected ? 'sel' : ''} q-${s._q.level}${s.reviewed ? ' reviewed' : ''}" data-i="${i}">
          <button class="play-sm" data-play-seg="${i}" aria-label="Play clip ${i + 1}">${icon('play')}</button>
          <span class="seg-main">
            <span class="seg-name${s.name ? '' : ' unnamed'}">${esc(s.name || 'Untitled clip')}</span>
            ${(() => { const t = sentenceText(i); return t && t !== s.name ? `<span class="seg-text">${esc(t)}</span>` : ''; })()}
            <span class="seg-tags">${s.problem ? `<span class="tag problem" title="${esc(s.problem.reason + (s.problem.note ? ': ' + s.problem.note : ''))}">${icon('flag')} problem</span>` : ''}${s.forced ? '<span class="tag check" title="The slicer is not sure about this clip (it may hold two sentences, or only part of one). Listen to it; adjusting its start or end removes this mark.">check</span>' : ''}${qualityTag(s._q)}${s.lang ? `<span class="tag">${esc(s.lang)}</span>` : ''}${s.source ? `<span class="src" title="${esc(s.source)}">${esc(s.source.split('/').pop())}</span>` : ''}</span>
          </span>
          <span class="dur">${(s.end - s.start).toFixed(1)}s</span>
          <button class="rev-btn" data-review="${i}" aria-pressed="${!!s.reviewed}" title="${s.reviewed ? 'Checked — click to undo' : 'Mark as checked'}" aria-label="Clip ${i + 1} checked">${icon('check')}</button>
        </li>`;
      })
      .join('');
    if (showSentences && n > ns) list.insertAdjacentHTML('beforeend', `<li class="note">${n - ns} more clip${n - ns === 1 ? '' : 's'} than sentences — these will be named “clip_N”.</li>`);

    const seg = c.segments[c.selected];
    $('seg-panel').hidden = !seg;
    $('review-row').hidden = !seg;
    renderProblemBox(seg);
    $('refit-row').hidden = !(seg && !c.batch && S.sentences.length === c.segments.length && c.segments.length > 1);
    const off = !c.batch && S.sentences.length > 1 && c.segments.length > 0 && S.sentences.length !== c.segments.length;
    $('text-mismatch').hidden = !off;
    if (off) {
      const more = c.segments.length > S.sentences.length;
      $('text-mismatch').innerHTML = `<b>${c.segments.length} clips, ${S.sentences.length} sentences</b> — they no longer match, so clips are not re-fitted after an edit and names may be off. `
        + (more ? 'Delete or join the extra clip (or Undo the last split / added clip).' : 'A sentence has no clip: split a clip, or mark a sentence <i>Not in the recording</i>.');
    }
    if (seg) {
      $('seg-title').textContent = 'Clip ' + (c.selected + 1);
      if (document.activeElement !== $('seg-name')) $('seg-name').value = seg.name;
      if (document.activeElement !== $('seg-lang')) $('seg-lang').value = seg.lang;
      if (document.activeElement !== $('seg-start')) $('seg-start').value = seg.start.toFixed(2);
      if (document.activeElement !== $('seg-end')) $('seg-end').value = seg.end.toFixed(2);
      $('seg-edges').hidden = !!seg.buffer; // a whole file has no start/end to adjust
      const text = sentenceText(c.selected);
      $('seg-sentence').hidden = !text;
      const canSkip = !c.batch && S.sentences.length === c.segments.length && c.segments.length > 1;
      $('seg-sentence').innerHTML = text ? `<span class="label">Sentence ${c.selected + 1}${S.sentences[c.selected] && S.sentences[c.selected].id ? ' · ' + esc(S.sentences[c.selected].id) : ''}</span>${esc(text)}`
        + (canSkip ? `<button class="link-btn danger skip-sentence" type="button" data-skip-sentence title="This sentence was skipped by the speaker: remove it from the list and re-fit the clips after it">Not in the recording</button>` : '') : '';
      $('seg-source').hidden = !seg.source;
      $('seg-source').textContent = seg.source ? 'Original file: ' + seg.source : '';
    }
    renderQuality();
    updateSteps();
    updatePlayButtons();
  }

  /** While an edge is being dragged: update just the numbers that change, not the whole list (fast with many clips). */
  function updateClipLive(seg) {
    const i = S.cut.segments.indexOf(seg);
    if (i === S.cut.selected) {
      $('seg-start').value = seg.start.toFixed(2);
      $('seg-end').value = seg.end.toFixed(2);
    }
    const li = $('seg-list').children[i];
    const dur = li && li.querySelector('.dur');
    if (dur) dur.textContent = (seg.end - seg.start).toFixed(1) + 's';
  }

  $('seg-list').addEventListener('click', (e) => {
    const rev = e.target.closest('[data-review]');
    if (rev) {
      const seg = S.cut.segments[+rev.dataset.review];
      if (seg) { seg.reviewed = !seg.reviewed; renderSegments(); save(); }
      return;
    }
    const playBtn = e.target.closest('[data-play-seg]');
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    const i = +li.dataset.i;
    const wasPlayingThis = segPlaying() && S.cut.selected === i;
    selectSegment(i, true);
    if (playBtn) wasPlayingThis ? player.stop() : playSegment(i, true);
  });

  const segPlaying = () => player.playing && (player.owner === 'seg' || player.owner === 'segprev');

  /** Play clip i. Pressing again while it plays stops it, unless `restart` is set. */
  async function playSegment(i, restart) {
    const c = S.cut;
    const seg = c.segments[i];
    if (!seg) return;
    if (!restart && segPlaying() && S.cut.selected === i) return player.stop();
    if (S.settings.preview) {
      busy('Preparing preview…');
      await sleep(10);
      const a = clipAudio(seg);
      const out = await SAT.audio.process(a.samples, a.sr, Object.assign({}, S.settings, { rate: 0 }), a.ownFile ? null : await cutProfile());
      done();
      // (with "Trim silence" on, the cleaned copy is shorter at the start, so the playhead could not be placed exactly)
      const mapTo = !a.ownFile && !S.settings.trim ? seg.start : null;
      player.play(SAT.audio.toBuffer(out.samples, out.sr), 0, null, 'segprev', null, { loop: loopOn(), mapTo });
      if (mapTo != null) startTick();
    } else if (seg.buffer) {
      player.play(seg.buffer, 0, null, 'segprev', null, { loop: loopOn() }); // 'segprev': don't move the long recording's playhead
    } else {
      player.play(c.buffer, seg.start, seg.end, 'seg', null, { loop: loopOn() });
      startTick();
    }
  }

  $('seg-play').addEventListener('click', () => playSegment(S.cut.selected));
  $('seg-delete').addEventListener('click', () => deleteSegment(S.cut.selected));
  $('seg-download').addEventListener('click', async () => {
    const c = S.cut;
    const seg = c.segments[c.selected];
    if (!seg) return;
    busy('Making WAV…');
    await sleep(10);
    const a = clipAudio(seg);
    const wav = await SAT.audio.render(a.samples, a.sr, S.settings, a.ownFile ? null : await cutProfile());
    done();
    const base = buildName(S.settings.template, { name: seg.name, n: String(c.selected + 1).padStart(3, '0'), lang: seg.lang }) || 'clip_' + (c.selected + 1);
    download(new Blob([wav], { type: 'audio/wav' }), base + '.wav');
  });
  // typing a name or language: one undo step per visit to the box, not one per key
  let typingCheckpointed = false;
  ['seg-name', 'seg-lang'].forEach((id) => $(id).addEventListener('focus', () => (typingCheckpointed = false)));
  const typingCheckpoint = () => { if (!typingCheckpointed) { checkpoint(); typingCheckpointed = true; } };
  $('seg-name').addEventListener('input', (e) => {
    const seg = S.cut.segments[S.cut.selected];
    if (!seg) return;
    typingCheckpoint();
    seg.name = e.target.value;
    seg.customName = true;
    const li = $('seg-list').children[S.cut.selected];
    if (li) {
      const el = li.querySelector('.seg-name');
      el.textContent = seg.name || 'Untitled clip';
      el.classList.toggle('unnamed', !seg.name);
    }
    save();
  });
  $('seg-lang').addEventListener('input', (e) => {
    const seg = S.cut.segments[S.cut.selected];
    if (!seg) return;
    typingCheckpoint();
    seg.lang = e.target.value.trim();
    seg.customLang = true;
    renderSegments(); // the panel's inputs keep focus; only the list is redrawn
    save();
  });
  function setEdge(edge, value) {
    const c = S.cut;
    const seg = c.segments[c.selected];
    if (!seg || !isFinite(value)) return;
    checkpoint();
    const oldEnd = seg.end;
    if (edge === 'start') seg.start = clamp(value, 0, seg.end - 0.05);
    else seg.end = clamp(value, seg.start + 0.05, c.duration);
    seg.forced = false; // the user has checked/adjusted it
    seg.edited = true;
    sortSegments();
    if (edge === 'end') refitAfter(seg, oldEnd);
    syncAuto();
    renderSegments();
    drawWave();
    save();
  }

  /**
   * After the end of a clip is fixed by hand, cut the clips after it to their sentences again (text-guided, on the
   * audio after the new end). Clips that are checked ✓ or were adjusted by hand stay put: re-fitting stops at the
   * next one of those. Only when there is one clip per sentence (the clips were cut to the text). Part of the same
   * undo step as the edit itself.
   */
  /**
   * Clips cut to the text, one per sentence: deleting a clip means "this audio is not in the text" (a repeated
   * sentence, a cough, chatter). The audio is dropped but no sentence is lost: the sentences from this clip on are
   * fitted again to the audio after it, up to the next checked ✓ or hand-adjusted clip (one clip more there makes up
   * for the deleted one). Returns false when it doesn't apply (then the clip is simply deleted).
   */
  /**
   * Text-guided cutting of sentences a … b-1 into the recording between `from` and `to` (seconds). Clip times are
   * relative to `from`. [] when there is not enough speech there for them (no clips are made out of silence).
   */
  function fitSentences(from, to, a, b) {
    const c = S.cut, n = b - a;
    if (n <= 0 || to - from < n * 0.2) return [];
    if (c._thr == null) c._thr = SAT.audio.suggestThreshold(c.samples, c.sr);
    const part = c.samples.subarray(Math.floor(from * c.sr), Math.min(c.samples.length, Math.ceil(to * c.sr)));
    const db = SAT.audio.frameDb(part, c.sr, 0.01);
    let speech = 0;
    for (let k = 0; k < db.length; k++) if (db[k] > c._thr) speech += 0.01;
    if (speech < n * 0.2) return [];
    const weights = S.sentences.slice(a, b).map((x) => SAT.audio.textWeight(x.text));
    const r = SAT.audio.alignToText(part, c.sr, weights, { pad: +$('split-pad').value || 0.15, thresholdDb: c._thr });
    return r.clips.length === n ? r.clips : [];
  }

  /**
   * The speaker skipped sentence k: remove it from the text (step 1) and fit the sentences after it again into the
   * audio from the previous clip's end up to the next checked ✓ / hand-fixed clip — one clip fewer there. One undo
   * step brings back both the sentence and the clips.
   */
  function removeSentence(k) {
    const c = S.cut, segs = c.segments, N = segs.length;
    if (c.batch || S.sentences.length !== N || k < 0 || k >= N) return;
    const gone = S.sentences[k];
    checkpoint();
    const lines = $('sentences').value.split(/\r?\n/);
    for (let idx = 0, seen = -1; idx < lines.length; idx++) {
      if (lines[idx].trim() !== '' && ++seen === k) { lines.splice(idx, 1); break; }
    }
    $('sentences').value = lines.join('\n');
    parseSentences();
    let J = k + 1;
    while (J < N && !segs[J].reviewed && !segs[J].edited) J++;
    const count = J - k - 1; // sentences k … J-2 (after the removal) go into this stretch
    const from = k > 0 ? segs[k - 1].end : 0, to = J < N ? segs[J].start : c.duration;
    const clips = count ? fitSentences(from, to, k, J - 1) : [];
    let refitted = 0;
    if (count && clips.length === count) {
      const fresh = clips.map((x, m) => {
        const s = segs[k + m];
        s.start = clamp(from + x.start, from, to);
        s.end = clamp(from + x.end, s.start + 0.05, to);
        s.forced = !!x.weak; s.reviewed = false; s.edited = false;
        return s;
      });
      segs.splice(k, J - k, ...fresh);
      refitted = count;
    } else {
      segs.splice(k, 1); // nothing to re-fit: drop this clip, the ones after it move up one sentence
    }
    c.selected = Math.min(k, segs.length - 1);
    syncAuto(); renderSegments(); drawWave(); save();
    scrollListTo(c.selected);
    addRerecord(gone);
    const what = gone.id ? `${gone.id} (“${gone.text.slice(0, 40)}${gone.text.length > 40 ? '…' : ''}”)` : `“${gone.text.slice(0, 50)}”`;
    toast(`Removed ${what} from the text and added it to “To record again”.` + (refitted ? ` ${refitted === 1 ? 'The next clip was' : `The next ${refitted} clips were`} re-fitted.` : '') + ' (Undo brings it back.)', 7000);
  }
  // ---- "To record again": every sentence marked "Not in the recording", from all recordings, kept in this browser
  function recordingName() {
    const c = S.cut;
    return c.batch ? c.batchName || '' : (c.file && c.file.name) || '';
  }
  function addRerecord(sent) {
    const item = { id: sent.id || '', text: sent.text || '', recording: recordingName(), date: new Date().toISOString().slice(0, 10) };
    if (!S.rerecord.some((x) => x.id === item.id && x.text === item.text)) S.rerecord.push(item);
    renderRerecord();
    save();
  }
  function renderRerecord() {
    const n = S.rerecord.length;
    $('rerecord').hidden = !n;
    $('rerecord-count').textContent = n;
    $('rerecord-list').innerHTML = S.rerecord.map((x, i) => `<li>
        <span class="rr-main">${x.id ? `<span class="rr-id">${esc(x.id)}</span> ` : ''}<span class="rr-text">${esc(x.text)}</span>
        ${x.recording ? `<span class="rr-from" title="From ${esc(x.recording)} · ${esc(x.date)}">${esc(x.recording)} · ${esc(x.date)}</span>` : ''}</span>
        <button class="icon-btn" type="button" data-rr-remove="${i}" title="Remove from the list (e.g. when it has been recorded)" aria-label="Remove ${esc(x.id || x.text)} from the list">${icon('x')}</button>
      </li>`).join('');
  }
  /** The list as a message to send to the team, grouped by recording. */
  function rerecordMessage() {
    const groups = new Map();
    for (const x of S.rerecord) {
      const k = x.recording || '';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    let out = `Please record ${S.rerecord.length === 1 ? 'this sentence' : `these ${S.rerecord.length} sentences`} again (they were skipped):\n`;
    for (const [rec, items] of groups) {
      out += `\n${rec ? `From ${rec}:` : ''}${rec ? '\n' : ''}`;
      items.forEach((x, i) => (out += `${i + 1}. ${x.id ? x.id + ' — ' : ''}${x.text}\n`));
    }
    return out.trim() + '\n';
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      return ok;
    }
  }
  $('rerecord-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rr-remove]');
    if (!b) return;
    S.rerecord.splice(+b.dataset.rrRemove, 1);
    renderRerecord(); save();
  });
  $('rr-copy').addEventListener('click', async () => {
    toast((await copyText(rerecordMessage())) ? 'Copied — paste it into WhatsApp, an email or a message to your team.' : 'Could not copy. Use “Download CSV” instead.', 5000);
  });
  $('rr-csv').addEventListener('click', () => {
    const rows = [['Sentence_ID', 'Sentence', 'Recording', 'Date'], ...S.rerecord.map((x) => [x.id, x.text, x.recording, x.date])];
    download(new Blob(['\ufeff' + SAT.csv.stringify(rows)], { type: 'text/csv' }), 'to-record-again.csv');
  });
  $('rr-clear').addEventListener('click', () => {
    if (!S.rerecord.length || !confirm('Clear the “To record again” list? (The sentences are not put back in the text.)')) return;
    S.rerecord = []; renderRerecord(); save();
  });
  S.rerecord = Array.isArray(saved.rerecord) ? saved.rerecord : [];
  renderRerecord();

  // ---- "Mark as done" in the file bar
  function renderDone() {
    document.querySelectorAll('[data-mark-done]').forEach((b) => {
      b.classList.toggle('is-done', !!S.cut.done);
      b.setAttribute('aria-pressed', String(!!S.cut.done));
      b.innerHTML = icon('check') + `<span class="btn-label">${S.cut.done ? 'Done' : 'Mark as done'}</span>`;
      b.setAttribute('aria-label', S.cut.done ? 'Done (click to undo)' : 'Mark as done');
      b.title = S.cut.done ? 'This recording is marked done — click to undo' : 'Mark this recording as done (shown with a ✓ in My work)';
    });
  }
  document.querySelectorAll('[data-mark-done]').forEach((b) => b.addEventListener('click', async () => {
    const c = S.cut;
    if (!c.projectId) return toast('This recording is not saved on this device, so it cannot be marked done.');
    await setProjectDone(c.projectId, !c.done);
    toast(c.done ? 'Marked done ✓ — you can see it in My work.' : 'No longer marked done.');
  }));

  // ---- notes about the recording (one per recording, saved with its project)
  /** opened = a recording was just opened: the box shows only if it has notes. */
  function renderNotes(opened) {
    const notes = S.cut.notes || '';
    if (opened) $('rec-notes').hidden = !notes.trim();
    if ($('rec-notes-text').value !== notes) $('rec-notes-text').value = notes;
    const head = S.cut.batch ? $('cut-batch') : $('cut-head');
    if ($('rec-notes').parentElement !== head) head.appendChild($('rec-notes'));
    if (notes.trim()) $('rec-notes').hidden = false; // notes are shown when there are some
    document.querySelectorAll('[data-notes]').forEach((b) => {
      b.classList.toggle('has-notes', !!notes.trim());
      b.setAttribute('aria-expanded', String(!$('rec-notes').hidden));
      b.innerHTML = icon('note') + `<span class="btn-label">${notes.trim() ? 'Notes ✓' : 'Notes'}</span>`;
    });
  }
  document.querySelectorAll('[data-notes]').forEach((b) => b.addEventListener('click', () => {
    renderNotes();
    $('rec-notes').hidden = !$('rec-notes').hidden;
    renderNotes();
    if (!$('rec-notes').hidden) $('rec-notes-text').focus();
  }));
  $('rec-notes-text').addEventListener('input', (e) => {
    S.cut.notes = e.target.value;
    document.querySelectorAll('[data-notes]').forEach((b) => { b.classList.toggle('has-notes', !!S.cut.notes.trim()); b.innerHTML = icon('note') + `<span class="btn-label">${S.cut.notes.trim() ? 'Notes ✓' : 'Notes'}</span>`; });
    save();
  });

  // ---- "Clips to fix": clips reported with a problem (noise, a wrong word, …), from all recordings
  function renderProblemBox(seg) {
    const box = $('seg-problem');
    box.hidden = !seg;
    if (!seg) return;
    const p = seg.problem;
    box.classList.toggle('reported', !!p);
    $('seg-problem-label').textContent = p ? `Problem: ${p.reason}${p.note ? ' — ' + p.note : ''}` : 'Report a problem';
    if (box.dataset.for !== String(S.cut.selected) + '|' + (p ? 1 : 0)) {
      box.dataset.for = String(S.cut.selected) + '|' + (p ? 1 : 0);
      $('seg-problem-reason').value = p ? p.reason : 'Background noise';
      $('seg-problem-note').value = p ? p.note : '';
      if (!p) box.open = false;
    }
    $('seg-problem-save').textContent = p ? 'Update' : 'Add to “Clips to fix”';
    $('seg-problem-clear').hidden = !p;
  }
  const problemKey = (x) => (x.project || x.recording) + '|' + x.name + '|' + x.start.toFixed(2);
  function setProblem(seg, problem) {
    const c = S.cut, i = c.segments.indexOf(seg);
    checkpoint();
    const old = seg.problem && S.problems.findIndex((x) => x.key === seg.problem.key);
    if (old != null && old >= 0) S.problems.splice(old, 1);
    if (problem) {
      const item = {
        name: seg.name || `Clip ${i + 1}`, text: sentenceText(i) || '', recording: recordingName(), project: c.projectId || '',
        start: seg.start, end: seg.end, reason: problem.reason, note: problem.note, date: new Date().toISOString().slice(0, 10),
      };
      item.key = problemKey(item);
      seg.problem = { reason: problem.reason, note: problem.note, key: item.key };
      S.problems.push(item);
    } else seg.problem = null;
    renderSegments(); renderProblems(); save();
  }
  $('seg-problem-save').addEventListener('click', () => {
    const seg = S.cut.segments[S.cut.selected];
    if (!seg) return;
    setProblem(seg, { reason: $('seg-problem-reason').value, note: $('seg-problem-note').value.trim() });
    $('seg-problem').open = false;
    toast('Added to “Clips to fix” (under the clips).');
  });
  $('seg-problem-clear').addEventListener('click', () => {
    const seg = S.cut.segments[S.cut.selected];
    if (seg) setProblem(seg, null);
  });
  function renderProblems() {
    const n = S.problems.length;
    $('problems').hidden = !n;
    $('problems-count').textContent = n;
    $('problems-list').innerHTML = S.problems.map((x, i) => `<li>
        <span class="rr-main"><span class="rr-id">${esc(x.name)}</span> <span class="rr-reason">${esc(x.reason)}</span>${x.note ? ` — ${esc(x.note)}` : ''}
        ${x.text && x.text !== x.name ? `<span class="rr-from">“${esc(x.text)}”</span>` : ''}
        <span class="rr-from">${esc(x.recording)} · ${fmt(x.start)}–${fmt(x.end)} · ${esc(x.date)}</span></span>
        <button class="icon-btn" type="button" data-pb-remove="${i}" title="Remove from the list (e.g. when it has been fixed)" aria-label="Remove ${esc(x.name)} from the list">${icon('x')}</button>
      </li>`).join('');
  }
  function problemsMessage() {
    const groups = new Map();
    for (const x of S.problems) { if (!groups.has(x.recording)) groups.set(x.recording, []); groups.get(x.recording).push(x); }
    let out = `${S.problems.length === 1 ? 'This clip needs' : `These ${S.problems.length} clips need`} fixing:\n`;
    for (const [rec, items] of groups) {
      out += `\n${rec ? `From ${rec}:\n` : ''}`;
      items.forEach((x, i) => (out += `${i + 1}. ${x.name} (${fmt(x.start)}–${fmt(x.end)}) — ${x.reason}${x.note ? ': ' + x.note : ''}${x.text && x.text !== x.name ? ` — “${x.text}”` : ''}\n`));
    }
    return out.trim() + '\n';
  }
  $('problems-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pb-remove]');
    if (!b) return;
    const [x] = S.problems.splice(+b.dataset.pbRemove, 1);
    const seg = x && S.cut.segments.find((s) => s.problem && s.problem.key === x.key);
    if (seg) { seg.problem = null; renderSegments(); }
    renderProblems(); save();
  });
  $('pb-copy').addEventListener('click', async () => {
    toast((await copyText(problemsMessage())) ? 'Copied — paste it into WhatsApp, an email or a message to your team.' : 'Could not copy. Use “Download CSV” instead.', 5000);
  });
  $('pb-csv').addEventListener('click', () => {
    const rows = [['Clip', 'Problem', 'Note', 'Sentence', 'Recording', 'Start', 'End', 'Date'],
      ...S.problems.map((x) => [x.name, x.reason, x.note, x.text, x.recording, x.start.toFixed(2), x.end.toFixed(2), x.date])];
    download(new Blob(['\ufeff' + SAT.csv.stringify(rows)], { type: 'text/csv' }), 'clips-to-fix.csv');
  });
  $('pb-clear').addEventListener('click', () => {
    if (!S.problems.length || !confirm('Clear the “Clips to fix” list?')) return;
    S.problems = [];
    S.cut.segments.forEach((s) => (s.problem = null));
    renderSegments(); renderProblems(); save();
  });
  S.problems = Array.isArray(saved.problems) ? saved.problems : [];
  renderProblems();

  $('seg-sentence').addEventListener('click', (e) => { if (e.target.closest('[data-skip-sentence]')) removeSentence(S.cut.selected); });

  /** One clip per sentence (the clips were cut to the text), so edits can re-fit the clips after them. */
  const textMatched = () => !S.cut.batch && !!S.cut.samples && S.sentences.length > 1 && S.sentences.length === S.cut.segments.length;
  /** Fit sentences [sa, sb) into the audio from..to, in place of clips [ia, ib). Returns how many, 0 if it can't. */
  function refitSpan(sa, sb, ia, ib, from, to) {
    const c = S.cut;
    if (sb <= sa) return 0;
    const clips = fitSentences(from, to, sa, sb);
    if (clips.length !== sb - sa) return 0;
    const reuse = c.segments.slice(ia, ib);
    const fresh = clips.map((x, k) => {
      const s = reuse[k] || { name: '', lang: '', customName: false, customLang: false };
      s.start = clamp(from + x.start, from, to);
      s.end = clamp(from + x.end, s.start + 0.05, to);
      s.forced = !!x.weak; s.reviewed = false; s.edited = false;
      return s;
    });
    c.segments.splice(ia, ib - ia, ...fresh);
    return fresh.length;
  }

  function deleteExtraAudio(d) {
    const c = S.cut, segs = c.segments, N = segs.length;
    if (c.batch || !c.samples || S.sentences.length !== N || N < 2) return false;
    const del = segs[d];
    let J = d + 1;
    while (J < N && !segs[J].reviewed && !segs[J].edited) J++;
    const count = J - d; // sentences d … J-1 go into the audio after the deleted clip
    const from = del.end, to = J < N ? segs[J].start : c.duration;
    const clips = fitSentences(from, to, d, J);
    if (clips.length !== count) {
      // no room for them after it (e.g. the last clip): delete it; the last sentence is left without a clip
      segs.splice(d, 1);
      c.selected = Math.min(d, segs.length - 1);
      syncAuto(); renderSegments(); drawWave(); save();
      toast(`Clip deleted. There is no more speech after it, so the last sentence (${S.sentences[N - 1].id || S.sentences[N - 1].text}) now has no clip.`, 7000);
      return true;
    }
    const reuse = segs.slice(d + 1, J);
    const fresh = clips.map((x, k) => {
      const s = reuse[k] || { name: '', lang: '', customName: false, customLang: false };
      s.start = clamp(from + x.start, from, to);
      s.end = clamp(from + x.end, s.start + 0.05, to);
      s.forced = !!x.weak;
      return s;
    });
    segs.splice(d, count, ...fresh);
    c.selected = d;
    syncAuto(); renderSegments(); drawWave(); save();
    scrollListTo(d);
    toast(`Deleted the extra audio. ${count === 1 ? 'The next clip was' : `The next ${count} clips were`} re-fitted, so every sentence still has its clip. (Undo brings it back.)`, 7000);
    return true;
  }

  /** Seconds of speech (frames above the speech level) in the recording between a and b. */
  function speechSeconds(a, b) {
    const c = S.cut;
    if (!(b > a)) return 0;
    if (c._thr == null) c._thr = SAT.audio.suggestThreshold(c.samples, c.sr);
    const db = SAT.audio.frameDb(c.samples.subarray(Math.floor(a * c.sr), Math.min(c.samples.length, Math.ceil(b * c.sr))), c.sr, 0.01);
    let n = 0;
    for (let k = 0; k < db.length; k++) if (db[k] > c._thr) n++;
    return n * 0.01;
  }
  const REFIT_SPEECH = 0.7; // cutting off less talking than this is a trim (a breath, a tail): the next clips stay
  const REFIT_GAP = 0.12;   // a re-fitted next clip never starts closer than this to the edited end

  /**
   * The end of `seg` was moved by hand (it was at oldEnd). Re-fit the clips after it only when that changes which
   * audio belongs to which sentence: real speech was cut off the end, or the end now runs into the next clip.
   * Small trims leave the next clips exactly where they are.
   */
  function refitAfter(seg, oldEnd, manual) {
    const c = S.cut;
    if ((!manual && S.settings.autoRefit !== true) || c.batch || !c.samples || S.sentences.length !== c.segments.length) return 0;
    const i = c.segments.indexOf(seg);
    if (i < 0 || i >= c.segments.length - 1) return 0;
    const next = c.segments[i + 1];
    if (!manual && oldEnd != null) {
      const intoNext = seg.end > next.start + 0.02;
      const cutOff = seg.end < oldEnd ? speechSeconds(seg.end, Math.min(oldEnd, next.start)) : 0;
      if (!intoNext && cutOff < REFIT_SPEECH) return 0;
    }
    let j = i + 1;
    while (j < c.segments.length && !c.segments[j].reviewed && !c.segments[j].edited) j++;
    const n = j - (i + 1);
    if (!n) return 0;
    const from = Math.min(seg.end + REFIT_GAP, c.duration), to = j < c.segments.length ? c.segments[j].start : c.duration;
    const clips = fitSentences(from, to, i + 1, j);
    if (clips.length !== n) return 0;
    const before = c.segments.slice(i + 1, j).map((s) => ({ s, start: s.start, end: s.end, forced: s.forced }));
    clips.forEach((x, k) => {
      const s = c.segments[i + 1 + k];
      s.start = clamp(from + x.start, from, to);
      s.end = clamp(from + x.end, s.start + 0.05, to);
      s.forced = !!x.weak;
    });
    toast(`The next ${n === 1 ? 'clip was' : n + ' clips were'} re-fitted to the text after ${seg.name || 'this clip'}.`, 7000, manual ? undefined : {
      label: 'Keep them where they were',
      run: () => {
        checkpoint();
        before.forEach((b) => { b.s.start = b.start; b.s.end = b.end; b.s.forced = b.forced; });
        sortSegments(); syncAuto(); renderSegments(); drawWave(); save();
        toast('The next clips are back where they were. Only your edit was kept.');
      },
    });
    return n;
  }
  $('seg-start').addEventListener('change', (e) => setEdge('start', parseFloat(e.target.value)));
  $('seg-end').addEventListener('change', (e) => setEdge('end', parseFloat(e.target.value)));
  $('seg-start-here').addEventListener('click', () => setEdge('start', S.cut.playhead));
  $('seg-end-here').addEventListener('click', () => setEdge('end', S.cut.playhead));
  document.querySelectorAll('[data-nudge]').forEach((b) =>
    b.addEventListener('click', () => {
      const seg = S.cut.segments[S.cut.selected];
      if (seg) setEdge(b.dataset.nudge, seg[b.dataset.nudge] + parseFloat(b.dataset.d));
    })
  );
  $('btn-clear-segs').addEventListener('click', () => {
    if (!S.cut.segments.length || !confirm(S.cut.batch ? 'Remove all clips from the list? Your files are not deleted.' : 'Delete all clips for this recording? (You can undo this.)')) return;
    checkpoint();
    S.cut.segments = [];
    S.cut.selected = -1;
    renderSegments();
    drawWave();
    save();
  });

  // ------------------------------------------------------------------ cut: editing tools
  // Undo / redo: before every change to the clips, checkpoint() stores a copy of them.
  const history = { undo: [], redo: [] };
  const HISTORY_LIMIT = 200;
  const snapshot = () => ({ segs: S.cut.segments.map((s) => Object.assign({}, s)), sel: S.cut.selected, text: $('sentences').value, rr: S.rerecord.map((x) => Object.assign({}, x)), pb: S.problems.map((x) => Object.assign({}, x)) });
  function checkpoint() {
    history.undo.push(snapshot());
    if (history.undo.length > HISTORY_LIMIT) history.undo.shift();
    history.redo = [];
    renderHistory();
  }
  function resetHistory() { history.undo = []; history.redo = []; renderHistory(); }
  function renderHistory() {
    $('btn-undo').disabled = !history.undo.length;
    $('btn-redo').disabled = !history.redo.length;
  }
  function applySnapshot(snap) {
    if (snap.text != null && snap.text !== $('sentences').value) { $('sentences').value = snap.text; parseSentences(); }
    if (snap.rr) { S.rerecord = snap.rr.map((x) => Object.assign({}, x)); renderRerecord(); }
    if (snap.pb) { S.problems = snap.pb.map((x) => Object.assign({}, x)); renderProblems(); }
    S.cut.segments = snap.segs.map((s) => Object.assign({}, s));
    S.cut.selected = Math.min(snap.sel, S.cut.segments.length - 1);
    syncAuto(); renderSegments(); drawWave(); save();
  }
  function undo() {
    if (!history.undo.length) return;
    history.redo.push(snapshot());
    applySnapshot(history.undo.pop());
    renderHistory();
    toast('Undone');
  }
  function redo() {
    if (!history.redo.length) return;
    history.undo.push(snapshot());
    applySnapshot(history.redo.pop());
    renderHistory();
    toast('Redone');
  }
  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);

  /** Split the clip under the playhead in two, at the playhead. */
  function splitAtPlayhead() {
    const c = S.cut;
    if (!c.samples) return;
    const t = currentTime();
    const i = c.segments.findIndex((s) => t > s.start + 0.05 && t < s.end - 0.05);
    if (i < 0) return toast('Put the playhead inside a clip first (tap the waveform where you want to cut).', 5000);
    if (player.playing) { c.playhead = t; player.stop(); }
    checkpoint();
    const matched = textMatched();
    const a = c.segments[i];
    const b = Object.assign({}, a, { start: t, forced: false, name: '', customName: false, reviewed: false, edited: false, problem: null });
    a.end = t;
    a.forced = false;
    c.segments.splice(i + 1, 0, b);
    c.selected = i + 1;
    // with the text: the first part keeps its sentence; the next sentences are fitted again from the cut on
    let n = 0;
    if (matched) {
      a.edited = true;
      let J = i + 2;
      while (J < c.segments.length && !c.segments[J].reviewed && !c.segments[J].edited) J++;
      n = refitSpan(i + 1, J - 1, i + 1, J, t, J < c.segments.length ? c.segments[J].start : c.duration);
    }
    syncAuto(); renderSegments(); drawWave(); save();
    toast(n ? `Split clip ${i + 1}: the first part keeps its sentence, and the next ${n === 1 ? 'clip was' : n + ' clips were'} re-fitted from the cut.` : `Split clip ${i + 1} in two.`, n ? 6000 : 3000);
  }
  /** Join the selected clip with the one after it. */
  function joinWithNext() {
    const c = S.cut;
    const i = c.selected;
    if (c.batch || i < 0 || i >= c.segments.length - 1) return toast('Select a clip that has another clip after it.');
    checkpoint();
    const matched = textMatched();
    const a = c.segments[i], b = c.segments[i + 1];
    a.end = Math.max(a.end, b.end);
    a.forced = false;
    c.segments.splice(i + 1, 1);
    // with the text: the joined clip is one sentence; the sentences after it are fitted again (one clip more)
    let n = 0;
    if (matched) {
      a.edited = true;
      let J = i + 1;
      while (J < c.segments.length && !c.segments[J].reviewed && !c.segments[J].edited) J++;
      n = refitSpan(i + 1, J + 1, i + 1, J, a.end, J < c.segments.length ? c.segments[J].start : c.duration);
    }
    syncAuto(); renderSegments(); drawWave(); save();
    toast(n ? `Joined clips ${i + 1} and ${i + 2} into one sentence; the next ${n === 1 ? 'clip was' : n + ' clips were'} re-fitted.` : `Joined clips ${i + 1} and ${i + 2}.`, n ? 6000 : 3000);
  }
  function stepClip(dir) {
    const c = S.cut;
    if (!c.segments.length) return;
    let i = clamp((c.selected < 0 ? (dir > 0 ? -1 : c.segments.length) : c.selected) + dir, 0, c.segments.length - 1);
    if ($('quality-filter').checked) {
      // with "only clips that need attention", jump straight to the next one of those
      let k = i;
      while (k >= 0 && k < c.segments.length && !needsAttention(k)) k += dir;
      if (k < 0 || k >= c.segments.length) return toast(dir > 0 ? 'No more clips that need attention after this one.' : 'No clips that need attention before this one.');
      i = k;
    }
    selectSegment(i, true);
    playSegment(i, true);
  }
  $('btn-split-here').addEventListener('click', splitAtPlayhead);
  $('btn-merge').addEventListener('click', joinWithNext);
  $('btn-prev').addEventListener('click', () => stepClip(-1));
  $('btn-next').addEventListener('click', () => stepClip(1));

  /** Show `dur` seconds of the recording starting at `start` (kept inside the recording). */
  function setView(start, dur) {
    const c = S.cut;
    c.viewDur = clamp(dur, Math.min(MIN_VIEW, c.duration), c.duration);
    c.viewStart = clamp(start, 0, Math.max(0, c.duration - c.viewDur));
    $('zoom').value = Math.round(clamp(zoomFrac(), 0, 1) * 1000);
    drawWave();
  }
  function zoomBy(factor) {
    const c = S.cut;
    if (!c.samples) return;
    const anchor = player.playing || (c.playhead >= c.viewStart && c.playhead <= c.viewStart + c.viewDur) ? c.playhead : c.viewStart + c.viewDur / 2;
    const rel = (anchor - c.viewStart) / c.viewDur;
    const dur = c.viewDur * factor;
    setView(anchor - rel * clamp(dur, MIN_VIEW, c.duration), dur);
  }
  function zoomToClip() {
    const c = S.cut;
    const seg = c.segments[c.selected];
    if (!seg || seg.buffer) return toast('Select a clip first.');
    const len = seg.end - seg.start;
    const margin = Math.max(0.3, len * 0.15);
    setView(seg.start - margin, len + 2 * margin);
  }
  $('btn-zoom-in').addEventListener('click', () => zoomBy(0.5));
  $('btn-zoom-out').addEventListener('click', () => zoomBy(2));
  $('btn-zoom-clip').addEventListener('click', zoomToClip);
  $('btn-zoom-fit').addEventListener('click', () => { if (S.cut.samples) setView(0, S.cut.duration); });

  // playback speed and loop
  $('speed').addEventListener('change', () => {
    const was = player.playing ? { owner: player.owner, pos: player.position() } : null;
    player.rate = parseFloat($('speed').value) || 1;
    // restart what was playing at the new speed, from where it was
    if (was && was.owner === 'main') { player.play(S.cut.buffer, was.pos, null, 'main'); startTick(); }
    else if (was && was.owner === 'seg') {
      const seg = S.cut.segments[S.cut.selected];
      if (seg) { player.play(S.cut.buffer, was.pos, seg.end, 'seg', null, loopOn() ? { loop: true, loopStart: seg.start } : null); startTick(); }
    } else if (was) player.stop();
  });
  const loopOn = () => $('btn-loop').getAttribute('aria-pressed') === 'true';
  function toggleLoop() {
    const on = !loopOn();
    $('btn-loop').setAttribute('aria-pressed', String(on));
    toast(on ? 'Loop on — clips repeat until you press stop.' : 'Loop off');
    if (segPlaying() && S.cut.selected >= 0) playSegment(S.cut.selected, true);
  }
  $('btn-loop').addEventListener('click', toggleLoop);

  /** Hear just around a clip's start or end, to check the cut. */
  function hearEdge(which) {
    const c = S.cut;
    const seg = c.segments[c.selected];
    if (!seg || !c.buffer) return;
    const from = which === 'start' ? Math.max(0, seg.start - 0.5) : Math.max(seg.start, seg.end - 1.5);
    const to = which === 'start' ? Math.min(seg.end, seg.start + 1.5) : Math.min(c.duration, seg.end + 0.5);
    player.play(c.buffer, from, to, 'seg');
    startTick();
  }
  $('seg-hear-start').addEventListener('click', () => hearEdge('start'));
  $('seg-hear-end').addEventListener('click', () => hearEdge('end'));

  // ------------------------------------------------------------------ cut: transport & marking
  function togglePlay() {
    const c = S.cut;
    if (!c.buffer) return;
    if (player.playing && player.owner === 'main') {
      c.playhead = player.position();
      player.stop();
      drawWave();
      return;
    }
    if (c.playhead >= c.duration - 0.05) c.playhead = 0;
    player.play(c.buffer, c.playhead, null, 'main');
    startTick();
  }
  $('btn-play').addEventListener('click', togglePlay);

  let ticking = false;
  function startTick() {
    if (ticking) return;
    ticking = true;
    const loop = () => {
      const c = S.cut;
      const mapped = player.owner === 'segprev' && player.mapTo != null;
      if (!player.playing || (player.owner !== 'main' && player.owner !== 'seg' && !mapped)) { ticking = false; drawWave(); return; }
      c.playhead = Math.min(c.duration, (mapped ? player.mapTo : 0) + player.position());
      if (c.playhead > c.viewStart + c.viewDur * 0.95 || c.playhead < c.viewStart) {
        c.viewStart = clamp(c.playhead - c.viewDur * 0.05, 0, Math.max(0, c.duration - c.viewDur));
      }
      if (player.owner === 'main') followPlayback(c.playhead);
      drawWave();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  function currentTime() {
    if (player.playing && player.owner === 'segprev' && player.mapTo != null) return player.mapTo + player.position();
    return player.playing && (player.owner === 'main' || player.owner === 'seg') ? player.position() : S.cut.playhead;
  }

  /**
   * While the whole recording plays, the clip under the playhead becomes the selected clip, so the list (and the
   * clip editor with its sentence) follows along. Not while someone is typing in a box.
   */
  function followPlayback(t) {
    const c = S.cut;
    const i = c.segments.findIndex((s) => t >= s.start && t < s.end);
    if (i < 0 || i === c.selected) return;
    const typing = document.activeElement && /^(input|textarea|select)$/i.test(document.activeElement.tagName) && $('tab-cut').contains(document.activeElement);
    if (typing) return;
    c.selected = i;
    renderSegments();
    scrollListTo(i);
  }

  /** Bring clip i into view inside the clip list only — the page itself does not move. */
  function scrollListTo(i) {
    const list = $('seg-list');
    const li = list.children[i];
    if (!li || list.scrollHeight <= list.clientHeight) return;
    const lr = list.getBoundingClientRect(), r = li.getBoundingClientRect();
    const margin = Math.min(60, lr.height / 4);
    if (r.top < lr.top + 4) list.scrollTop -= lr.top - r.top + margin;
    else if (r.bottom > lr.bottom - 4) list.scrollTop += r.bottom - lr.bottom + margin;
  }
  function markStart() {
    if (!S.cut.buffer) return;
    S.cut.markIn = currentTime();
    $('mark-info').textContent = 'Start at ' + fmt(S.cut.markIn) + ' — now tap End';
    drawWave();
  }
  function markEnd() {
    const c = S.cut;
    if (!c.buffer) return;
    const t = currentTime();
    if (c.markIn == null) {
      // no start: begin right after the previous clip
      const before = c.segments.filter((s) => s.end <= t);
      c.markIn = before.length ? before[before.length - 1].end : 0;
    }
    const seg = addSegment(c.markIn, t);
    c.markIn = null;
    $('mark-info').textContent = seg ? `Added clip ${c.segments.indexOf(seg) + 1}: “${seg.name || 'no name'}”` : 'Clip too short — try again.';
    drawWave();
  }
  $('btn-mark-start').addEventListener('click', markStart);
  $('btn-mark-end').addEventListener('click', markEnd);

  // ------------------------------------------------------------------ cut: auto split
  $('btn-split-auto').addEventListener('click', () => {
    if (!S.cut.samples) return;
    $('split-thr').value = SAT.audio.suggestThreshold(S.cut.samples, S.cut.sr);
    save();
    toast('Silence level set to ' + $('split-thr').value + ' dB');
  });
  $('btn-split').addEventListener('click', async () => {
    const c = S.cut;
    if (!c.samples) return;
    if (c.segments.length && !confirm('This replaces your current clips. Continue?')) return;
    busy('Finding pauses…');
    await sleep(20);
    const segs = SAT.audio.autoSplit(c.samples, c.sr, {
      thresholdDb: +$('split-thr').value,
      minSilence: +$('split-gap').value,
      minSpeech: +$('split-min').value,
      pad: +$('split-pad').value,
    });
    checkpoint();
    c.segments = segs.map((s) => ({ start: s.start, end: s.end, name: '', lang: '', customName: false, customLang: false }));
    c.selected = c.segments.length ? 0 : -1;
    syncAuto();
    renderSegments();
    drawWave();
    save();
    done();
    const ns = S.sentences.length;
    let msg = `Found ${segs.length} clips.`;
    if (ns && ns !== segs.length) msg += ` You have ${ns} sentences — adjust the settings or fix clips by hand.`;
    toast(msg, 6000);
  });

  // ------------------------------------------------------------------ cut: auto-slice
  /** How many clips the slicer should aim for: the "Expected clips" box, else the sentence list's length, else none. */
  function sliceTarget() {
    const typed = parseInt($('slice-target').value, 10);
    if (typed > 0) return typed;
    return S.sentences.length; // the text's sentences (0 = no text: let the slicer decide)
  }
  /** Cut to match the text? Only when there is text and the expected number is the number of sentences. */
  const cutToText = () => S.sentences.length > 0 && sliceTarget() === S.sentences.length && !S.cut.batch;
  function renderSliceHint() {
    const n = S.sentences.length;
    const typed = parseInt($('slice-target').value, 10) > 0;
    $('slice-target').placeholder = n ? String(n) : 'Any';
    $('btn-autoslice').innerHTML = icon('split') + (cutToText() ? ' Cut to match text' : ' Auto-slice');
    $('slice-target-hint').innerHTML = cutToText()
      ? `Cuts the recording into your <b>${n}</b> sentences, using how long each sentence is to choose the right pauses. Each clip is shown next to its sentence.`
      : typed
        ? 'The slicer will aim for exactly this many clips. Clear the box to let it decide' + (n ? ` (or to cut to match your ${n} sentences).` : '.')
        : 'Tip: add the text in step 1 to cut to match it — or type how many sentences are in this recording.';
  }
  $('slice-target').addEventListener('input', renderSliceHint);

  /** Slice the open recording into clips. `quiet` = started automatically (no "replace clips?" question). */
  async function runAutoSlice(quiet) {
    const c = S.cut;
    if (!c.samples) return;
    if (c.segments.length && !quiet && !confirm('Auto-slice replaces your current clips. Continue?')) return;
    const target = sliceTarget();
    const toText = cutToText();
    busy(toText ? `Matching the recording to your ${target} sentences…` : target ? `Slicing into ${target} clips…` : 'Finding the sentences…');
    await sleep(30);
    try {
      const r = toText ? alignResult() : SAT.audio.autoSlice(c.samples, c.sr, {
        target,
        maxLen: parseFloat($('slice-max').value) || 0,
        minSpeech: +$('split-min').value || 0.5,
        pad: +$('split-pad').value || 0,
        thresholdDb: target ? undefined : SAT.audio.suggestThreshold(c.samples, c.sr),
        minSilence: +$('split-gap').value || 0.6,
      });
      // show what the slicer chose, so "Split with these exact settings" can repeat or tweak it
      $('split-thr').value = r.thresholdDb;
      if (r.minSilence) $('split-gap').value = r.minSilence;
      if (c.segments.length) checkpoint(); // so "Undo" brings back the clips that were replaced
      c.segments = r.clips.map((s) => ({ start: s.start, end: s.end, forced: !!s.forced, name: '', lang: '', customName: false, customLang: false }));
      c.selected = c.segments.length ? 0 : -1;
      syncAuto();
      renderSegments();
      drawWave();
      save();
      done();
      const n = c.segments.length;
      let msg = !n ? 'No speech found. Open “Fine-tune” and lower the silence level.'
        : toText ? `Cut into ${n} clip${n === 1 ? '' : 's'} to match your sentences — each one is shown next to its text.`
        : `Sliced into ${n} clip${n === 1 ? '' : 's'}.`;
      if (target && n !== target) msg += ` Could not reach ${target}; please fix the rest by hand.`;
      if (r.forced) msg += r.forced === 1 ? ' 1 clip looks uncertain and is marked “check” — listen to it first.' : ` ${r.forced} clips look uncertain and are marked “check” — listen to those first.`;
      else if (n) msg += ' Listen to a few to check.';
      toast(msg, 7000);
    } catch (err) {
      console.error(err);
      done();
      toast('Auto-slice failed: ' + err.message, 6000);
    }
  }
  $('btn-autoslice').addEventListener('click', () => runAutoSlice(false));

  /** Text-guided cutting (SAT.audio.alignToText), in the same shape as autoSlice's result. */
  function alignResult() {
    const c = S.cut;
    const weights = S.sentences.map((x) => SAT.audio.textWeight(x.text));
    const r = SAT.audio.alignToText(c.samples, c.sr, weights, { pad: +$('split-pad').value || 0.15 });
    const clips = r.clips.map((x) => Object.assign({}, x, { forced: !!x.weak }));
    return { clips, thresholdDb: r.thresholdDb, forced: clips.filter((x) => x.forced).length };
  }

  // ------------------------------------------------------------------ cut: noise sample
  async function cutProfile() {
    const c = S.cut;
    if (!S.settings.denoise) return null;
    if (c.profile) return c.profile;
    let noise = c.noise
      ? c.samples.slice(Math.floor(c.noise.start * c.sr), Math.ceil(c.noise.end * c.sr))
      : SAT.denoise.findQuietest(c.samples, c.sr, 0.5).slice();
    if (S.settings.highpass) SAT.audio.highpass(noise, c.sr, 80);
    c.profile = SAT.denoise.buildProfile(noise, c.sr);
    return c.profile;
  }
  $('btn-noise-sel').addEventListener('click', () => {
    const seg = S.cut.segments[S.cut.selected];
    if (!seg) return toast('Select a clip first.');
    S.cut.noise = { start: seg.start, end: seg.end };
    S.cut.profile = null;
    $('noise-info').textContent = `Custom: ${fmt(seg.start)} – ${fmt(seg.end)} is used as the noise sample. You can delete that clip now.`;
    if (!S.settings.denoise) { $('set-denoise').checked = true; $('set-denoise').dispatchEvent(new Event('input')); }
    toast('Noise sample saved.');
  });
  $('btn-noise-auto').addEventListener('click', () => {
    S.cut.noise = null;
    S.cut.profile = null;
    $('noise-info').textContent = NOISE_AUTO_TEXT;
  });

  // ------------------------------------------------------------------ cut: export
  $('btn-export-cut').addEventListener('click', async () => {
    const c = S.cut;
    if (!c.segments.length) return toast('No clips yet.');
    const missing = c.segments.filter((s) => !s.name).length;
    if (missing && !confirm(`${missing} clip(s) have no name and will be called "clip_N". Continue?`)) return;
    const problems = c.segments.filter((s) => s._q && s._q.level === 'problem').length;
    if (problems && !confirm(`${problems} clip${problems === 1 ? ' has' : 's have'} quality problems (for example distorted, silent or very noisy).\n\nExport anyway? Press Cancel to review them first — switch on “Only clips that need attention” in the Clips panel.`)) return;
    const files = [];
    const meta = [['file', 'text', 'language', 'duration_sec', 'start_sec', 'end_sec', 'source', 'quality', 'quality_issues', 'voice_db', 'voice_above_background_db']];
    const used = new Set();
    try {
      busy('Preparing…', 0);
      await sleep(20);
      const profile = c.batch ? null : await cutProfile(); // folder clips each learn their own noise
      for (let i = 0; i < c.segments.length; i++) {
        const s = c.segments[i];
        busy(`Exporting clip ${i + 1} of ${c.segments.length}…`, i / c.segments.length);
        await sleep(0);
        const a = clipAudio(s);
        const wav = await SAT.audio.render(a.samples, a.sr, S.settings, a.ownFile ? null : profile);
        const base = buildName(S.settings.template, { name: s.name, n: String(i + 1).padStart(3, '0'), lang: s.lang }) || 'clip_' + String(i + 1).padStart(3, '0');
        const folder = S.settings.folders ? safeName(s.lang) || 'unsorted' : '';
        const path = uniquePath(used, folder, base);
        files.push({ path, data: wav });
        const dur = (wav.length - 44) / (S.settings.bits / 8) / S.settings.rate;
        // In ID / file-name mode the "text" column holds the sentence (if pasted); otherwise the name is the sentence.
        const text = S.sentences[i] ? S.sentences[i].text : S.naming.mode === 'sentences' ? s.name : '';
        const q = s._q || { level: '', issues: [] }, m = s._m;
        meta.push([path, text, s.lang, dur.toFixed(3), s.start.toFixed(3), s.end.toFixed(3), s.source || c.file.name,
          q.level, q.issues.map((x) => x.label).join('; '), m ? m.speechDb.toFixed(1) : '', m ? m.snrDb.toFixed(1) : '']);
      }
      files.push({ path: 'metadata.csv', data: new TextEncoder().encode('﻿' + SAT.csv.stringify(meta)) });
      if ((c.notes || '').trim()) files.push({ path: 'notes.txt', data: new TextEncoder().encode(c.notes.trim() + '\n') });
      busy('Building ZIP…', 1);
      await sleep(10);
      const zip = SAT.zip.makeZip(files);
      const base = c.batch ? c.batchName : c.file.name.replace(/\.[^.]+$/, '');
      download(zip, safeName(base) + '_clips.zip');
      if (S.naming.mode === 'sequence' && parseSeq(S.naming.start)) {
        // remember where the next recording should continue from
        S.naming.next = seqId(c.segments.length);
        renderNaming();
        save();
        toast(`Exported ${c.segments.length} clips (${seqId(0)} to ${seqId(c.segments.length - 1)}).`, 5000);
      } else toast(`Exported ${c.segments.length} clips.`);
      c.finished = true;
      updateSteps();
    } catch (err) {
      console.error(err);
      toast('Export failed: ' + err.message, 6000);
    }
    done();
  });

  // ------------------------------------------------------------------ send to Airtable
  // Match each clip's name (e.g. ANI_6051) to the ID column in Airtable and upload the WAV into that row.
  // Step 1 "Check matches" reads the table and shows what will happen; step 2 "Upload" does it.
  let atPlan = null;      // result of the last check: [{ i, seg, id, status, record, hasAudio }]
  let atBusy = false;

  function atConfig() {
    const { baseId, tableId, viewId } = SAT.airtable.parseLink($('at-link').value);
    return {
      token: $('at-token').value.trim(), baseId, table: tableId,
      view: $('at-use-view').checked ? viewId : '', // '' = whole table
      idField: $('at-id-field').value.trim(), audioField: $('at-audio-field').value.trim(),
    };
  }
  function atSaveConfig() {
    const remember = $('at-remember').checked;
    saved.airtable = {
      link: $('at-link').value.trim(), useView: $('at-use-view').checked, idField: $('at-id-field').value.trim(), audioField: $('at-audio-field').value.trim(),
      remember, token: remember ? $('at-token').value.trim() : undefined, // the token is stored only if the user asks
    };
    save();
  }
  /** Under the link box: show what was understood from the link (base / table / view). */
  function atRenderLinkInfo() {
    const raw = $('at-link').value.trim();
    const { baseId, tableId, viewId } = SAT.airtable.parseLink(raw);
    const info = $('at-link-info');
    info.hidden = !raw;
    $('at-use-view-row').hidden = !viewId;
    if (!raw) return;
    info.classList.toggle('error', !baseId || !tableId);
    if (!baseId || !tableId) info.textContent = 'This link is missing the base or table. Copy the full address while the view is open.';
    else if (!viewId) info.textContent = 'No view in this link — every row in the table will be used.';
    else if (!$('at-use-view').checked) info.textContent = 'Every row in the table will be used (view ignored).';
    else info.innerHTML = `Only rows in view <code>${esc(viewId)}</code> will be used.`;
  }

  function atShowResult(html, isError) {
    const r = $('at-result');
    r.hidden = false;
    r.className = 'at-result' + (isError ? ' error' : '');
    r.innerHTML = html;
    r.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function atExisting() {
    return document.querySelector('input[name="at-existing"]:checked').value;
  }
  function atToUpload() {
    if (!atPlan) return [];
    const mode = atExisting();
    return atPlan.filter((m) => m.status === 'match' && !(m.hasAudio && mode === 'skip'));
  }
  function atUpdateButton() {
    const n = atToUpload().length;
    $('at-upload').disabled = atBusy || !n;
    $('at-upload').textContent = n ? `Upload ${n} clip${n === 1 ? '' : 's'}` : 'Upload';
  }
  function atReset() {
    atPlan = null;
    $('at-result').hidden = true;
    $('at-existing-box').hidden = true;
    $('at-log').hidden = true;
    $('at-progress').hidden = true;
    atUpdateButton();
  }

  $('btn-airtable').addEventListener('click', () => {
    if (!S.cut.segments.length) return toast('No clips yet.');
    atReset();
    // "original files" only makes sense for a folder; default on when every file is already a WAV
    const batch = S.cut.batch;
    $('at-original-box').hidden = !batch;
    $('at-original').checked = batch && S.cut.segments.every((s) => s.file && /\.wav$/i.test(s.file.name));
    atRenderLinkInfo();
    const d = $('airtable');
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  });
  ['at-link', 'at-token', 'at-id-field', 'at-audio-field'].forEach((id) =>
    $(id).addEventListener('input', () => { atReset(); atSaveConfig(); atRenderLinkInfo(); })
  );
  $('at-use-view').addEventListener('change', () => { atReset(); atSaveConfig(); atRenderLinkInfo(); });
  $('at-remember').addEventListener('change', atSaveConfig);
  document.querySelectorAll('input[name="at-existing"]').forEach((r) => r.addEventListener('change', atUpdateButton));
  // don't let the window close in the middle of an upload
  $('airtable').addEventListener('cancel', (e) => { if (atBusy) e.preventDefault(); });
  $('at-form').addEventListener('submit', (e) => { if (atBusy) e.preventDefault(); });

  $('at-check').addEventListener('click', async () => {
    const cfg = atConfig();
    atReset();
    if (!cfg.baseId) return atShowResult('That doesn’t look like an Airtable link. Open your table in Airtable and copy the whole address from the browser bar (it contains <code>app…</code> and <code>tbl…</code>).', true);
    if (!cfg.table) return atShowResult('The link is missing the table part (<code>tbl…</code>). Open the table itself in Airtable and copy the address again.', true);
    if (!cfg.token) return atShowResult('Paste your personal access token. Open “How to get a token” for the steps.', true);
    if (!cfg.idField || !cfg.audioField) return atShowResult('Fill in both column names.', true);

    atBusy = true;
    $('at-check').disabled = true;
    $('at-progress').hidden = false;
    $('at-progress-bar').removeAttribute('value');
    $('at-progress-text').textContent = 'Reading rows from Airtable…';
    try {
      const records = await SAT.airtable.listRecords({
        token: cfg.token, baseId: cfg.baseId, table: cfg.table, view: cfg.view, fields: [cfg.idField, cfg.audioField],
        onPage: (n) => ($('at-progress-text').textContent = `Reading rows from Airtable… ${n}`),
      });
      const byId = new Map();
      for (const r of records) {
        const v = r.fields[cfg.idField];
        const id = String(Array.isArray(v) ? v[0] : v == null ? '' : v).trim();
        if (!id) continue;
        if (!byId.has(id)) byId.set(id, []);
        byId.get(id).push(r);
      }
      const seen = new Set();
      atPlan = S.cut.segments.map((seg, i) => {
        const id = (seg.name || '').trim();
        const m = { i, seg, id, status: 'match', record: null, hasAudio: false };
        if (!id) m.status = 'noname';
        else if (seen.has(id)) m.status = 'dupclip';
        else if (!byId.has(id)) m.status = 'nomatch';
        else if (byId.get(id).length > 1) m.status = 'duprow';
        else {
          m.record = byId.get(id)[0];
          const a = m.record.fields[cfg.audioField];
          m.hasAudio = Array.isArray(a) && a.length > 0;
        }
        if (id) seen.add(id);
        return m;
      });

      const by = (st) => atPlan.filter((m) => m.status === st);
      const matches = by('match');
      const withAudio = matches.filter((m) => m.hasAudio);
      const list = (arr) => `<div class="ids">${arr.slice(0, 12).map((m) => esc(m.id || 'clip ' + (m.i + 1))).join(', ')}${arr.length > 12 ? ` … and ${arr.length - 12} more` : ''}</div>`;
      let html = `<b>${matches.length} of ${atPlan.length} clips match a row</b> in Airtable (${records.length} rows read ${cfg.view ? 'from this view' : 'from the whole table'}).<ul>`;
      const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
      if (withAudio.length) html += `<li>${n(withAudio.length, 'of those rows already has', 'of those rows already have')} audio — choose below what to do.</li>`;
      if (by('nomatch').length) html += `<li>${n(by('nomatch').length, 'clip has', 'clips have')} no row with that ID${cfg.view ? ' in this view' : ''} and will be skipped:${list(by('nomatch'))}</li>`;
      if (by('duprow').length) html += `<li>${by('duprow').length} ID(s) appear in more than one row and will be skipped:${list(by('duprow'))}</li>`;
      if (by('dupclip').length) html += `<li>${by('dupclip').length} clip(s) share a name with another clip and will be skipped:${list(by('dupclip'))}</li>`;
      if (by('noname').length) html += `<li>${by('noname').length} clip(s) have no name and will be skipped.</li>`;
      html += '</ul>';
      if (!matches.length) {
        html = `<b>None of the clip names match the “${esc(cfg.idField)}” column${cfg.view ? ' in this view' : ''}.</b><ul>${cfg.view ? '<li>Check you copied the link of the right view (the clips may belong to another view).</li>' : ''}<li>Check the ID column name is spelled exactly as in Airtable.</li><li>Check the clips are named with the IDs (choose “ID sequence” under Clip names).</li></ul>`;
      }
      atShowResult(html, !matches.length);
      $('at-existing-box').hidden = !withAudio.length;
    } catch (err) {
      console.error(err);
      atShowResult(esc(err.message), true);
    }
    atBusy = false;
    $('at-check').disabled = false;
    $('at-progress').hidden = true;
    atUpdateButton();
  });

  $('at-upload').addEventListener('click', async () => {
    const cfg = atConfig();
    const mode = atExisting();
    const original = S.cut.batch && $('at-original').checked;
    const todo = atToUpload();
    if (!todo.length) return;
    const replacing = todo.filter((m) => m.hasAudio && mode === 'replace').length;
    if (replacing && !confirm(`This removes the existing audio from ${replacing} row(s) in Airtable and uploads the new clips. Continue?`)) return;

    atBusy = true;
    $('at-check').disabled = true;
    $('at-upload').disabled = true;
    const log = $('at-log');
    log.hidden = false;
    $('at-progress').scrollIntoView({ block: 'nearest' });
    log.innerHTML = '';
    $('at-progress').hidden = false;
    const addLog = (text, bad) => log.insertAdjacentHTML('afterbegin', `<li class="${bad ? 'bad' : ''}">${esc(text)}</li>`);
    let ok = 0, failed = 0;
    try {
      const profile = S.cut.batch ? null : await cutProfile();
      for (let k = 0; k < todo.length; k++) {
        const m = todo[k];
        $('at-progress-text').textContent = `Uploading ${k + 1} of ${todo.length}: ${m.id}`;
        $('at-progress-bar').value = k / todo.length;
        try {
          let bytes, filename, contentType;
          if (original && m.seg.file) {
            // send the file exactly as it is in the folder
            bytes = new Uint8Array(await m.seg.file.arrayBuffer());
            const ext = (m.seg.file.name.match(/\.[^.]+$/) || ['.wav'])[0].toLowerCase();
            filename = (safeName(m.seg.name) || m.id) + ext;
            contentType = m.seg.file.type || AUDIO_TYPES[ext] || 'application/octet-stream';
          } else {
            const a = clipAudio(m.seg);
            bytes = await SAT.audio.render(a.samples, a.sr, S.settings, a.ownFile ? null : profile);
            filename = (buildName(S.settings.template, { name: m.seg.name, n: String(m.i + 1).padStart(3, '0'), lang: m.seg.lang }) || m.id) + '.wav';
            contentType = 'audio/wav';
          }
          if (m.hasAudio && mode === 'replace') {
            await SAT.airtable.clearField({ token: cfg.token, baseId: cfg.baseId, table: cfg.table, recordId: m.record.id, field: cfg.audioField });
          }
          await SAT.airtable.uploadAttachment({
            token: cfg.token, baseId: cfg.baseId, recordId: m.record.id, field: cfg.audioField,
            filename, contentType, bytes,
          });
          m.hasAudio = true;
          ok++;
          addLog(`${m.id} uploaded`);
        } catch (err) {
          failed++;
          addLog(`${m.id}: ${err.message}`, true);
          // a wrong token, missing permission or wrong table will fail for every clip, so stop early
          if ([401, 403, 404].includes(err.status)) { addLog('Stopped: fix the problem above and try again.', true); break; }
        }
      }
    } catch (err) {
      addLog(err.message, true);
    }
    $('at-progress-bar').value = 1;
    $('at-progress-text').textContent = failed ? `Uploaded ${ok} clip(s). ${failed} failed — see the list below.` : `Done. Uploaded ${ok} clip${ok === 1 ? '' : 's'} to Airtable.`;
    if (ok && S.naming.mode === 'sequence' && parseSeq(S.naming.start)) {
      S.naming.next = seqId(S.cut.segments.length);
      renderNaming();
      save();
    }
    atBusy = false;
    atPlan = null; // run "Check matches" again before another upload, so nothing is uploaded twice by accident
    $('at-check').disabled = false;
    atUpdateButton();
    toast(failed ? `Uploaded ${ok}, ${failed} failed.` : `Uploaded ${ok} clips to Airtable.`, 5000);
    if (ok) { S.cut.finished = true; updateSteps(); }
  });

  // ------------------------------------------------------------------ cut: waveform canvas
  const canvas = $('wave');
  const g = canvas.getContext('2d');
  let cssW = 0, cssH = 170;

  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    cssW = canvas.clientWidth || canvas.parentElement.clientWidth;
    cssH = canvas.clientHeight || 170;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    resizeOverview();
    drawWave();
  }
  window.addEventListener('resize', resizeCanvas);

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const xToT = (x) => S.cut.viewStart + (x / cssW) * S.cut.viewDur;
  const tToX = (t) => ((t - S.cut.viewStart) / S.cut.viewDur) * cssW;

  function drawWave() {
    const c = S.cut;
    if (!c.samples || !cssW) return;
    const W = cssW, H = cssH, ruler = 18, mid = ruler + (H - ruler) / 2, amp = (H - ruler) / 2 - 4;
    g.fillStyle = css('--wave-bg');
    g.fillRect(0, 0, W, H);

    // clips
    c.segments.forEach((s, i) => {
      const x1 = tToX(s.start), x2 = tToX(s.end);
      if (x2 < 0 || x1 > W) return;
      g.fillStyle = i === c.selected ? css('--seg-sel') : css('--seg');
      g.fillRect(x1, ruler, x2 - x1, H - ruler);
      g.fillStyle = css('--seg-edge');
      g.fillRect(x1, ruler, 1.5, H - ruler);
      g.fillRect(x2 - 1.5, ruler, 1.5, H - ruler);
      if (x2 - x1 > 16) {
        g.fillStyle = css('--text');
        g.font = '11px system-ui, sans-serif';
        g.fillText(String(i + 1), x1 + 4, ruler + 13);
      }
    });
    if (c.noise) {
      const x1 = tToX(c.noise.start), x2 = tToX(c.noise.end);
      g.fillStyle = 'rgba(220,38,38,0.18)';
      g.fillRect(x1, ruler, x2 - x1, H - ruler);
    }

    // waveform
    const spp = (c.viewDur * c.sr) / W; // samples per pixel
    g.fillStyle = css('--wave');
    const startS = c.viewStart * c.sr;
    for (let x = 0; x < W; x++) {
      const a = Math.floor(startS + x * spp), b = Math.floor(startS + (x + 1) * spp);
      if (a >= c.samples.length) break;
      let lo = 1, hi = -1;
      if (spp > c.peaks.block * 2) {
        const pa = Math.floor(a / c.peaks.block), pb = Math.min(c.peaks.min.length, Math.ceil(b / c.peaks.block));
        for (let p = pa; p < pb; p++) { if (c.peaks.min[p] < lo) lo = c.peaks.min[p]; if (c.peaks.max[p] > hi) hi = c.peaks.max[p]; }
      } else {
        const e = Math.min(c.samples.length, Math.max(a + 1, b));
        for (let i = Math.max(0, a); i < e; i++) { const v = c.samples[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      }
      if (hi < lo) continue;
      const y1 = mid - hi * amp, y2 = mid - lo * amp;
      g.fillRect(x, y1, 1, Math.max(1, y2 - y1));
    }

    // pending start mark / drag
    const pend = drag && drag.mode === 'create' ? [drag.t0, drag.t1] : c.markIn != null ? [c.markIn, currentTime()] : null;
    if (pend) {
      const x1 = tToX(Math.min(pend[0], pend[1])), x2 = tToX(Math.max(pend[0], pend[1]));
      g.fillStyle = css('--pending');
      g.fillRect(x1, ruler, Math.max(2, x2 - x1), H - ruler);
    }

    // ruler
    g.fillStyle = css('--ruler-bg');
    g.fillRect(0, 0, W, ruler);
    g.fillStyle = css('--muted');
    g.font = '10px system-ui, sans-serif';
    const steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
    const step = steps.find((s) => (s / c.viewDur) * W > 70) || 1800;
    for (let t = Math.ceil(c.viewStart / step) * step; t < c.viewStart + c.viewDur; t += step) {
      const x = tToX(t);
      g.fillRect(x, ruler - 5, 1, 5);
      g.fillText(step < 1 ? t.toFixed(2) + 's' : fmt(t).replace(/\.\d+$/, ''), x + 3, 11);
    }

    // playhead
    const px = tToX(c.playhead);
    g.fillStyle = css('--playhead');
    g.fillRect(px - 1, 0, 2, H);

    $('time').textContent = fmt(c.playhead) + ' / ' + fmt(c.duration);
    drawOverview();
  }

  // ---- overview strip: the whole recording, the clips, and a frame showing the part on screen
  const ov = $('overview');
  const og = ov.getContext('2d');
  let ovW = 0, ovH = 34, ovCache = null; // cached waveform image (redrawn only when the recording or width changes)
  function resizeOverview() {
    const dpr = window.devicePixelRatio || 1;
    ovW = ov.clientWidth || 0;
    ovH = ov.clientHeight || 34;
    ov.width = Math.round(ovW * dpr);
    ov.height = Math.round(ovH * dpr);
    og.setTransform(dpr, 0, 0, dpr, 0, 0);
    ovCache = null;
  }
  function overviewWave() {
    const c = S.cut;
    if (ovCache && ovCache.samples === c.samples && ovCache.w === ovW) return ovCache.canvas;
    const dpr = window.devicePixelRatio || 1;
    const off = document.createElement('canvas');
    off.width = Math.round(ovW * dpr); off.height = Math.round(ovH * dpr);
    const o = off.getContext('2d');
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    o.fillStyle = css('--wave');
    o.globalAlpha = 0.65;
    const blocks = c.peaks.min.length, per = blocks / ovW, mid = ovH / 2, amp = ovH / 2 - 2;
    for (let x = 0; x < ovW; x++) {
      let lo = 1, hi = -1;
      for (let p = Math.floor(x * per), e = Math.min(blocks, Math.ceil((x + 1) * per)); p < e; p++) {
        if (c.peaks.min[p] < lo) lo = c.peaks.min[p];
        if (c.peaks.max[p] > hi) hi = c.peaks.max[p];
      }
      if (hi >= lo) o.fillRect(x, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp));
    }
    ovCache = { samples: c.samples, w: ovW, canvas: off };
    return off;
  }
  function drawOverview() {
    const c = S.cut;
    if (!c.samples) return;
    if (!ovW) resizeOverview();
    if (!ovW) return;
    const k = ovW / c.duration;
    og.fillStyle = css('--wave-bg');
    og.fillRect(0, 0, ovW, ovH);
    c.segments.forEach((s, i) => {
      og.fillStyle = i === c.selected ? css('--seg-sel') : css('--seg');
      og.fillRect(s.start * k, 0, Math.max(1, (s.end - s.start) * k), ovH);
    });
    og.drawImage(overviewWave(), 0, 0, ovW, ovH);
    // the part shown in the big waveform
    const x = c.viewStart * k, w = Math.max(3, c.viewDur * k);
    og.fillStyle = 'rgba(255,255,255,0.08)';
    og.fillRect(x, 0, w, ovH);
    og.strokeStyle = 'rgba(255,255,255,0.75)';
    og.lineWidth = 1.5;
    og.strokeRect(x + 0.75, 0.75, w - 1.5, ovH - 1.5);
    og.fillStyle = css('--playhead');
    og.fillRect(c.playhead * k - 0.75, 0, 1.5, ovH);
  }
  let ovDrag = null;
  ov.addEventListener('pointerdown', (e) => {
    const c = S.cut;
    if (!c.samples) return;
    capture(ov, e);
    const t = ((e.clientX - ov.getBoundingClientRect().left) / ovW) * c.duration;
    // grab the frame where it was touched; touching outside the frame centres it there
    const inside = t >= c.viewStart && t <= c.viewStart + c.viewDur;
    ovDrag = { offset: inside ? t - c.viewStart : c.viewDur / 2 };
    setView(t - ovDrag.offset, c.viewDur);
  });
  ov.addEventListener('pointermove', (e) => {
    if (!ovDrag) return;
    const c = S.cut;
    const t = ((e.clientX - ov.getBoundingClientRect().left) / ovW) * c.duration;
    setView(t - ovDrag.offset, c.viewDur);
  });
  const endOv = () => (ovDrag = null);
  ov.addEventListener('pointerup', endOv);
  ov.addEventListener('pointercancel', endOv);

  // zoom & scroll
  const MIN_VIEW = 0.5; // closest zoom: half a second across the screen
  function setZoom(frac, anchorT) {
    const c = S.cut;
    const minDur = Math.min(MIN_VIEW, c.duration);
    const dur = c.duration * Math.pow(minDur / c.duration, frac);
    if (anchorT == null) anchorT = player.playing ? c.playhead : c.viewStart + c.viewDur / 2;
    const rel = (anchorT - c.viewStart) / c.viewDur;
    c.viewDur = dur;
    c.viewStart = clamp(anchorT - rel * dur, 0, Math.max(0, c.duration - dur));
    drawWave();
  }
  function zoomFrac() {
    const c = S.cut;
    const minDur = Math.min(MIN_VIEW, c.duration);
    return c.duration > minDur ? Math.log(c.viewDur / c.duration) / Math.log(minDur / c.duration) : 0;
  }
  $('zoom').addEventListener('input', (e) => { if (S.cut.samples) setZoom(e.target.value / 1000); });
  // Mouse wheel / trackpad over the waveform, like most audio editors:
  //   Ctrl (or ⌘) + scroll, and pinching on a trackpad (which browsers report as Ctrl + scroll) → zoom at the pointer
  //   sideways scroll, or Shift + scroll → move along the recording
  //   plain up/down scroll → scrolls the page as usual (so the page never gets "stuck" on the waveform)
  canvas.addEventListener('wheel', (e) => {
    const c = S.cut;
    if (!c.samples) return;
    const rect = canvas.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const f = clamp(zoomFrac() - e.deltaY * 0.004, 0, 1);
      setZoom(f, xToT(e.clientX - rect.left));
      $('zoom').value = Math.round(f * 1000);
    } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      e.preventDefault();
      const d = ((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) / cssW) * c.viewDur;
      c.viewStart = clamp(c.viewStart + d, 0, Math.max(0, c.duration - c.viewDur));
      drawWave();
    }
  }, { passive: false });

  /** Keep receiving a finger's/mouse's moves even outside the element (harmless if the browser refuses). */
  function capture(el, e) { try { el.setPointerCapture(e.pointerId); } catch (err) { /* not supported for this pointer */ } }

  // pointer: tap = move playhead / select clip, drag edge = resize,
  // drag on empty space = new clip (mouse) or scroll (finger), two fingers = pinch to zoom
  let drag = null;
  const touches = new Map(); // pointerId → x, for pinch
  let pinch = null;
  function startPinch() {
    const c = S.cut;
    const [a, b] = [...touches.values()];
    if (drag && drag.mode === 'edge') { drag.seg.start = drag.orig.start; drag.seg.end = drag.orig.end; history.undo.pop(); renderHistory(); renderSegments(); }
    drag = null;
    const midX = (a + b) / 2;
    pinch = { d0: Math.max(10, Math.abs(a - b)), dur0: c.viewDur, t0: xToT(midX) };
  }
  canvas.addEventListener('pointerdown', (e) => {
    const c = S.cut;
    if (!c.samples) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const t = xToT(x);
    capture(canvas, e);
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, x);
      if (touches.size === 2) { startPinch(); return; }
      if (touches.size > 2 || pinch) return;
    }
    const tol = e.pointerType === 'touch' ? 14 : 7;
    let edge = null;
    const order = c.selected >= 0 ? [c.selected, ...c.segments.keys()] : [...c.segments.keys()];
    for (const i of order) {
      const s = c.segments[i];
      if (!s) continue;
      if (Math.abs(tToX(s.start) - x) < tol) { edge = { i, which: 'start' }; break; }
      if (Math.abs(tToX(s.end) - x) < tol) { edge = { i, which: 'end' }; break; }
    }
    if (edge) {
      c.selected = edge.i;
      checkpoint(); // undo puts the edge back
      const seg = c.segments[edge.i];
      drag = { mode: 'edge', seg, which: edge.which, x0: x, orig: { start: seg.start, end: seg.end } };
      renderSegments();
    } else if (e.pointerType === 'touch') {
      drag = { mode: 'pan', x0: x, view0: c.viewStart };
    } else {
      drag = { mode: 'create', t0: t, t1: t, x0: x };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const c = S.cut;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (pinch && touches.has(e.pointerId)) {
      touches.set(e.pointerId, x);
      if (touches.size < 2) return;
      const [a, b] = [...touches.values()];
      const dur = clamp(pinch.dur0 * (pinch.d0 / Math.max(10, Math.abs(a - b))), Math.min(MIN_VIEW, c.duration), c.duration);
      // keep the moment between the two fingers under the fingers
      setView(pinch.t0 - ((a + b) / 2 / cssW) * dur, dur);
      return;
    }
    if (drag && drag.mode === 'pan') {
      c.viewStart = clamp(drag.view0 - ((x - drag.x0) / cssW) * c.viewDur, 0, Math.max(0, c.duration - c.viewDur));
      drawWave();
      return;
    }
    if (!drag) {
      // cursor hint
      let near = false;
      for (const s of c.segments) if (Math.abs(tToX(s.start) - x) < 7 || Math.abs(tToX(s.end) - x) < 7) { near = true; break; }
      canvas.style.cursor = near ? 'ew-resize' : 'crosshair';
      return;
    }
    const t = clamp(xToT(x), 0, c.duration);
    if (drag.mode === 'edge') {
      const s = drag.seg;
      if (drag.which === 'start') s.start = Math.min(t, s.end - 0.05);
      else s.end = Math.max(t, s.start + 0.05);
      updateClipLive(s);
    } else {
      drag.t1 = t;
    }
    drawWave();
  });
  function endDrag(e) {
    const c = S.cut;
    if (e.pointerType === 'touch') {
      touches.delete(e.pointerId);
      if (pinch) { if (!touches.size) pinch = null; return; } // a pinch never ends in a tap
    }
    if (!drag) return;
    const d = drag;
    drag = null;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const moved = Math.abs(x - d.x0) > (e.pointerType === 'touch' ? 8 : 5);
    if (d.mode === 'edge') {
      const changed = !(d.seg.start === d.orig.start && d.seg.end === d.orig.end);
      if (!changed) { history.undo.pop(); renderHistory(); } // nothing changed
      else { d.seg.forced = false; d.seg.edited = true; }
      sortSegments();
      if (changed && d.which === 'end') refitAfter(d.seg, d.orig.end);
      syncAuto(); renderSegments(); save();
    } else if (d.mode === 'pan' && moved) {
      // just scrolled
    } else if (moved) {
      addSegment(d.t0, d.t1);
    } else {
      const t = clamp(xToT(x), 0, c.duration);
      const hit = c.segments.findIndex((s) => t >= s.start && t <= s.end);
      c.playhead = t;
      if (player.playing && player.owner === 'main') player.play(c.buffer, t, null, 'main'), startTick();
      else if (player.playing) player.stop();
      if (hit !== c.selected) selectSegment(hit, false);
    }
    drawWave();
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', (e) => {
    touches.delete(e.pointerId);
    if (!touches.size) pinch = null;
    if (drag && drag.mode === 'edge') { drag.seg.start = drag.orig.start; drag.seg.end = drag.orig.end; renderSegments(); }
    drag = null;
    drawWave();
  });

  // keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (!$('tab-cut').classList.contains('active') || (!S.cut.samples && !S.cut.batch)) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if ($('settings').open || $('airtable').open) return;
    const c = S.cut;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = k.toLowerCase();
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); redo(); }
      return;
    }
    if (e.altKey) return;
    if (!c.batch) {
      if (k === 'x' || k === 'X') return splitAtPlayhead();
      if (k === 'j' || k === 'J') return joinWithNext();
      if (k === 'z' || k === 'Z') return zoomToClip();
      if (k === 'f' || k === 'F') return setView(0, c.duration);
      if (k === '+' || k === '=') return zoomBy(0.5);
      if (k === '-' || k === '_') return zoomBy(2);
    }
    if (k === 'l' || k === 'L') return toggleLoop();
    if (k === 'Enter') { e.preventDefault(); return markCheckedAndNext(); }
    if (k === 'N') return stepClip(-1); // Shift+N
    if (k === ' ') { e.preventDefault(); c.batch ? playSegment(c.selected) : togglePlay(); }
    else if (k === 's' || k === 'S' || k === '[') markStart();
    else if (k === 'e' || k === 'E' || k === ']') markEnd();
    else if (k === 'p' || k === 'P') playSegment(c.selected);
    else if (k === 'n') stepClip(1);
    else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSegment(c.selected); }
    else if ((k === 'ArrowLeft' || k === 'ArrowRight') && c.samples && !c.batch) {
      e.preventDefault();
      const d = (e.shiftKey ? 5 : 1) * (k === 'ArrowLeft' ? -1 : 1);
      c.playhead = clamp(currentTime() + d, 0, c.duration);
      if (player.playing && player.owner === 'main') { player.play(c.buffer, c.playhead, null, 'main'); startTick(); }
      if (c.playhead < c.viewStart || c.playhead > c.viewStart + c.viewDur) c.viewStart = clamp(c.playhead - c.viewDur / 2, 0, Math.max(0, c.duration - c.viewDur));
      drawWave();
    } else if (k === 'Escape') { c.markIn = null; $('mark-info').textContent = ''; drawWave(); }
  });

  // ------------------------------------------------------------------ sort & convert

  async function addSortFiles(fileList) {
    const files = [...fileList].filter((f) => AUDIO_EXT.test(f.name) || (f.type || '').startsWith('audio/'));
    if (!files.length) return toast('No audio files found.');
    let failed = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      busy(`Reading ${i + 1} of ${files.length}: ${f.name}`, i / files.length);
      await sleep(0);
      try {
        const buffer = await SAT.audio.decodeFile(f, S.settings.rate);
        S.sort.items.push({
          id: S.sort.nextId++,
          file: f,
          path: f.webkitRelativePath || f.name,
          name: f.name.replace(/\.[^.]+$/, ''),
          lang: '',
          buffer,
          metrics: SAT.quality.measure(buffer.getChannelData(0), buffer.sampleRate), // for the quality labels
          selected: false,
        });
      } catch (err) {
        console.warn('decode failed', f.name, err);
        failed++;
      }
    }
    done();
    S.sort.items.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    renderSort();
    if (failed) toast(`${failed} file(s) could not be opened.`, 5000);
  }
  $('sort-files').addEventListener('change', (e) => { addSortFiles(e.target.files); e.target.value = ''; });
  $('sort-folder').addEventListener('change', (e) => { addSortFiles(e.target.files); e.target.value = ''; });
  const sortTab = $('tab-sort');
  sortTab.addEventListener('dragover', (e) => { e.preventDefault(); sortTab.classList.add('drop'); });
  sortTab.addEventListener('dragleave', () => sortTab.classList.remove('drop'));
  sortTab.addEventListener('drop', (e) => {
    e.preventDefault();
    sortTab.classList.remove('drop');
    addSortFiles(e.dataTransfer.files);
  });
  $('sort-clear').addEventListener('click', () => {
    if (!S.sort.items.length || !confirm('Remove all files from the list?')) return;
    player.stop();
    S.sort.items = [];
    renderSort();
  });

  function renderSort() {
    const items = S.sort.items;
    const langs = languages();
    renderSortCount();
    $('sort-empty').hidden = items.length > 0;
    const typical = SAT.quality.median(items.map((it) => it.buffer.duration));
    items.forEach((it) => (it.q = SAT.quality.judge(it.metrics, { typical })));
    $('sort-list').innerHTML = items
      .map((it) => `<li data-id="${it.id}" class="${it.lang ? '' : 'untagged'}">
        <div class="file-row">
          <input type="checkbox" data-sel ${it.selected ? 'checked' : ''} aria-label="Select ${esc(it.name)}">
          <button class="play-sm" data-play-item="${it.id}" aria-label="Play">${icon('play')}</button>
          <input type="text" class="item-name" data-name value="${esc(it.name)}" spellcheck="false" aria-label="File name">
          <span class="dur">${it.buffer.duration.toFixed(1)}s</span>
          <button class="icon-btn danger" data-remove aria-label="Remove from list" title="Remove from list">${icon('x')}</button>
        </div>
        <div class="file-sub">
          ${langs.map((l) => `<button class="chip ${it.lang === l ? 'on' : ''}" data-lang="${esc(l)}">${esc(l)}</button>`).join('')}
          ${qualityTag(it.q)}
          <span class="orig" title="${esc(it.path)}">${esc(it.path)}</span>
        </div>
      </li>`)
      .join('');
    refreshLangList();
    updatePlayButtons();
  }

  const itemOf = (el) => {
    const li = el.closest('li[data-id]');
    return li && S.sort.items.find((x) => x.id === +li.dataset.id);
  };
  $('sort-list').addEventListener('click', async (e) => {
    const it = itemOf(e.target);
    if (!it) return;
    if (e.target.closest('[data-play-item]')) {
      if (player.playing && player.owner === 'item' + it.id) return player.stop();
      if (S.settings.preview) {
        busy('Preparing preview…');
        await sleep(10);
        const out = await SAT.audio.process(it.buffer.getChannelData(0), it.buffer.sampleRate, Object.assign({}, S.settings, { rate: 0 }), null);
        done();
        player.play(SAT.audio.toBuffer(out.samples, out.sr), 0, null, 'item' + it.id);
      } else player.play(it.buffer, 0, null, 'item' + it.id);
    } else if (e.target.matches('[data-lang]')) {
      it.lang = it.lang === e.target.dataset.lang ? '' : e.target.dataset.lang;
      const li = e.target.closest('li');
      li.classList.toggle('untagged', !it.lang);
      li.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === it.lang));
      renderSortCount();
    } else if (e.target.closest('[data-remove]')) {
      if (player.owner === 'item' + it.id) player.stop();
      S.sort.items.splice(S.sort.items.indexOf(it), 1);
      renderSort();
    }
  });
  function renderSortCount() {
    const items = S.sort.items;
    if (!items.length) { $('sort-count').textContent = ''; return; }
    const counts = {};
    items.forEach((it) => (counts[it.lang || 'unlabelled'] = (counts[it.lang || 'unlabelled'] || 0) + 1));
    $('sort-count').textContent = `${items.length} file${items.length === 1 ? '' : 's'} · ` +
      Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ');
  }
  $('sort-list').addEventListener('input', (e) => {
    const it = itemOf(e.target);
    if (!it) return;
    if (e.target.matches('[data-name]')) it.name = e.target.value;
    if (e.target.matches('[data-sel]')) it.selected = e.target.checked;
  });
  $('sort-select-all').addEventListener('change', (e) => {
    S.sort.items.forEach((it) => (it.selected = e.target.checked));
    renderSort();
  });
  $('languages').addEventListener('input', () => { renderSort(); save(); });
  $('lang-rules').addEventListener('input', save);

  $('sort-bulk').addEventListener('click', () => {
    const sel = S.sort.items.filter((x) => x.selected);
    if (!sel.length) return toast('Tick the files you want to tag first.');
    sel.forEach((x) => (x.lang = $('sort-bulk-lang').value));
    renderSort();
  });
  $('sort-pattern').addEventListener('click', () => {
    const langs = languages();
    if (!langs.length) return toast('Type your languages first.');
    const targets = S.sort.items.some((x) => x.selected) ? S.sort.items.filter((x) => x.selected) : S.sort.items;
    targets.forEach((x, i) => (x.lang = langs[i % langs.length]));
    renderSort();
    toast(`Tagged ${targets.length} files as ${langs.join(' → ')} → …`);
  });
  $('sort-rules').addEventListener('click', () => {
    const rules = [];
    $('lang-rules').value.split(/\r?\n/).forEach((line) => {
      const m = line.match(/^\s*([^:]+):(.*)$/);
      if (!m) return;
      const lang = m[1].trim();
      const words = m[2].split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
      words.push(lang.toLowerCase());
      rules.push({ lang, words });
    });
    languages().forEach((l) => { if (!rules.some((r) => r.lang === l)) rules.push({ lang: l, words: [l.toLowerCase()] }); });
    let hits = 0;
    S.sort.items.forEach((it) => {
      const name = it.path.toLowerCase();
      const tokens = name.replace(/\.[^.]+$/, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      for (const r of rules) {
        // short keywords must be a whole word (so "en" doesn't match "ten"); long ones can be anywhere
        if (r.words.some((w) => tokens.includes(w) || (w.length >= 4 && name.includes(w)))) {
          it.lang = r.lang; hits++; break;
        }
      }
    });
    renderSort();
    toast(`Detected a language for ${hits} of ${S.sort.items.length} files.`);
  });
  // Sort & convert has its own small naming control; it is the same setting as "Clip names" on the main page
  function renderSortNaming() {
    $('sort-name-mode').value = S.naming.mode === 'sentences' ? 'sentences' : 'sequence';
    if (document.activeElement !== $('sort-seq-start')) $('sort-seq-start').value = S.naming.start;
    $('sort-seq-row').hidden = $('sort-name-mode').value !== 'sequence';
  }
  $('sort-name-mode').addEventListener('change', () => {
    S.naming.mode = $('sort-name-mode').value;
    document.querySelectorAll('input[name="name-mode"]').forEach((r) => (r.checked = r.value === S.naming.mode));
    syncAuto(); renderNaming(); renderSortNaming(); save();
  });
  $('sort-seq-start').addEventListener('input', () => {
    S.naming.start = $('sort-seq-start').value.trim();
    $('seq-start').value = S.naming.start;
    syncAuto(); renderNaming(); save();
  });
  document.querySelector('.tab[data-tab="sort"]').addEventListener('click', renderSortNaming);

  $('sort-names').addEventListener('click', () => {
    const seq = S.naming.mode === 'sequence';
    if (seq && !parseSeq(S.naming.start)) return toast('Set a first ID with a number on the Cut & name page.');
    if (!seq && !S.sentences.length) return toast('Add sentences on the Cut & name page first, or switch to ID sequence there.');
    const targets = S.sort.items.some((x) => x.selected) ? S.sort.items.filter((x) => x.selected) : S.sort.items;
    targets.forEach((x, i) => {
      const s = S.sentences[i];
      const name = nameFor(i, x.path);
      if (name) x.name = name;
      if (s && s.lang) x.lang = s.lang;
    });
    renderSort();
    if (seq) toast(`Renamed ${targets.length} files: ${seqId(0)} to ${seqId(targets.length - 1)}.`, 5000);
    else if (S.sentences.length !== targets.length) toast(`Note: ${targets.length} files but ${S.sentences.length} sentences.`, 5000);
  });

  $('btn-export-sort').addEventListener('click', async () => {
    const items = S.sort.items;
    if (!items.length) return toast('Add some files first.');
    const untagged = items.filter((x) => !x.lang).length;
    if (untagged && S.settings.folders && !confirm(`${untagged} file(s) have no language and will go in "unsorted". Continue?`)) return;
    const files = [];
    const problems = items.filter((x) => x.q && x.q.level === 'problem').length;
    if (problems && !confirm(`${problems} file${problems === 1 ? ' has' : 's have'} quality problems (red labels, e.g. distorted or silent). Export anyway?`)) return;
    const meta = [['file', 'text', 'language', 'duration_sec', 'original_file', 'quality', 'quality_issues', 'voice_db', 'voice_above_background_db']];
    const used = new Set();
    try {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        busy(`Converting ${i + 1} of ${items.length}…`, i / items.length);
        await sleep(0);
        const wav = await SAT.audio.render(it.buffer.getChannelData(0), it.buffer.sampleRate, S.settings, null);
        const base = buildName(S.settings.template, { name: it.name, n: String(i + 1).padStart(3, '0'), lang: it.lang }) || 'clip_' + (i + 1);
        const folder = S.settings.folders ? safeName(it.lang) || 'unsorted' : '';
        const path = uniquePath(used, folder, base);
        files.push({ path, data: wav });
        meta.push([path, it.name, it.lang, ((wav.length - 44) / (S.settings.bits / 8) / S.settings.rate).toFixed(3), it.path,
          it.q ? it.q.level : '', it.q ? it.q.issues.map((x) => x.label).join('; ') : '', it.metrics.speechDb.toFixed(1), it.metrics.snrDb.toFixed(1)]);
      }
      files.push({ path: 'metadata.csv', data: new TextEncoder().encode('﻿' + SAT.csv.stringify(meta)) });
      busy('Building ZIP…', 1);
      await sleep(10);
      download(SAT.zip.makeZip(files), 'sorted_audio.zip');
      toast(`Exported ${items.length} files.`);
    } catch (err) {
      console.error(err);
      toast('Export failed: ' + err.message, 6000);
    }
    done();
  });

  // ------------------------------------------------------------------ guided layout: steps, clip names, menus
  // The open work is arranged as four steps: 1 Names → 2 Cut → 3 Check → 4 Finish. The step bar (#steps) shows
  // what is done and jumps to each step. "Clip names" folds into a one-line summary once it is set up.
  const namesConfigured = () => S.naming.mode !== 'sentences' || S.sentences.length > 0;
  function namesSummaryText() {
    const lang = $('default-lang').value.trim();
    let t;
    if (S.naming.mode === 'sequence') t = parseSeq(S.naming.start) ? `ID sequence from ${S.naming.start}` : 'ID sequence — type the first ID';
    else if (S.naming.mode === 'files') t = 'Clips keep their file names';
    else if (S.sentences.length) {
      const ids = S.sentences.filter((x) => x.id).length, texts = S.sentences.filter((x) => x.text).length;
      t = ids && !texts ? `${ids} IDs from your list (${S.sentences[0].id}…)`
        : ids ? `${S.sentences.length} sentences with IDs (${S.sentences[0].id}…)`
        : `${S.sentences.length} sentence${S.sentences.length === 1 ? '' : 's'} from your list`;
    } else t = 'Not set yet — upload or paste your text, or choose an ID sequence';
    return t + (lang ? ` · language: ${lang}` : '');
  }
  function renderNamesSummary() {
    const folded = $('names-panel').classList.contains('collapsed');
    $('names-summary').textContent = folded ? namesSummaryText() : 'Clips are named in the order they are spoken.';
  }
  function setNamesFolded(folded) {
    $('names-panel').classList.toggle('collapsed', folded);
    $('names-toggle').textContent = folded ? 'Change' : 'Done';
    $('names-toggle').setAttribute('aria-expanded', String(!folded));
    renderNamesSummary();
  }
  $('names-toggle').addEventListener('click', () => {
    setNamesFolded(!$('names-panel').classList.contains('collapsed'));
    updateSteps();
  });

  function updateSteps() {
    const c = S.cut;
    const open = !!(c.samples || c.batch);
    $('steps').hidden = !open;
    if (!open) return;
    const n = c.segments.length;
    const problems = c.segments.filter((s) => s._q && s._q.level === 'problem').length;
    const warnings = c.segments.filter((s) => s._q && s._q.level === 'warning').length;
    const checked = c.segments.filter((s) => s.reviewed).length;
    const steps = {
      names: { done: namesConfigured(), state: namesConfigured() ? '✓' : 'to do' },
      cut: { done: n > 0, state: n ? `${n} clip${n === 1 ? '' : 's'}` : 'to do', label: c.batch ? 'Files' : 'Cut' },
      // done when every clip is checked — or, if nobody is ticking clips, when there are no red problems
      check: {
        done: n > 0 && (checked === n || (!checked && !problems)), warn: problems > 0 && checked < n,
        state: !n ? '' : checked === n ? '✓' : checked ? `${checked}/${n} checked` : problems ? `${problems} problem${problems === 1 ? '' : 's'}` : warnings ? `${warnings} to listen` : '✓',
      },
      finish: { done: !!c.finished, state: c.finished ? '✓' : '' },
    };
    const current = ['names', 'cut', 'check', 'finish'].find((k) => !steps[k].done) || 'finish';
    document.querySelectorAll('#steps [data-step]').forEach((b) => {
      const st = steps[b.dataset.step];
      b.classList.toggle('done', st.done);
      b.classList.toggle('warn', !!st.warn);
      b.classList.toggle('current', b.dataset.step === current);
      if (st.label) b.querySelector('.step-label').textContent = st.label;
      b.querySelector('.step-state').textContent = st.state;
      b.title = { names: 'Step 1: how the clips are named', cut: c.batch ? 'Step 2: the files' : 'Step 2: cut the recording into clips', check: 'Step 3: listen and fix the clips', finish: 'Step 4: export or send to Airtable' }[b.dataset.step];
    });
    $('names-panel').querySelector('.step-num').classList.toggle('done', steps.names.done);
  }
  $('steps').addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const step = b.dataset.step;
    if (step === 'names') setNamesFolded(false);
    const target = { names: $('names-panel'), cut: S.cut.batch ? $('cut-batch') : $('cut-editor'), check: document.querySelector('.clips-panel'), finish: $('finish') }[step];
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // the ⋯ menu of the open recording / folder (Replace recording, Save project file, settings, help)
  const workMenu = $('work-menu');
  document.querySelectorAll('[data-work-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!workMenu.hidden) return (workMenu.hidden = true);
    const batch = S.cut.batch;
    $('work-replace').hidden = batch;
    $('cut-save-file').hidden = batch;
    $('batch-save-file').hidden = !batch;
    workMenu.hidden = false;
    const r = btn.getBoundingClientRect();
    workMenu.style.left = Math.max(8, Math.min(window.innerWidth - workMenu.offsetWidth - 8, r.right - workMenu.offsetWidth)) + window.scrollX + 'px';
    workMenu.style.top = r.bottom + 4 + window.scrollY + 'px';
  }));
  workMenu.addEventListener('click', (e) => { if (e.target.closest('button')) workMenu.hidden = true; });
  $('cut-file-2').addEventListener('change', () => (workMenu.hidden = true));
  document.addEventListener('click', (e) => { if (!workMenu.hidden && !e.target.closest('#work-menu') && !e.target.closest('[data-work-menu]')) workMenu.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') workMenu.hidden = true; });

  // a friendly greeting on the start screen
  const hour = new Date().getHours();
  $('hero-hello').textContent = hour < 5 ? 'Hello!' : hour < 12 ? 'Good morning!' : hour < 17 ? 'Good afternoon!' : 'Good evening!';

  // ---- "Expand": the clip list as a wide review list across the whole page (and back to the side panel)
  function setClipsWide(wide) {
    $('tab-cut').classList.toggle('wide-clips', wide);
    const b = $('clips-expand');
    b.setAttribute('aria-pressed', String(wide));
    b.innerHTML = icon(wide ? 'focus' : 'fit') + (wide ? ' Side panel' : ' Expand');
    b.title = wide ? 'Put the clip list back in the side panel' : 'Show the clip list wide, across the whole page, to go through the clips';
    try { localStorage.setItem(STORE + ':wide', wide ? '1' : ''); } catch (e) { /* private mode */ }
    requestAnimationFrame(resizeCanvas); // the waveform changes width with the layout
  }
  $('clips-expand').addEventListener('click', () => {
    const wide = !$('tab-cut').classList.contains('wide-clips');
    setClipsWide(wide);
    // scroll once the new layout has settled (the waveform resizes with it)
    setTimeout(() => {
      document.querySelector('.clips-panel').scrollIntoView({ block: 'start' });
      const li = $('seg-list').children[S.cut.selected];
      if (li) li.scrollIntoView({ block: 'nearest' });
    }, 80);
  });
  try { setClipsWide(localStorage.getItem(STORE + ':wide') === '1'); } catch (e) { setClipsWide(false); }

  // ------------------------------------------------------------------ layout (laptop workspace)
  // the sidebar sticks just under the top bar, whose height changes with the screen width
  const setAppbarHeight = () => document.documentElement.style.setProperty('--appbar-h', document.querySelector('.appbar').offsetHeight + 'px');
  window.addEventListener('resize', setAppbarHeight);
  setAppbarHeight();
  // the start screen and the editor are laid out differently (see "workspace layout" in style.css)
  // the file bar at the top belongs to the editor: shown and hidden with it
  new MutationObserver(() => ($('cut-head').hidden = $('cut-editor').hidden)).observe($('cut-editor'), { attributes: true, attributeFilter: ['hidden'] });
  const markStartScreen = () => {
    $('tab-cut').classList.toggle('start-screen', !$('cut-empty').hidden);
    updateSteps();
  };
  new MutationObserver(() => { markStartScreen(); if (!$('cut-editor').hidden) requestAnimationFrame(resizeCanvas); })
    .observe($('cut-empty'), { attributes: true, attributeFilter: ['hidden'] });
  markStartScreen();
  // "Keyboard shortcuts" link → the Guide, at the shortcuts
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-show-guide]');
    if (!a) return;
    e.preventDefault();
    document.querySelector('.tab[data-tab="help"]').click();
    const target = document.getElementById(a.dataset.showGuide);
    if (target) target.scrollIntoView({ block: 'start' });
  });

  // ------------------------------------------------------------------ init
  SAT.state = S; // for the automated tests and for debugging in the browser console (SAT.state.cut …)
  bindSettings();
  // Before 1.23 there was one text box for all recordings; that text is only reused for an old project it fits.
  const legacyText = saved.sentencesText || '';
  Object.assign(S.naming, saved.naming || {});
  if (saved.library) {
    lib.folderId = saved.library.folderId || null;
    lib.sort = saved.library.sort === 'name' ? 'name' : 'recent';
    $('lib-sort').value = lib.sort;
  }
  if (saved.airtable) {
    $('at-link').value = saved.airtable.link || '';
    $('at-id-field').value = saved.airtable.idField || 'Sentence_ID';
    $('at-audio-field').value = saved.airtable.audioField || 'Audio_File';
    if (saved.airtable.useView === false) $('at-use-view').checked = false;
    $('at-remember').checked = !!saved.airtable.remember;
    if (saved.airtable.remember && saved.airtable.token) $('at-token').value = saved.airtable.token;
  }
  $('seq-start').value = S.naming.start;
  document.querySelectorAll('input[name="name-mode"]').forEach((r) => (r.checked = r.value === S.naming.mode));
  if (saved.defaultLang != null) $('default-lang').value = saved.defaultLang;
  if (saved.languages != null) $('languages').value = saved.languages;
  if (saved.rules != null) $('lang-rules').value = saved.rules;
  if (saved.split) {
    $('split-thr').value = saved.split.thr; $('split-gap').value = saved.split.gap;
    $('split-min').value = saved.split.min; $('split-pad').value = saved.split.pad;
    $('slice-max').value = saved.split.max || '';
    $('slice-on-open').checked = !!saved.split.onOpen;
  }
  ['split-thr', 'split-gap', 'split-min', 'split-pad', 'slice-max'].forEach((id) => $(id).addEventListener('input', save));
  $('slice-on-open').addEventListener('change', save);
  parseSentences();
  renderSort();
  renderHistory();
  renderRecent();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
