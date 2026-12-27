/* Backups: everything in "My work" in one file — to move to another web address or device, or to keep safe.

   A backup file (name ending in .slangbackup) is a ZIP archive, written and read by js/zip.js:

     backup.json         folders, recordings (with all their work) and this browser's lists and settings
     audio/<n>/<k>/<name>  the audio of recording n (file k), exactly as it was opened

   backup.json:
     {
       "format": "slang-audio-backup", "version": 1, "exported": <ms>, "app": "<app version>",
       "folders":  [{ id, name, parentId, created }],
       "projects": [{ id, kind, name, title, folderId, created, updated, done, clipCount, duration, clipDuration,
                      notes, state, files: [{ name, path }] }],
       "local":    { settings, naming, defaultLang, languages, rules, rerecord, problems, airtable (no token) }
     }

   Saved work lives in the browser for one web address, so moving to a new address = back up on the old one,
   restore on the new one (app.js: backupAll / restoreBackup). The Airtable token is never put in a backup. */
(function () {
  const SAT = (window.SAT = window.SAT || {});
  const FORMAT = 'slang-audio-backup';
  const VERSION = 1;
  const EXT = '.slangbackup';
  const LIMIT = 3.9e9; // the simple ZIP format used here can't go past 4 GB

  /** projects: [{ meta, files: [{ name, path, blob }] }] → a File. onProgress(done, total) while reading the audio. */
  async function build({ folders, projects, local, appVersion }, onProgress) {
    const total = projects.reduce((s, p) => s + p.files.reduce((t, f) => t + f.blob.size, 0), 0);
    if (total > LIMIT) throw new Error('Your saved work is more than 4 GB, which is too big for one backup file. Back up folder by folder with “Save project file”, or delete finished work first.');
    const json = {
      format: FORMAT, version: VERSION, exported: Date.now(), app: appVersion || '',
      folders,
      projects: projects.map((p, n) => Object.assign({}, p.meta, { files: p.files.map((f) => ({ name: f.name, path: f.path || f.name })) })),
      local,
    };
    const entries = [{ path: 'backup.json', data: new TextEncoder().encode(JSON.stringify(json)) }];
    let doneBytes = 0;
    for (let n = 0; n < projects.length; n++) {
      for (let k = 0; k < projects[n].files.length; k++) {
        const f = projects[n].files[k];
        entries.push({ path: `audio/${n}/${k}/${f.name}`, blob: f.blob, crc: await SAT.zip.crc32Blob(f.blob) });
        doneBytes += f.blob.size;
        if (onProgress) onProgress(doneBytes, total);
      }
    }
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return new File([SAT.zip.makeZip(entries)], `slang-audio-backup-${stamp}${EXT}`, { type: 'application/octet-stream' });
  }

  /** A picked backup file → { folders, projects: [{ meta, files: [{ name, path, blob }] }], local, exported }. */
  async function read(file) {
    let entries;
    try { entries = await SAT.zip.readZip(file); } catch (e) { throw new Error('This backup file could not be read. It may be damaged or not fully downloaded.'); }
    const byPath = new Map(entries.map((e) => [e.path, e.blob]));
    if (!byPath.has('backup.json')) throw new Error('This is not a Slang Audio backup file.');
    let json;
    try { json = JSON.parse(await byPath.get('backup.json').text()); } catch (e) { throw new Error('The backup file is damaged (its description cannot be read).'); }
    if (json.format !== FORMAT) throw new Error('This is not a Slang Audio backup file.');
    if (json.version > VERSION) throw new Error('This backup was made by a newer version of Slang Audio. Reload the page to update the app, then try again.');
    const projects = (json.projects || []).map((p, n) => {
      const files = (p.files || []).map((f, k) => {
        const blob = byPath.get(`audio/${n}/${k}/${f.name}`);
        if (!blob) throw new Error(`The backup is incomplete: the audio of “${p.title || p.name}” is missing.`);
        return { name: f.name, path: f.path || f.name, blob };
      });
      const meta = Object.assign({}, p);
      delete meta.files;
      return { meta, files };
    });
    return { folders: json.folders || [], projects, local: json.local || {}, exported: json.exported };
  }

  const isBackupFile = (f) => f && /\.slangbackup$/i.test(f.name);

  SAT.backup = { build, read, isBackupFile, EXT };
})();
