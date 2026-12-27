# Maintainer guide

This guide is for the **person who looks after the code**: fixing bugs, adding features and publishing updates.
It assumes basic HTML/JavaScript knowledge. Everything you need to take over the project should be here or in the code comments.

- For how to *use* the app, see [GETTING_STARTED.md](GETTING_STARTED.md).
- For the history of changes, see [../CHANGELOG.md](../CHANGELOG.md).

---

## 1. What the app is

A **static web app**: plain HTML, CSS and JavaScript files. It has:

- **No server or backend.** All audio processing runs in the user's browser using the Web Audio API.
- **No build step.** You don't need to compile or bundle anything. Edit a file, refresh the browser, done.
- **No runtime dependencies.** No libraries are downloaded when the app runs (ZIP and CSV handling are written in-house),
  so it works offline and nothing can break when a third-party library changes.
- **Ordinary `<script>` tags**, not ES modules, so double-clicking `index.html` works without a web server.

The only dependency is **Playwright**, which is used only by the automated test.

## 2. File map

```
index.html              Page structure: every button, panel and the settings window. Also holds the icon set (<symbol>s).
css/style.css           All styling. Colours are variables at the top (:root); dark mode is right below.
js/app.js               User interface: state, event handlers, waveform drawing, export logic.
js/audio.js             Audio maths: decode → mono, resample, WAV writer, silence detection, clean-up chain.
js/denoise.js           Noise reduction (FFT + spectral gating).
js/store.js             Saved projects and My work folders (IndexedDB): keeps recordings + work so people can continue later.
js/quality.js           Quality checks: measures each clip and labels problems (distorted, noisy, quiet, …).
js/projectfile.js       Project files (.slangaudio): move a recording + all work on it to another device.
js/textfile.js          Reads sentence text from Word (.docx), CSV/TSV or TXT files.
js/airtable.js          Talks to Airtable: read rows, upload WAVs into an attachment column.
js/zip.js               Writes ZIP files (no compression). About 90 lines.
js/csv.js               Reads CSV/TSV (Airtable exports), writes metadata.csv.
sw.js                   Service worker: caches the app so the installed phone app works offline.
manifest.webmanifest    Makes the app installable ("Add to Home Screen"): name, colours, icons.
icons/                  App icon (SVG source plus PNGs generated from it).
tests/smoke.test.js     End-to-end test in a headless browser.
docs/                   This guide and the user guide.
```

Scripts load in this order (see the bottom of `index.html`): `zip → csv → denoise → audio → airtable → store → quality → projectfile → textfile → app`.
Each file adds itself to one global object, `window.SAT` (e.g. `SAT.audio`, `SAT.denoise`), so the others can use it.

## 3. How it works

### 3.1 Data flow: Cut & name

```
file picked
  → SAT.audio.decodeFile(file, sampleRate)     decode MP3/WAV/… at the chosen output rate, mix down to mono
  → S.cut.buffer / S.cut.samples                the whole recording, held in memory once
  → buildPeaks()                                min/max per 256 samples, so the waveform draws fast when zoomed out
user makes clips → S.cut.segments = [{start, end, name, lang, customName, customLang}]  (seconds)
  → syncAuto()                                  clip i gets nameFor(i) and sentence i's language, unless the user typed their own
export
  → for each clip: slice samples → SAT.audio.render() → WAV bytes
  → SAT.zip.makeZip([...wavs, metadata.csv]) → download
```

### 3.1a Folder of clips ("batch mode")

When the user picks a folder or several files on the Cut & name start screen, `loadCutBatch()` runs:

- Files are filtered to audio, sorted by **file name** with `naturalCompare` (numeric-aware, so `rec_2` < `rec_10`;
  folder path only breaks ties) and decoded one by one. The `File` object is kept on `seg.file`.
- A file in a sub-folder of the chosen folder (`root/english/x.wav`) gets `seg.folderLang = 'english'`, which
  `syncAuto()` uses as its language unless the sentence list or the user says otherwise.
- Each file becomes one entry in `S.cut.segments` with its **own** `buffer` and `source` (the file path), `start: 0` and
  `end: duration`. `S.cut.batch = true`, and there is no long recording (`S.cut.samples === null`).
- Everything else (naming via `syncAuto()`, the clip list, play, delete, export) is shared with the long-recording mode.
  `clipAudio(seg)` returns the right audio for either mode. Folder clips use their own noise profile.
- `sortSegments()` does nothing in batch mode, so file order is kept. The start/end editor is hidden.
- Batch clips are **not** saved in `localStorage` (`S.cut.key` is null) because audio can't be stored there.
- Dropped folders are read with `webkitGetAsEntry()` in `droppedFiles()`.
- `closeCut()` (the **Close** / **Close folder** buttons) returns to the start screen. It saves right away first.

### 3.1b Naming: sentence list or ID sequence

`S.naming = { mode, start, next }` (in `app.js`, section "naming").

- `mode: 'sentences'` → clip i is named after line i of the sentence list.
- `mode: 'files'` → each clip keeps its file's name without the extension (`baseName(seg.source)`). This only applies to
  folder (batch) clips. When ≥ 80% of a folder's file names look like IDs (`looksLikeId`), the folder header offers
  **Keep file names**, which switches to this mode.
