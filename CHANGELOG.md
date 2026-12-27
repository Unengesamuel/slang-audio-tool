# Changelog

All notable changes to Slang Audio. Newest first.
When you release, add a section here, bump `version` in `package.json`, and bump the cache name in `sw.js`.

## 1.29.0 — 2026-12-27

### Changed
- **Re-fitting is now by button.** Fixing a clip's edges never moves other clips. Press **Re-fit the clips after
  this one** (under *Looks right — next clip*) when the clips after it are out of line. The **Auto re-fit** switch
  next to it brings back the automatic behaviour; it is off at first (also for people who had it on).
- Split and Join with text keep their sentence-aware re-fit (they always did; it no longer depends on the switch).

## 1.28.0 — 2026-12-27

### Changed
- **Re-fitting gets out of the way.** Fixing a clip's end re-fits the clips after it only when it cuts off real
  speech (more than ~0.7 s) or runs into the next clip. Small trims (a breath, a tail) leave every other clip where
  it is. Re-fitted clips now start after a small gap instead of right at the edited end.

### Added
- A **Keep them where they were** button in the re-fit message: puts the next clips back, keeps your own edit.

## 1.27.0 — 2026-12-27

### Added
- **Back up everything** (My work): one `.slangbackup` file with every recording and its work, the folders, done
  ticks, *To record again* / *Clips to fix* lists and settings (never the Airtable token). Shows when the last
  backup was made.
- **Restore from backup**: brings it all back, e.g. on a new web address (moving from Netlify to GitHub Pages) or
  another device. Nothing is deleted; recordings already there are skipped. A backup file can also be dropped on
  the page or opened with *Open project file*.

## 1.26.0 — 2026-12-27

