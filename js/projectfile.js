/* Project files: move work between devices (e.g. start on the phone, finish on the laptop).

   A project file (name ending in .slangaudio) is a ZIP archive, written and read by js/zip.js:

     project.json        what is needed to continue the work (see below)
     audio/0/<name>      the original audio file(s), exactly as they were opened
     audio/1/<name>      (a folder of clips has one entry per file)

   project.json:
     {
       "format": "slang-audio-project", "version": 1,
       "kind": "recording" | "folder", "name": "...", "title": "<name in My work, optional>", "created": <ms>, "exported": <ms>, "app": "<app version>",
       "files": [{ "n": 0, "name": "...", "path": "..." }],
       "state": { clips, selected clip, view, noise sample, … }          — see projectState() in app.js
       "workspace": { sentencesText, naming, defaultLang, settings }     — sentence list, ID sequence, output settings
     }

   The audio is stored uncompressed (WAV/MP3 hardly compress anyway), so the file is about the size of the audio.
   Nothing is uploaded anywhere: the person sends the file themselves (WhatsApp, Drive, email, USB…). */
(function () {
  const SAT = (window.SAT = window.SAT || {});
  const FORMAT = 'slang-audio-project';
  const VERSION = 1;
  const EXT = '.slangaudio';

  /** files: [{ name, path, blob }] → a File ready to download or share. */
  async function build({ kind, name, title, created, state, workspace, files, appVersion }) {
    const enc = new TextEncoder();
    const json = {
      format: FORMAT, version: VERSION, kind, name, title: title || '', created: created || Date.now(), exported: Date.now(), app: appVersion || '',
      files: files.map((f, n) => ({ n, name: f.name, path: f.path || f.name })),
      state, workspace,
    };
    const entries = [{ path: 'project.json', data: enc.encode(JSON.stringify(json, null, 1)) }];
    for (let n = 0; n < files.length; n++) {
      entries.push({ path: `audio/${n}/${files[n].name}`, data: new Uint8Array(await files[n].blob.arrayBuffer()) });
    }
    const zip = SAT.zip.makeZip(entries);
    const safe = String(name || 'project').replace(/\.[^.]+$/, '').replace(/[\/\\:*?"<>|\x00-\x1f]/g, '').trim() || 'project';
    return new File([zip], safe + EXT, { type: 'application/octet-stream' });
  }

  /** A picked/dropped file → { kind, name, created, state, workspace, files: [{ name, path, blob }] }. */
  async function read(file) {
    const entries = await SAT.zip.readZip(file);
    const byPath = new Map(entries.map((e) => [e.path, e.blob]));
    if (!byPath.has('project.json')) throw new Error('This file is not a Slang Audio project file.');
    let json;
    try { json = JSON.parse(await byPath.get('project.json').text()); } catch (e) { throw new Error('The project file is damaged (its description cannot be read).'); }
    if (json.format !== FORMAT) throw new Error('This file is not a Slang Audio project file.');
    if (json.version > VERSION) throw new Error('This project file was made by a newer version of Slang Audio. Reload the page to update the app, then try again.');
    const files = (json.files || []).map((f) => {
      const blob = byPath.get(`audio/${f.n}/${f.name}`);
      if (!blob) throw new Error(`The project file is incomplete: “${f.name}” is missing.`);
      return { name: f.name, path: f.path || f.name, blob };
    });
    if (!files.length) throw new Error('The project file contains no audio.');
    return { kind: json.kind === 'folder' ? 'folder' : 'recording', name: json.name || files[0].name, title: json.title || '', created: json.created, exported: json.exported, state: json.state || {}, workspace: json.workspace || {}, files };
  }

  const isProjectFile = (f) => f && /\.slangaudio$/i.test(f.name);

  SAT.projectFile = { build, read, isProjectFile, EXT };
})();