- `mode: 'sequence'` → clip i is named `seqId(i)`. `parseSeq('ANI_6051')` splits the ID into prefix `ANI_`,
  number `6051` (width 4) and suffix `''`. The **last** group of digits counts up, and the width is kept as zero-padding
  (`ANI_0099` → `ANI_0100`; `ANI_9999` → `ANI_10000`).
- After an export in sequence mode, `next` is set to the ID after the last clip. The **Continue from the last export**
  link copies it into the first-ID box. Nothing changes automatically, so re-exporting the same recording is safe.
- In sequence mode, `metadata.csv`'s `text` column holds the pasted sentence for that position (or is blank).
- **Sort & convert → Rename in order** uses the same `nameFor(i)`.

### 3.1c Send to Airtable (`js/airtable.js` + "send to Airtable" section in `app.js`)

- `SAT.airtable` is a thin wrapper over Airtable's Web API, called directly from the browser with the user's
  **personal access token** (scopes `data.records:read`, `data.records:write`):
  - `listRecords`: `GET https://api.airtable.com/v0/{baseId}/{table}?fields[]=…&view=viw…&pageSize=100&offset=…` (follows `offset` to read all pages).
    With `view`, Airtable returns only the rows visible in that view (its filters apply).
  - `clearField`: `PATCH …/{baseId}/{table}/{recordId}` with `{ fields: { Audio: [] } }` (used for "Replace").
  - `uploadAttachment`: `POST https://content.airtable.com/v0/{baseId}/{recordId}/{field}/uploadAttachment` with
    `{ contentType, filename, file: base64 }`. Max 5 MB per file. It **adds** to the cell.
  - `request()` spaces calls ≥ 250 ms apart (Airtable allows 5/s per base), waits 30 s and retries on HTTP 429,
    and turns 401/403/404/422 into plain-language messages. Errors carry `.status`.
  - `parseLink()` pulls `app…` (base), `tbl…` (table) and `viw…` (view) IDs out of a pasted Airtable URL.
    The **Only fill rows in this view** switch (`#at-use-view`, on by default) decides whether the view is passed on.
- Flow in `app.js`: **Check matches** reads only the ID and audio columns, matches each clip's `name` to the ID column
  (trimmed, exact), and builds `atPlan`. Problems (no row, duplicate rows, duplicate clip names, unnamed clips) are
  listed and skipped. For a folder, **Upload the original files unchanged** (`#at-original`, on by default when every
  file is `.wav`) sends `seg.file`'s bytes as they are. Otherwise **Upload** renders each WAV with the current output settings (same as export) and uploads it.
  It stops early on 401/403/404, and clears `atPlan` afterwards so a second upload needs a fresh check.
- **Privacy/security:** the token is sent only to `api.airtable.com` / `content.airtable.com`. It is stored in
  `localStorage` (`saved.airtable.token`) **only** if "Remember the token on this device" is on.
  Advise users to scope tokens to the one base they need.
- **Verification status:** this was built and tested against a simulated Airtable in `tests/smoke.test.js`
  (request URLs, body, headers, the skip/replace logic). The development environment could not reach airtable.com,
  so the first real use should be a trial with 2–3 clips. If Airtable changes the API, `js/airtable.js` is the only file to update.

### 3.2 The clean-up chain (`SAT.audio.process`)

Steps run in this order. Each one can be turned on or off in settings:

1. **High-pass filter at 80 Hz**: removes rumble and handling noise. Speech has almost nothing below 80 Hz.
2. **Noise reduction** (`denoise.js`):
   - Learn the noise: take a stretch with no speech (the quietest 0.4–0.5 s, or a clip the user picked) and measure the
     average level and spread of each frequency.
   - For every ~45–65 ms slice of audio (overlapping by 75%), frequencies that are not clearly louder than the noise
     (`mean + 1.5 × spread`) are turned down by the chosen strength (dB). The result is smoothed across neighbouring
     frequencies and over time to avoid "watery" artefacts.
3. **Trim silence**: cut the quiet start and end (anything 35 dB below the loudest part), keeping 80 ms of padding.
4. **Resample** to the output rate, if the audio isn't already at that rate.
5. **Normalise**: scale so the loudest peak is −1 dBFS.
6. **5 ms fade in/out**: prevents clicks at the cut points.

For Cut & name, one noise profile is computed for the whole recording and reused for every clip (`cutProfile()` in
`app.js`). For Sort & convert, each file gets its own profile from its own quietest part.

### 3.3 Auto-slice (`SAT.audio.autoSlice`) and fixed split (`SAT.audio.autoSplit`)

Both work on loudness measured every 10 ms ("frames"). Building blocks in `audio.js`:
`speechRuns` (find speech), `extendEdges` (keep soft first/last words), `runsToClips` (frames → seconds plus padding),
`quietestCut` (best place to cut a long clip), and `markUncertain` (which clips get the **check** mark).

**Auto-slice** (the main button):
1. With an **expected count**, it tries every silence level from the noise floor + 6 dB (or the detected level − 12 dB)
   up to the detected level + 12 dB, with pauses of 0.2–1.7 s. It keeps the combination whose clip count is closest to
   the target, preferring settings near the usual ones. It never goes below the noise floor, so hiss doesn't count as speech.
2. **Longest clip**: clips over the limit are cut at their quietest 0.3 s, preferring the middle.
3. To hit the count exactly, it merges the two clips with the shortest pause between them, or splits the longest clip.
4. Edges are stretched outwards to keep soft first and last words (up to 0.4 s, while within 10 dB of the level).
5. **check** marks (`seg.forced`): a clip containing a pause longer than 45% of the recording's typical (median) pause
   between clips (probably two sentences), or both clips around a cut made at a pause shorter than that (probably half a
   sentence). With fewer than 4 clips it compares against ordinary pause detection instead. The mark is cleared when
   the user adjusts the clip's start or end.