### Added
- **Rename in My work right in the list:** a ✏️ pencil next to every recording and folder name (and double-click
  on a recording's name). Enter saves, Esc cancels, an empty name goes back to the file name. The new name also
  shows in the file bar while working on the recording.

## 1.25.0 — 2026-12-27

### Fixed
- **Re-fitting stopped working after a Split** (or Join / adding a clip): one clip more or less than sentences
  quietly turned re-fitting off. Now **Split** keeps the first part's sentence and re-fits the clips after it from
  the cut, and **Join next** treats the joined clip as one sentence and re-fits the rest, so clips and sentences
  stay matched.

### Added
- A note under *Looks right — next clip* when clips and sentences no longer match (e.g. *202 clips, 201
  sentences*), saying how to fix it.

## 1.24.0 — 2026-12-27

### Added
- **Mark recordings done:** a round ✓ on each recording in *My work* (and **Mark as done** in the file bar). Done
  recordings get a *Done* label; folders show how many are done.
- **Final length next to the original:** each recording shows *Recording 12:30 → final clips 9:45*. A summary
  line adds up recordings done, final clips vs. recorded time, and final clips of the done ones.

### Changed
- On phones, the file bar's Done and Notes buttons show icons only, leaving room for the name.

## 1.23.0 — 2026-12-24

### Changed
- **The text in step 1 now belongs to one recording.** Each new recording or folder starts with an empty box; the
  uploaded or pasted text is saved with that recording (and in its project file) and comes back when it is
  reopened. Before, one text box was shared by all recordings. Work saved earlier keeps the old text only if it has
  one line per clip.

## 1.22.0 — 2026-12-24

### Added
- **Notes about a recording:** a **Notes** button in the file bar opens a box for notes on the whole recording (not a
  clip). Saved with the recording, shown in *My work*, kept in project files, exported as `notes.txt`.
- **Clips to fix:** *Report a problem* on any clip (background noise, wrong word / mispronounced, too quiet, cut
  off, other, plus a note). The clip gets a *problem* label and goes on a separate **Clips to fix** list, from all
  recordings, with *Copy list (to send)*, *Download CSV*, and remove when fixed. Undo works for it.
- `tests/notes.test.js` (22 checks).

### Fixed
- The *Re-fit the next clips* switch sat on two lines in the side panel.

## 1.21.0 — 2026-12-24

### Added
- **To record again:** every sentence marked *Not in the recording* is collected (ID, sentence, recording, date)
  from all recordings. **Copy list (to send)** gives a message ready for the team; **Download CSV** saves
  `to-record-again.csv`; × removes an item once recorded; Undo also takes it off the list. Kept in the browser.

## 1.20.0 — 2026-12-24

### Added
- **Not in the recording** under a clip's sentence: for a sentence the speaker skipped. It removes the sentence
  (and its ID) from the text and re-fits the clips after it to the remaining sentences. Checked ✓ and hand-fixed
  clips stay put.

### Changed
- Undo now also restores the sentence list when an action changed it.

## 1.19.0 — 2026-12-24

### Changed
- **Deleting a clip when the clips match the text** now means "this audio is not in the text" (e.g. a sentence
  said twice). The audio is dropped, but no sentence is lost: the clips after it are re-fitted so every sentence
  keeps its clip (checked ✓ and hand-fixed clips stay put). Before, every later clip moved up and got the wrong
  sentence. One Undo brings it back.

### Fixed
- Re-fitting never makes clips out of silence (e.g. after the last spoken sentence).

## 1.18.0 — 2026-12-24

### Added
- **Fixing one clip re-fits the rest to the text.** Changing where a clip ends (dragging, typing, ±, *Set to
  playhead*) cuts the clips after it to their sentences again, from the new end. Checked ✓ and hand-adjusted clips
  are never moved (re-fitting stops at the next one); names and ✓ marks are kept; one Undo restores everything.
  The switch *Re-fit the next clips when I fix an end* turns it off.

## 1.17.0 — 2026-12-24

### Fixed
- **Waveform and clip list now play in sync.** Playing a clip with *Cleaned* on now moves the red playhead through
  it (before, the playhead stood still). Selecting a clip in the list always scrolls the list to it and shows it on
  the waveform, without the page jumping.

### Added
- While the whole recording plays, the clip being spoken is highlighted and the list (and the clip editor with its
  sentence) follows along.

## 1.16.0 — 2026-12-24

### Added
- **Expand** button on *Check the clips*: the clip list spreads across the whole page for reviewing. The clip
  editor sits on the left, and each clip is one wide row: number · ▶ · ID · full sentence · labels · length · ✓.
  The waveform uses the full width too. **Side panel** puts it back; the choice is remembered.

### Fixed
- In the narrow side panel, labels (e.g. *Shorter than its text*) pushed rows sideways and showed a horizontal
  scrollbar; they now sit on their own line under the sentence.

## 1.15.0 — 2026-12-24

### Added
- **Excel (.xlsx) upload** for the text: choose the sheet (when there are several) and the columns — e.g.
  **A · Sentence_ID** and **B · English** — with a preview. Columns are shown with their letter.
- **IDs only:** choose *(none — IDs only)* as the sentence column, or paste just IDs; the clips are named with them.
- In **ID sequence** mode, a list that has its own IDs gets a **Use the IDs from the list** button.

### Changed
- The naming tab *Sentence list* is now called **From text** (IDs and/or sentences from your list).
- Old `.xls` files get a clear "save as .xlsx or CSV" message.

## 1.14.0 — 2026-12-23

### Added
- **Upload the text** of a recording in step 1: **Word (.docx)** tables or paragraphs, **CSV/TSV** (e.g. an Airtable
  export) or **TXT**. A column picker guesses the **ID**, **sentence** and **language** columns and shows a preview.
  With IDs, clips are named with them. Pasting *ID ⇥ sentence* works too.
- **Cut to match text:** with text loaded, Auto-slice cuts exactly one clip per sentence, using each sentence's
  length to pick the right pauses (`SAT.audio.alignToText`). On hard simulated recordings (short pauses between
  sentences, comma pauses) it got ~33/40 right versus ~14/40 by pauses alone, and the same 40/40 on normal ones.
  Uncertain cuts are marked *check*.
- **Side-by-side review:** each clip is listed with its ID **and sentence**; the clip editor shows the sentence;
  labels *Longer than its text* / *Shorter than its text*; a ✓ per clip, **Looks right — next clip** (Enter), and
  *n of m checked*. Step 3 is done when all clips are checked.
- `metadata.csv` always has the sentence next to each file when there is text.
- `js/textfile.js`, a deflate-capable ZIP reader, `tests/text.test.js` (22 checks, with real Word files), and text-guided
  cases in `npm run test:slicer`.

## 1.13.0 — 2026-12-23

### Changed — a friendlier, arranged interface
- **Start screen:** a greeting and *What would you like to do?* with three clear choices (Cut a long recording,
  Name a folder of clips, Continue from another device), then **My work**. The empty *Clip names* and *Clips* panels
  are no longer shown before anything is open.
- **Open work is arranged as four steps**, with a step bar showing what is done:
  **1 Names → 2 Cut → 3 Check → 4 Finish**. Tap a step to jump to it; on phones the bar stays in view.
  - *Clip names* is now step 1, above the waveform, and folds into a one-line summary once it is set up (**Change** opens it).
  - The file bar is at the top: **‹ My work** (back, work stays saved), the name, saved status and folder, and a
    **⋯** menu (Replace recording, Save project file, Output settings, Help). This replaces four header buttons.
  - **Play / Mark start / Mark end** sit right under the waveform; the editing tools come after. The hint is one
    short line, and more tips are in the Guide.
  - *Check the clips* (step 3) and *Finish* (step 4) are labelled.
- **Sort & convert:** numbered steps (1 Add files, 2 Label & rename, 3 Check & export) and its own naming control
  (ID sequence / sentence list), instead of depending on the Cut & name page.

### Fixed
- A style rule meant to hide *Clear all* could also hide other buttons next to an empty count.
- Long file names in the top bar now shorten with "…" instead of running off the screen.

## 1.12.0 — 2026-12-23

### Added
- **My work** with **folders inside folders** (as deep as you like) to keep lots of recordings tidy:
  - **New folder**, plus a path bar (*My work › Animals and Livestock › Batch 1*) to go back up.
  - New work is saved in the folder you have open, and the editor shows where.
  - A **⋯** menu on every recording and folder: Rename…, Move to folder… (a folder tree, with "New folder here"),
    Save project file, Delete (a folder is deleted with everything inside it, after confirming).
  - Laptops: drag recordings or folders onto a folder (or onto the path bar) to move them.
  - **Search all folders**, sort by **Most recent / Name A–Z**, folder contents counts (*2 folders · 14 recordings*);
    the open folder is remembered.
  - Recordings can be renamed in My work without breaking "open the same file again continues it".
- Project files keep the name given in My work.
- `tests/library.test.js` (17 checks, including the database upgrade), in `npm test`.

### Changed
- The device database is now version 2 (adds folders). Saved work from earlier versions is kept and appears at the top level.
- *Continue where you left off* is now *My work*; Delete and Save project file moved into the ⋯ menu. Long lists
  scroll inside the panel.
- Moving between folders and searching re-use what is loaded (fast with hundreds of recordings).

## 1.11.0 — 2026-11-23

### Added
- **Move work between devices** with a project file (`.slangaudio`). It holds the audio and all the work on it: clips,
  names, sentence list, ID sequence and output settings.
  - *Save project file* (above the waveform, or from the start-screen list) → **Share…** (phones: WhatsApp, Drive,
    email…) or **Download**.
  - *Open project file* on the start screen (or drop the file on the page) → continue where you stopped; the work is
    then saved on that device too.
  - Replacing an older copy on the other device is confirmed first.
  - Clear messages for wrong, damaged or newer-version files.
- `js/projectfile.js`, a ZIP reader in `js/zip.js`, and `tests/projectfile.test.js` (two simulated devices).

## 1.10.0 — 2026-11-16

### Added
- **Automatic quality checks** for every clip: *Distorted*, *No speech*, *(Very) noisy*, *(Very) quiet*,
  *Cut off at start/end*, *(Very) short*, *Long*. Red = probably unusable, amber = worth a listen.
  - Coloured labels in the clip list.
  - A summary (e.g. *280 good · 18 to check · 2 problems*).
  - An **Only clips that need attention** filter; Previous/Next then jump between those clips.
  - In the clip editor: what was found, the measurements and what to do.
- Export warns about clips with problems. `metadata.csv` gets `quality`, `quality_issues`, `voice_db` and
  `voice_above_background_db`.
- The same labels on the Sort & convert page.
- `js/quality.js` (all limits in one place) and `tests/quality.test.js` (each fault is caught; 40 normal sentences
  give no false alarms).

### Fixed
- Laptop sidebar: a tall clip editor could push *Export clips* off the bottom of the screen. The sidebar now scrolls
  when needed, and the export buttons stay pinned at its bottom.
- Clip names could be squeezed to nothing by the labels next to them in a narrow sidebar. Names keep a minimum width,
  and the original file name is shown in the clip editor instead of the sidebar list.

## 1.9.0 — 2026-11-16

### Changed
- **Laptop workspace layout** (screens 1100 px and wider): the Clips panel is a sidebar on the right that stays on
  screen, so the waveform, the selected clip and the clip list are visible together. Content uses more of wide screens,
  and the waveform is taller (up to 320 px).
- **Mouse wheel / trackpad:** Ctrl + scroll or trackpad pinch zooms; sideways or Shift + scroll moves; plain scrolling
  scrolls the page (it used to zoom and "trap" the page scroll).
- *Clear all* moved next to the clip count; *Send to Airtable* and *Export clips* sit side by side.
- A *Keyboard shortcuts* link under the waveform (laptops).

### Fixed
- Dragging a clip edge with the mouse was slow with many clips (~55–60 ms per movement with 300 clips); now ~17 ms.

## 1.8.0 — 2026-11-16

### Added
- **Save and continue later.** Recordings (and folders of clips) and all the work on them are saved on the device
  automatically, in the browser's database. The start screen has **Continue where you left off** (with how much space is
  used), and opening the same file again continues it. The editor shows *Saved on this device*.
