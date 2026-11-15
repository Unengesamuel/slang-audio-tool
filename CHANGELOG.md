# Changelog

All notable changes to Slang Audio. Newest first.
When you release, add a section here, bump `version` in `package.json`, and bump the cache name in `sw.js`.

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