6. Without a count, it uses the detected silence level and the *Shortest pause* setting.
7. The silence level and pause it chose are written into the *Fine-tune* boxes.

Measured on simulated speech (40 sentences of 3–8 "words", sentence pauses 0.45–1.5 s, ±6 dB loudness, hiss, 5
recordings): with the right count, 40/40 clips correct in every recording, with 0–2 false *check* marks. Without a
count, 27–38/40. With a wrong count (39 or 42), most of the wrong clips were marked *check*. This measurement is
`tests/slicer-accuracy.test.js`: run **`npm run test:slicer`** after changing the slicer. It fails below 39/40.

**Split with these exact settings** (`autoSplit`) uses the *Fine-tune* numbers as they are:
1. Anything above the **silence level** counts as speech.
2. Anything above the **silence level** counts as speech.
3. Speech separated by gaps shorter than **Shortest pause** is merged into one clip.
4. Clips shorter than **Shortest clip** are dropped.
5. Each clip is widened by **Padding**, but never past the midpoint of the gap to its neighbour.

**Detect silence level** (`suggestThreshold`) sets the level 30% of the way from the noise floor (10th percentile of loudness) to the
speech level (90th percentile).

### 3.3b Text: upload, text-guided cutting, side-by-side review

- **Reading text** (`js/textfile.js`, `SAT.textFile.read(file)`): **`.xlsx`** is unzipped (inflate) and read from
  `xl/workbook.xml` (sheet names) → `xl/_rels/workbook.xml.rels` (which file each sheet is) → `xl/sharedStrings.xml`
  (text cells) → `xl/worksheets/sheetN.xml` (cells; `t="s"` shared text, `inlineStr`, numbers). It returns
  `{ kind: 'table', sheets: [{ name, rows }], rows }`, and the picker shows a sheet choice (`#csv-sheet`) when
  there are several. `.xls` gets a "save as .xlsx" message. `.docx` is unzipped with `SAT.zip.readZip(file,
  { inflate: true })` (deflate via the browser's `DecompressionStream`). `word/document.xml` is parsed with
  `DOMParser`: the biggest table (plus same-width tables, skipping a repeated header) becomes rows; otherwise every
  paragraph is a line. CSV/TSV use `SAT.csv.parse`; TXT gives lines. `.doc`/`.xls(x)` get a clear "save as" message.
- **Column picker** (`#csv-map`, app.js "uploading the text"): guesses the ID column (header like *id/code/number*,
  or values that `looksLikeId`), the sentence column (header like *sentence/text/english/tiv*, or the longest text) and
  the language column. Columns are labelled with their letter (*A · Sentence_ID*). The sentence column can be
  *(none — IDs only)*. It shows a preview and writes lines `ID⇥text[⇥lang]` (or just `ID`) into `#sentences`.
- **Sentence list** (naming mode `sentences`, shown as **From text**): `parseSentences()` reads `text`, `text⇥lang`,
  `ID⇥text[⇥lang]` (when the first part looks like an ID), or a line that is only an ID, into
  `S.sentences = [{ id, text, lang }]`. In ID-sequence mode, a list with IDs makes `#seq-use-ids` offer to switch. In sentence-list mode a clip is named with `id` if there is one
  (`nameFor`). `metadata.csv`'s `text` column always holds the sentence when there is one.
- **Text-guided cutting** (`SAT.audio.alignToText(samples, sr, weights, opts)`): speech runs joined only across
  very short gaps (< 0.12 s); every remaining gap is a possible cut. Dynamic programming picks exactly one clip per
  sentence, minimising `fitWeight·ln(length/expected)²`, minus `pauseWeight·ln(pause/0.3 s)` at each cut, plus
  `insideWeight·(pause − 0.45 s)` for long pauses left inside a clip. Expected length = `textWeight(text)` (letters
  and digits + 4) × speaking rate. The rate is estimated from the recording, then re-estimated from the median of the
  first result, and solved again. A cut is **unsure** if moving it one pause earlier/later scores almost as well
  (`sureMargin`, 0.12). Unsure clips and clips with fit < 0.55 or > 1.8 are `weak` → marked *check*.
  `runAutoSlice()` uses it (`cutToText()`) when there is text and *Expected clips* is empty or equals the number of
  sentences; the button then reads **Cut to match text**.
  Measured (`npm run test:slicer`): normal recordings 40/40; hard recordings (short sentence pauses, comma pauses)
  ~33/40 with the text versus ~14/40 by pauses alone, with most mistakes flagged.
- **Side by side & review:** list rows show the name plus `.seg-text` (the sentence), and the clip editor shows
  `#seg-sentence`. `addTextFit()` compares each clip's length with its sentence (median rate) and adds the amber labels
  *Longer / Shorter than its text*. `seg.reviewed` (✓ in each row, saved with the project), `markCheckedAndNext()`
  (*Looks right — next clip* / Enter), *n of m checked* in the summary. Step 3 is done when every clip is checked
  (or, if none are ticked, when there are no red problems).
- **Expand** (`#clips-expand`, `setClipsWide()`): the class `wide-clips` on `#tab-cut` makes the Clips panel a
  full-width grid (clip editor left, list right; CSS "Expanded clip list"). On laptops the editor and *Clip names*
  also go full width. Rows switch `.seg-main` to a grid: ID | sentence | labels. The choice is kept in localStorage
  (`slang-audio-tool:v1:wide`). In every layout, a row's labels sit on their own line (`.seg-tags`), so rows never
  overflow sideways.
- **Re-fit after an edit** (`refitAfter(seg)`): called by `setEdge('end')` and by the end of an edge drag on the
  waveform. When there is one clip per sentence (not batch) and `S.settings.refit` is on, it runs `alignToText` on
  the audio from the clip's new end up to the next clip that is `reviewed` or `edited` (hand-adjusted; saved with
  the project), or to the end of the recording, with those clips' sentences and the recording's threshold
  (`c._thr`). It moves only those clips' start/end/forced (names and ✓ stay), inside the same undo step as the
  edit. About 0.1 s for 200 clips.