- **Editing toolbar:** Undo/Redo (200 steps), Split at the playhead, Join with next clip, Previous/Next clip, zoom in/out,
  zoom to clip, show all, playback speed (0.5–1.5×) and Loop.
- **Overview strip** of the whole recording under the waveform: tap or drag to jump around long recordings.
- **Touch gestures:** pinch to zoom, one-finger scrolling of the waveform.
- **Hear start / Hear end** in the clip editor, to check a cut quickly.
- **Echo (room sound) reduction** in Output settings → Clean-up (Gentle / Medium / Strong).
- **Original / Cleaned** switch on each clip to compare the clean-up.
- New keyboard shortcuts: X split, J join, Ctrl+Z / Ctrl+Shift+Z, + / −, Z, F, L, Shift+N.
- `tests/editor.test.js` (29 checks), now part of `npm test`; shared test helpers in `tests/helpers.js`.

### Changed
- The scroll bar under the waveform is replaced by the overview strip; the closest zoom is now 0.5 s.
- On touch screens, dragging on empty waveform space scrolls instead of creating a clip (use Mark start/end or Split).

### Fixed
- The save indicator now switches to *Saving…* as soon as something changes, and work is saved at once when the page is
  closed or hidden. Before, an edit made just before closing could be lost.

## 1.7.0 — 2026-11-15

