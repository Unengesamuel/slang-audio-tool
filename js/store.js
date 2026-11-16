/* Saved projects: keep a recording (or a folder of clips) and all the work on it in this browser,
   so people can close the site and continue later.

   Uses IndexedDB (the browser's built-in database), which can hold large files such as recordings.
   Nothing leaves the device.

     projects  { id, kind: 'recording' | 'folder', name, created, updated, bytes, fileCount, state: {…} }
     files     { key: '<projectId>:<n>', projectId, n, name, path, blob }

   `state` holds what is needed to continue: the clips, the selected clip, the view, the noise sample, etc.
   (see projectState() in app.js). */
(function () {
  const SAT = (window.SAT = window.SAT || {});
  const DB_NAME = 'slang-audio';
  const VERSION = 1;
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('This browser cannot save projects.'));
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) {
          const files = db.createObjectStore('files', { keyPath: 'key' });
          files.createIndex('projectId', 'projectId');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => (dbPromise = null));
    return dbPromise;
  }

  /** Run fn(store…) in one transaction; resolves with fn's result when the transaction has finished. */
  async function tx(stores, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(stores, mode);
      let result;
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Saving was cancelled.'));
      const objs = stores.map((s) => t.objectStore(s));
      const out = fn(...objs);
      if (out && typeof out.onsuccess !== 'undefined') out.onsuccess = () => (result = out.result);
      else result = out;
    });
  }

  const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /** Create a project with its audio files. files: [{ blob, name, path }]. Returns the project. */
  async function createProject({ kind, name, files, state }) {
    const now = Date.now();
    const project = {
      id: newId(), kind, name, created: now, updated: now,
      bytes: files.reduce((s, f) => s + (f.blob.size || 0), 0), fileCount: files.length, state: state || {},
    };
    await tx(['projects', 'files'], 'readwrite', (p, f) => {
      files.forEach((file, n) => f.put({ key: project.id + ':' + n, projectId: project.id, n, name: file.name, path: file.path || file.name, blob: file.blob }));
      p.put(project);
    });
    // ask the browser not to clear our storage when space runs low (it may say no; that's fine)
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return project;
  }

  /** Save the work on a project (clips, view, …). The audio files are stored once, when the project is created. */
  async function saveState(id, state, extra) {
    return tx(['projects'], 'readwrite', (p) => {
      const req = p.get(id);
      req.onsuccess = () => {
        if (!req.result) return;
        p.put(Object.assign(req.result, extra || {}, { state, updated: Date.now() }));
      };
    });
  }

  function getProject(id) {
    return tx(['projects'], 'readonly', (p) => p.get(id));
  }

  /** All projects, most recently changed first (without their audio). */
  async function listProjects() {
    const all = await tx(['projects'], 'readonly', (p) => p.getAll());
    return (all || []).sort((a, b) => b.updated - a.updated);
  }

  /** The audio files of a project, in order: [{ name, path, blob }]. */
  async function getFiles(id) {
    const rows = await tx(['files'], 'readonly', (f) => f.index('projectId').getAll(id));
    return (rows || []).sort((a, b) => a.n - b.n);
  }

  async function deleteProject(id) {
    const keys = await tx(['files'], 'readonly', (f) => f.index('projectId').getAllKeys(id));
    await tx(['projects', 'files'], 'readwrite', (p, f) => {
      (keys || []).forEach((k) => f.delete(k));
      p.delete(id);
    });
  }

  /** { used, quota } in bytes, if the browser says. */
  async function usage() {
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const e = await navigator.storage.estimate();
        return { used: e.usage || 0, quota: e.quota || 0 };
      }
    } catch (e) { /* not available */ }
    return null;
  }

  SAT.store = { createProject, saveState, getProject, listProjects, getFiles, deleteProject, usage };
})();