- **Split / Join with text** (`splitAtPlayhead`, `joinWithNext`): when `textMatched()` (one clip per sentence, re-fit
  on), they call `refitSpan(sa, sb, ia, ib, from, to)` so the count stays matched. A split fits sentences i+1…
  from the cut; a join fits them after the joined clip with one clip more. `#text-mismatch` shows when clips and
  sentences differ (re-fit, delete-as-repeat and *Not in the recording* need them equal).
- **Delete with text** (`deleteExtraAudio(d)`, from `deleteSegment`): with one clip per sentence, a deleted clip is
  audio that isn't in the text (a repeat). Sentences d … J-1 (J = next `reviewed`/`edited` clip) are fitted with
  `fitSentences()` into the audio between the deleted clip's end and clip J. The clip objects are reused, plus one
  new one, so positions (and so names) stay right. With no speech left after it, the clip is simply deleted and
  the toast says the last sentence has no clip. `fitSentences()` refuses to make clips out of silence; `refitAfter`
  uses it too.
- **Skipped sentence** (`removeSentence(k)`, button `[data-skip-sentence]` in `#seg-sentence`): removes the k-th
  non-empty line from `#sentences`, then `fitSentences()` fits sentences k … J-2 into the audio from clip k-1's end
  to the next fixed clip J (one clip fewer). Undo snapshots include the `#sentences` text, so one Undo restores both.
- **To record again** (`#rerecord`, `S.rerecord = [{ id, text, recording, date }]`, saved in localStorage with the
  settings, not in project files): `removeSentence` calls `addRerecord`. Undo snapshots include the list.
  `rerecordMessage()` builds the text for *Copy list* (grouped by recording); *Download CSV* writes
  `to-record-again.csv` (Sentence_ID, Sentence, Recording, Date).
- **Clips to fix** (`#problems`, `S.problems`, kept in localStorage like *To record again*): `setProblem(seg, {reason,
  note})` puts `seg.problem = { reason, note, key }` on the clip (saved with the project) and an item `{ name, text,
  recording, project, start, end, reason, note, date, key }` in the list. `key` links them, so removing either one
  clears both. Undo snapshots include the list. `problemsMessage()` for *Copy*, `clips-to-fix.csv` for *Download*.
- **Recording notes** (`#rec-notes`, `S.cut.notes`): stored in the project state (`projectState().notes`, so also in
  `.slangaudio` files) and in the project summary (first 300 characters, shown in *My work*). `renderNotes()` moves
  the box into the visible file bar (`#cut-head` or `#cut-batch`). The clip export adds `notes.txt`.
- **When re-fitting runs:** manual by default: the `#refit-now` button calls `refitAfter(seg, null, true)`. With **Auto re-fit** on (`settings.autoRefit`, off by default; the old `settings.refit` is ignored), edge edits call `refitAfter(seg, oldEnd)`, which only re-fits when the new end runs into the next clip, or
  when the audio cut off (old end → new end, up to the next clip) holds at least `REFIT_SPEECH` (0.7 s) of speech
  (`speechSeconds`). Re-fitted clips start at least `REFIT_GAP` (0.12 s) after the edited end. The toast's
  **Keep them where they were** button (`toast(msg, ms, { label, run })`) restores the next clips as their own undo
  step.
- **Back up everything / Restore (js/backup.js):** `backupAll()` writes one `.slangbackup` ZIP (`backup.json` with
  folders, project records incl. `state`, and the localStorage lists/settings without the Airtable token, plus
  `audio/<n>/<k>/<name>`). Audio Blobs go into the ZIP unread (`makeZip` accepts `{ path, blob, crc }`,
  `crc32Blob` reads in 8 MB pieces), so big backups don't need the audio in memory; limit 4 GB (no ZIP64).
  `restoreBackup(file)` recreates folders (reusing same name + parent), creates projects (skipping ones with the
  same kind, name and size), remaps problem keys/project ids, merges the two lists, and takes over settings only
  on an empty site. Test: tests/backup.test.js (two fresh browsers = old and new address).
- **Inline rename in My work:** `[data-rename]` pencil (and double-click on a recording's name) → `renameInline(li,
  item)` swaps `.recent-name` for an `.rename-input`; Enter/blur saves (`updateProject({ title })` /
  `updateFolder({ name })`), Esc cancels. The file bar shows `project.title` (file name in the tooltip).
- **Done & lengths in My work:** `project.done` (set with `SAT.store.updateProject`, via `setProjectDone()`;
  `S.cut.done` while open, `renderDone()` for the file-bar button `[data-mark-done]`). `projectSummary()` saves
  `clipDuration` (sum of clip lengths); `clipSeconds(p)` falls back to the saved clips for older projects.
  `lengthsText(p)` and `#lib-totals` show them. On phones the Done/Notes buttons show icons only (`.btn-label`).