### Added
- **Auto-slice**, shown under the waveform as soon as a recording opens. One button cuts the recording into one clip per sentence.
  - **Expected clips**: aim for an exact number (defaults to the number of sentences in the list). On simulated
    speech with 40 sentences, it got 40/40 right in every test recording.
  - Uncertain clips (maybe two sentences, or half of one) are marked **check**.
  - Fine-tune: **Longest clip** (longer clips are cut at their quietest point) and **Slice automatically when a recording opens**.

### Changed
- The old *Split automatically at pauses* panel moved into Auto-slice → *Fine-tune* as *Split with these exact settings*.
- Pause detection keeps soft first and last words (edges stretch while the sound is within 10 dB of the silence level).
- Phone layout: the time display and the *Expected clips* box fit on narrow screens.

## 1.6.0 — 2026-11-08

### Added
- **Send to Airtable works per view.** The view in the pasted link (`viw…`) is detected and, with
  *Only fill rows in this view* (on by default), only rows visible in that view are matched and filled.
  The link box shows what was understood from the link.

### Changed
- The default audio column is now `Audio_File`, the name used in the Slanguage base.

## 1.5.0 — 2026-11-07

### Added
- **"File names" naming mode**: clips keep their file's name (`ANI_6051.wav` → `ANI_6051`). Use it to send a folder of
  already-named files from your laptop to Airtable. The folder header offers **Keep file names** automatically when the
  files look like IDs.
