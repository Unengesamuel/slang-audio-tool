# Slang Audio

A web app for preparing **Slanguage** training audio. It runs in the browser on a laptop or phone, and recordings never leave your device.

- **Cut to match the text.** Upload the sentences (Word, CSV or TXT, with IDs); the app cuts one clip per sentence and shows each clip next to its sentence for a quick check.
- **Cut & name.** Slice a long recording into one clip per sentence with **Auto-slice** (tell it how many sentences to expect), or by hand. Each clip is named after a sentence from Airtable.
- **Sort & convert.** Turn a batch of mixed files (e.g. English and Tiv) into WAV files, with one folder per language.
- **Edit comfortably.** Undo/redo, split and join clips, an overview of the whole recording, pinch-zoom on phones, playback speed and loop.
- **Save and continue later.** Everything is saved on the device automatically. Press *Continue* next time.
- **Keep it tidy.** Organise lots of recordings in folders inside folders, with search, rename, move and drag & drop.
- **Move work between devices.** Save a project file on the phone, send it (WhatsApp, Drive…), and open it on the laptop.
- **Check quality.** Every clip is checked for distortion, noise, low volume, cut-off words and odd lengths, with a plain explanation of what to do.
- **Clean up.** Reduce background noise and echo, remove rumble, trim silence and even out the volume.
- **Send to Airtable.** Upload each clip straight into the row with its Sentence_ID.
- **Export.** Get a ZIP of mono WAV files (16 or 24-bit, 16–48 kHz) plus a `metadata.csv` listing each file's sentence and language.

## Start here

| You are… | Read |
|---|---|
| Someone who prepares audio | [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md): how to open the app, install it on your phone, and do each job step by step |
| The developer looking after it | [docs/MAINTAINER_GUIDE.md](docs/MAINTAINER_GUIDE.md): how the code works, testing, publishing updates, and where to change things |
| Checking what changed | [CHANGELOG.md](CHANGELOG.md) |

### Quickest way to try it

Download this repository (**Code → Download ZIP**), unzip it, and double-click **`index.html`**.

### For developers

```bash
npm install && npx playwright install chromium   # once
npm test                                          # end-to-end check
npm start                                         # local server on http://localhost:8080
```

There is no build step and the app has no runtime dependencies. It is plain HTML, CSS and JavaScript.