- **Text per recording:** `#sentences` is saved in the project state (`projectState().sentencesText`), not in the
  global localStorage any more. `loadRecordingText(state)` fills it when a recording/folder opens (empty for new
  work). Projects from before 1.23 have no text of their own: they keep the old shared text (`legacyText`) only if
  it has one line per clip. Project files still carry it in `workspace` too; the project's own state wins.
- **Sync of waveform and list:** `selectSegment()` moves the waveform view to the clip and `scrollListTo()` scrolls
  only inside `#seg-list` (the page doesn't jump). A *Cleaned* preview is its own small buffer; `player.play(…,
  { mapTo: seg.start })` tells the playhead loop (`startTick`) where it sits on the long recording (not with *Trim
  silence*, which shortens the start). During whole-recording play, `followPlayback()` selects the clip under the
  playhead (skipped while typing in a box).
- Tests: `tests/text.test.js` builds real `.docx` files (a table, and paragraphs) and a recording with a comma pause
  and a short sentence pause that pause-only cutting gets wrong, then checks the upload, cutting, IDs, side-by-side
  display, fit labels, checking and export.

### 3.4 What is saved, and where

**Settings and small things** go in the browser's `localStorage` under the key `slang-audio-tool:v1` (see `save()` in
`app.js`): settings, the sentence text, language list, keyword rules, auto-slice values and the Airtable connection.
Older versions also kept clip positions here for the 20 most recent files (`saved.files`). That is still read as a fallback.

**Projects** (a recording or folder plus the work on it) go in **IndexedDB**, the browser's database, via `js/store.js`:

- Database `slang-audio` (**version 2**): store `projects` (`{ id, kind, name, title, folderId, created, updated, bytes,
  fileCount, clipCount, duration, state }`), store `files` (`{ key: id:n, projectId, n, name, path, blob }`) and store
  `folders` (`{ id, name, parentId, created }`, added in version 2; projects saved by version 1 have no `folderId` and
  show at the top level). `name` = the original file name (used by `findProject()` to recognise the same file);
  `title` = the name given in My work. The audio is stored **once**, as the original file,
  when it is first opened (`startProject()`). After that only `state` is rewritten.
- `state` = `projectState()` in `app.js`: the clips (`serializeSeg`), selected clip, playhead, view, noise sample and
  *Expected clips*. Folder clips refer to their file by `fileIndex`.
- Saving: every `save()` also calls `saveProject()` (after the 0.3 s pause, or at once with `save(true)`, on `pagehide`,
  and when the page is hidden). Writes are queued (`projectWrite`) so they happen in order. The editor shows
  *Saving… / Saved on this device / Not saved…* (`setSaveStatus`), and switches to *Saving…* as soon as anything changes.
- Opening: `loadCutFile(file, project)` / `loadCutBatch(files, name, project)`. Without a `project`, `findProject()` looks
  for one with the same kind, name and size, so opening the same file again continues it.
- The start screen list is `renderRecent()`. *Continue* → `resumeProject(id)`; the bin → `SAT.store.deleteProject(id)`.
- `navigator.storage.persist()` is requested so the browser is less likely to clear projects when space runs low.
- The *Sort & convert* page is **not** saved as a project.

### 3.4a My work: folders inside folders ("library" section in `app.js`)

- `lib = { folderId, query, sort, folders, projects }`. `renderRecent(cached)` draws the start-screen list: the path bar
  (`#lib-path`), the folders and recordings in `lib.folderId` (or search results across everything), and the empty
  state. Pass `cached = true` to re-draw from what is loaded (browsing, search, sort). Anything that changes the
  database calls it without, to re-read. Measured with 300 recordings in 40 folders: about 35–70 ms per click.
- Helpers: `folderChain` (path), `folderAndBelow` (a folder and everything under it; used for counts, for stopping
  a folder moving into itself, and for deletion), `folderCounts`, `folderPathText`.
- **⋯ menu** (`openItemMenu` → `itemAction`): Continue / Open, Rename…, Move to folder…, Save project file, Delete.
  Names are asked with `askName()` (`#name-dialog`), folders are chosen with `chooseFolder()` (`#move-dialog`, a tree,
  with "New folder here"). `moveItem()` refuses to put a folder inside itself.
  `SAT.store.deleteFolder()` removes the folder, its folders and their projects.
- **Drag & drop** (mouse only, `pointer: fine`): rows are draggable with the type `application/x-slang-item`. Folder
  rows and path-bar parts accept them. The page's own file-drop handler ignores that type.