- **Upload the original files unchanged** option in *Send to Airtable* (on by default for folders of WAVs), so
  exported audio isn't processed twice.
- Files in language sub-folders (e.g. `english/`, as in this app's exports) get that language automatically.

### Changed
- Folder clips are ordered by file name, then by folder (previously by full path).
- In ID-sequence and file-name modes, `metadata.csv`'s `text` column holds the pasted sentence, if any.

## 1.4.0 — 2026-11-07

### Added
- **Send to Airtable.** Uploads each clip into the Airtable row whose ID column (e.g. `Sentence_ID`) matches the clip's
  name, using a personal access token. A *Check matches* step reports matches, missing rows and rows that already have
  audio (skip / replace / add another) before anything is uploaded. It handles Airtable's rate limit, and the token is
  remembered only if the user chooses.
- `js/airtable.js` (API wrapper) and simulated-Airtable checks in `npm test`.

## 1.3.0 — 2026-11-07

### Added
- **Name a folder of clips** on the Cut & name page. Choose a folder (computer), select several files (phone), or drag a
  folder onto the page. Each file becomes one clip, numbered in natural file-name order (`rec_2` before `rec_10`)
  and named with the ID sequence or sentence list. The original file name is shown next to each clip and saved in `metadata.csv`.
- **Close** button for an open recording, and **Close folder** for a folder, to return to the start screen.

### Changed
- The start screen offers two clear choices: *Cut a long recording* or *Name a folder of clips*.

### Fixed
- Closing a recording straight after an edit could lose that last edit (saving now happens immediately on close).

## 1.2.0 — 2026-11-07

### Added
- **ID sequence naming.** Under *Clip names*, choose *ID sequence* and type the first sentence ID (e.g. `ANI_6051`).
  Clips are named `ANI_6051`, `ANI_6052`, `ANI_6053`… Leading zeros are kept.
- After an export, a *Continue from the last export* link sets up the next recording's first ID.
- *Sort & convert → Rename in order* uses the ID sequence too (previously only the sentence list).
- In sequence mode, pasted sentences are saved next to each ID in `metadata.csv`.

## 1.1.0 — 2026-11-07

### Changed
- New interface design: neutral colours with a single green accent, line icons instead of emoji, and cleaner panels.
- Output settings moved into a window opened from the summary pill in the top bar (e.g. `WAV · 16 kHz · 16-bit`).
- Empty states: a drop area for the recording, and messages shown when there are no clips or files yet.
- Phone layout: tabs span the full width, the Start/End buttons fit the screen, and settings slide up from the bottom.

### Added
- Drag and drop a recording onto the Cut & name page. "Replace file" button.
- Automated end-to-end test (`npm test`).
- Documentation: `docs/GETTING_STARTED.md` (users) and `docs/MAINTAINER_GUIDE.md` (developers).

### Fixed
- Pressing play on a different clip while one was playing stopped playback instead of switching clips.
- Pressing **N** (next clip) while a clip was playing stopped playback instead of playing the next clip.
- The CSV column picker was visible before any CSV was imported.
- The "Label selected" language menu started on "(none)" instead of the first language.

## 1.0.0 — 2026-11-07

First version.
- Cut & name: open a long recording, split it automatically at pauses or mark clips by hand, and name clips from an Airtable sentence list (paste or CSV).
- Sort & convert: convert many files to WAV and sort them into folders by language (by hand, by file-name keywords, or in alternating order).
- Clean-up: noise reduction, low-rumble filter, silence trimming, volume normalisation, and a preview mode.
- Export: a ZIP of mono WAV files (16/24-bit, 16–48 kHz) plus `metadata.csv`.
- Installable on phones, and works offline.