- **Where new work goes:** `startProject()` and `importProjectFile()` save into `lib.folderId` (a replaced import keeps
  the old copy's folder and title). `showWhere()` writes *in My work › …* next to the save status in the editor.
- `saved.library` (localStorage) remembers the open folder and the sort.

### 3.4b Project files: moving work between devices (`js/projectfile.js`)

- Format: a ZIP (stored, no compression; written by `SAT.zip.makeZip`, read by `SAT.zip.readZip`) with
  `project.json` + `audio/<n>/<original file name>`. `project.json` = `{ format: "slang-audio-project", version: 1,
  kind, name, created, exported, app, files, state, workspace }`. `state` is the same as in IndexedDB
  (`projectState()`). `workspace` = sentence list text, naming (ID sequence), default language and output settings
  (`workspaceSnapshot()`), because clip names and output depend on them. The extension is `.slangaudio`.
- **Save:** `saveProjectFile()` (open work; flushes the save first) and `exportSavedProject(id)` (from the start-screen
  list) → `showShareDialog(file)`. The dialog offers **Share…** when `navigator.canShare({ files })` says yes (most
  phones), and always **Download**. Share is started by its own button press, because browsers only allow it right
  after a tap.
- **Open:** `importProjectFile(file)` (the *Open project file* button, or dropping a `.slangaudio` file). It reads and
  checks the file (clear messages for a wrong, damaged, re-packed or newer-version file). If the same work
  (kind + name + size) is already saved, it asks to replace it or keep it. Then `applyWorkspace()`, then it stores
  the project and opens it with `resumeProject()`. If there is no room to store it, it opens it anyway, unsaved, and says so.
- If you change `projectState()` or `workspaceSnapshot()` in an incompatible way, bump `VERSION` in `projectfile.js`
  and handle older versions in `read()`. Older apps refuse newer files with a "reload to update" message.
- `APP_VERSION` in `app.js` is written into project files. Keep it in step with `package.json`.
- Measured: a 22-minute recording (42 MB WAV, 304 clips) saves in ~0.3 s and opens on another device in ~0.9 s.

### 3.5 Editing tools (`app.js`, "cut: editing tools" and "cut: waveform canvas")

- **Undo/redo:** `checkpoint()` stores a copy of the clips before every change (add, delete, edge move, split, join,
  auto-slice, clear, typing a name/language: one step per visit to the box). `undo()`/`redo()` swap copies. The limit is
  200 steps. History is not saved, and starts fresh when a recording is opened. **New code that changes clips must call `checkpoint()` first.**
- **Split / Join:** `splitAtPlayhead()` and `joinWithNext()`.
- **View:** `setView(start, dur)` is the one place that sets the visible range (clamped; closest zoom `MIN_VIEW` = 0.5 s).
  `zoomBy`, `zoomToClip` and the overview strip use it.
- **Overview strip** (`#overview`): `drawOverview()` draws the clips, a cached whole-recording waveform
  (`overviewWave()`, redrawn only when the recording or width changes), the visible frame and the playhead.
- **Pointer handling on the waveform:**
  - **Mouse:** drag on empty space = new clip; drag near an edge = move the edge; click = playhead/select.
  - **Touch:** one finger = scroll; two fingers = pinch zoom (`startPinch`, the point between the fingers stays put);
    near an edge = move the edge; tap = playhead/select. A pinch cancels an edge drag and undoes it.
- **Player:** `player.rate` (speed, via `playbackRate`) and `opts.loop` (loops the clip range). `player.position()`
  accounts for both.

### 3.5a Guided layout (start screen, steps, menus)

- **Start screen** (`#cut-empty.start-hero`): a greeting (`#hero-hello`, by time of day) and three `.choice` cards
  (recording, folder of clips, project file), then **My work** (`#recent`). While it shows, `#tab-cut` has the class
  `start-screen` (set by `markStartScreen()`, which watches `#cut-empty`), and CSS hides *Clip names* and *Clips*.
- **Open work**, top to bottom: the file bar (`#cut-head` for a recording, kept in step with `#cut-editor` by a
  MutationObserver; `#cut-batch` for a folder of clips), the **step bar** (`#steps`), step 1 `#names-panel`, step 2
  `#cut-editor` (waveform, then transport, then tools, Auto-slice, noise sample), step 3 `.clips-panel` (with step 4,
  `#finish`, at its bottom). On laptops, the file bar and step bar span both columns and the Clips sidebar starts at grid row 3.
- **Steps:** `updateSteps()` (called from `renderSegments()`, `renderNaming()` and after export/upload) marks each
  step done / current / warning. Rules: names = `namesConfigured()`; cut = has clips; check = has clips and no red
  quality problems; finish = exported or uploaded since opening (`S.cut.finished`). Clicking a step scrolls to it.
  On phones the step bar is sticky under the top bar.
- **Clip names fold:** `setNamesFolded()` shows a one-line `namesSummaryText()`. It folds automatically when work
  opens if names are already set up (`namesConfigured()`).
- **⋯ menu of the open work** (`#work-menu`, static HTML so *Replace recording* can stay a real file picker): Replace
  recording, Save project file (`#cut-save-file` / `#batch-save-file`, whichever applies), Output settings, Help.
  The back buttons are `#cut-close` / `#batch-close`.
- **Sort & convert** has its own naming control (`#sort-name-mode`, `#sort-seq-start`), the same setting as *Clip names*.

### 3.5b Laptop layout and mouse wheel

- **Workspace layout** (`@media (min-width: 1100px)` in `style.css`, "workspace layout"): `#tab-cut` becomes a two-column
  grid. `.cut-columns` uses `display: contents`, so the *Clip names* panel goes under the editor on the left. The
  *Clips* panel (`.clips-panel`) is a sticky sidebar on the right, below the top bar (`--appbar-h`, set from JS), with
  its clip list scrolling inside. On the start screen (`#tab-cut.start-screen`, toggled by a MutationObserver on
  `#cut-empty`) the sidebar is not sticky.
- **Wheel over the waveform:** Ctrl/⌘ + wheel (also what browsers send for a trackpad pinch) zooms at the pointer;
  sideways wheel or Shift + wheel moves; plain vertical wheel is left alone, so the page scrolls.
- **Performance:** while an edge is dragged, `updateClipLive()` updates only the numbers that change, instead of
  re-rendering the whole clip list. Measured with a 22-minute recording of ~300 clips: about 17 ms per mouse move
  (was about 55–60 ms). Keep the list out of per-mouse-move work.

### 3.5c Quality checks (`js/quality.js`)

- `SAT.quality.measure(samples, sr)` measures the clip **as recorded** (before clean-up), in 20 ms frames:
  - speech level (energy average of the loudest 30% of frames);
  - background (10th percentile);
  - voice-above-background (SNR);
  - peak;
  - clipping (runs of ≥ 3 samples at ≥ 0.97 of full scale);
  - share of frames clearly above the background;
  - the loudness of the first/last 40 ms.
- `SAT.quality.judge(m, { typical })` turns them into issues with a level (`problem` / `warning`) and plain-language
  advice. `typical` = the median clip length of the set (for *Short* / *Long*). **All limits are in `LIMITS`** at the
  top of the file. Tune them there after listening to real recordings.
- In `app.js`: `clipMetrics(seg)` caches the measurement on the clip (`seg._m`, keyed by start/end or file), so it is
  only redone when the clip changes. `renderSegments()` judges every clip (cheap) and stores `seg._q`.
  `renderQuality()` draws the summary and the clip's box. The filter is the `only-attention` class on the list.
  `stepClip()` skips good clips while the filter is on. Export warns on problems and adds the columns to
  `metadata.csv`. Sort & convert measures each file on load (`it.metrics`).
- `tests/quality.test.js`: every kind of fault is flagged on made-up clips, **40 normal auto-sliced sentences
  give no false alarms**, and the labels, filter, explanation and `metadata.csv` columns work in the app.
  Keep the "no false alarms" check passing when tuning: too many labels and people stop reading them.

### 3.6 Echo reduction (`SAT.denoise.dereverb`)

Late-reverberation suppression by spectral subtraction (Lebart, Boucher & Denbigh, 2001). In each ~64 ms slice and
frequency, the echo is estimated as the (smoothed) power from ~50 ms earlier, faded by the room's decay for that time.
That estimate (times an over-subtraction factor) is removed, never cutting deeper than a floor. The gain opens fast and
closes slowly to avoid "watery" artefacts. Settings in `ECHO`:
- *Gentle*: reverb time 0.4 s, over-subtraction ×1, floor −12 dB;
- *Medium*: 0.6 s, ×1.5, −16.5 dB;
- *Strong*: 0.9 s, ×2, −20 dB.

It runs after noise reduction in `SAT.audio.process()`. Measured on a synthetic room (0.6 s reverb), the echo tail
compared with the words dropped by about 3 / 6 / 9 dB (gentle / medium / strong). `tests/editor.test.js` checks Strong gives ≥ 6 dB.

If you change the shape of the saved data in a way that is not backwards-compatible, rename the key (e.g. `:v2`).

## 4. Running it while developing

Any of these work:

```bash
# simplest: open the file directly
open index.html            # Mac
start index.html           # Windows

# or with a local web server (needed to test the offline/service-worker feature)
npm start                  # serves on http://localhost:8080
python3 -m http.server 8080
```

To test on your phone during development, run the server on your laptop and open
`http://<your-laptop-ip>:8080` on a phone on the same Wi-Fi. Note that installing the app and offline mode only work over
**https** (GitHub Pages provides it).

## 5. Testing

### Automated test

```bash
npm install                          # once
npx playwright install chromium      # once
npm test
```

`npm test` runs `tests/smoke.test.js` (main workflows, Airtable), `tests/quality.test.js` (quality checks), `tests/text.test.js` (text upload, cutting to match the text, review), `tests/notes.test.js` (recording notes, clips to fix), `tests/library.test.js` (folders in My work, including the database upgrade), `tests/projectfile.test.js` (moving work between two simulated devices) and `tests/editor.test.js` (saving and continuing,
undo/redo, split/join, zoom, overview, pinch and one-finger scroll, speed/loop, Original/Cleaned, echo reduction).
Shared helpers are in `tests/helpers.js`. `SAT.state` exposes the app state to tests (and to the browser console).

For the slicer, `npm run test:slicer` also measures accuracy on simulated speech (see 3.3).

The test creates its own audio, opens the app in a headless browser and checks that:
auto-split finds the right clips, clips are named from the sentence list, exports land in language folders,
sorting by file name works, and no JavaScript errors happen. **Run it before every release.** If you add a feature,
add a check to `tests/smoke.test.js`.

### Manual checklist before a release

- [ ] Open a real long MP3 from the team. Auto-split it and check that a few clips start and end cleanly.
- [ ] Export, unzip, and play two WAVs. Check that the names match their sentences.
- [ ] Turn on noise reduction plus preview and listen. The voice should not sound hollow at 18 dB.
- [ ] Sort & convert with a handful of files. The folders should be correct.
- [ ] Open a real folder of clips with ID sequence. The order matches the file names and the export names are right.
- [ ] Send 2–3 clips to a test Airtable table. They land in the right rows and play in Airtable.
- [ ] On a real phone: pinch-zoom and scroll the waveform, drag an edge, Split / Join / Undo.
- [ ] Close the browser completely, reopen the site: **Continue** brings the work back.
- [ ] My work: make folders inside folders, move recordings by the ⋯ menu (phone) and by dragging (laptop), search.
- [ ] Phone → laptop: Save project file → Share… to WhatsApp/Drive → Open project file on the laptop. Clips and names match.
- [ ] Quality labels on real recordings: listen to a few labelled and a few unlabelled clips. Do the labels match what you hear?
- [ ] Echo reduction on a real roomy recording: compare Original/Cleaned; the voice should not sound robotic at Medium.
- [ ] Open the app on an Android phone **and** an iPhone: the layout fits and playback works.
- [ ] Switch the computer to dark mode and check that everything is readable.

## 6. Publishing an update

The live site (GitHub Pages) serves whatever is on the published branch. The empty `.nojekyll` file tells Pages to
serve the files exactly as they are (no Jekyll processing). Avoid hosts that charge per deploy (Netlify's free plan
costs 15 of 300 monthly credits per production deploy); GitHub Pages has no such limit for a public repo.

1. Make your changes on a separate branch and run `npm test`.
2. Add a line to `CHANGELOG.md` and bump `"version"` in `package.json` **and** `APP_VERSION` in `js/app.js`.
3. **Bump the cache name in `sw.js`** (`slang-audio-tool-v2` → `v3`). This tells installed phone apps to fetch
   the new files. If you forget, phones can keep showing the old version for a while.
4. Merge into the published branch. GitHub Pages redeploys within a few minutes.

To **roll back** a bad release, revert the merge commit on GitHub. Pages will redeploy the previous version.

## 7. Common changes: where to look

| I want to… | Change this |
|---|---|
| Change colours or the brand colour | Variables at the top of `css/style.css` (`--accent` …), plus `theme-color` in `index.html` and `manifest.webmanifest` |
| Change the logo | `icons/icon.svg`, then regenerate `icon-192.png` and `icon-512.png` (any SVG→PNG converter) |
| Add a sample rate option | `<select id="set-rate">` in `index.html`. Nothing else is needed. |
| Add a setting | Add an input in the settings `<dialog>` in `index.html` → add a default to `S.settings` in `app.js` → read it in `bindSettings()` → use it in `SAT.audio.process()` |
| Change the default language | `value="tiv"` on `#default-lang` and `value="english, tiv"` on `#languages` in `index.html` |
| Change how file names are cleaned | `safeName()` in `app.js` |
| Change how ID sequences count | `parseSeq()` / `seqId()` in `app.js` |
| Change the default first ID | `value="ANI_6051"` on `#seq-start` in `index.html`, and `naming.start` in `S` in `app.js` |
| Add a column to `metadata.csv` | The `meta` arrays in the two export handlers in `app.js` |
| Tune noise reduction | `reduce()` in `js/denoise.js`. `nStd` (sensitivity) and the time-smoothing factor `0.6` are the main knobs. |
| Change auto-slice behaviour | `autoSlice()`, `markUncertain()`, `quietestCut()` and `suggestThreshold()` in `js/audio.js`; the button and messages are in `runAutoSlice()` in `app.js` |
| Add an icon | Add a `<symbol id="i-name">` in the icon block of `index.html`, then use `<svg class="i"><use href="#i-name"/></svg>` |

## 8. Design rules (keep the look consistent)

- **One accent colour** (deep green) is used only for primary actions and "selected" states. Everything else is neutral.
- **No emoji in the interface.** Use the line icons in `index.html` (24×24, 1.8 px stroke).
- **Sentence case** for every label and button ("Export clips", not "Export Clips").
- **Plain words.** Write "Reduce background noise", not "Spectral gate". Put explanations in a grey `.hint` under the control.
- Every action must be reachable by **touch** (phone) as well as by mouse and keyboard. Keyboard shortcuts are extras only.
- Each panel follows the same pattern: a title plus one-line description at the top, and its main action at the bottom right.

## 9. Known limitations and ideas

- **Memory:** the whole recording is decoded into memory as 32-bit floats at the output rate
  (1 hour at 16 kHz ≈ 230 MB; at 48 kHz ≈ 690 MB). Very long files can crash phones. Possible fix: decode in chunks.
- **ZIP size:** exports use plain ZIP, which has a 4 GB limit. That is far beyond normal use.
- **Language detection is manual** (listening, file-name keywords, or alternating order). Automatic language ID for Tiv
  would need a trained model. This could be explored with a speech model that supports Tiv.
- **Mono only.** Stereo files are mixed down, which is normal for speech training data.
- The browser decides how decoding and resampling are done, so results can differ very slightly between Chrome, Firefox and Safari.

## 10. Decisions made, and why

| Decision | Reason |
|---|---|
| Browser app instead of a desktop or mobile app | One codebase runs on laptop and phone with nothing to install. Updates go live by pushing to GitHub. |
| No frameworks and no build tools | Anyone with basic web skills can maintain it, and nothing can stop working because of outdated tooling. |
| Everything processed on the device | Privacy of recordings, no server costs, and it works offline. |
| Decode directly at the output sample rate | Saves memory on long recordings. Clips are already at the right rate when exported. |
| Clip names follow the sentence list unless typed by hand | Deleting or adding a clip re-aligns all the following names automatically, which matches how people work through a recording. |
