# Slang Audio Tool

A simple web app for preparing Slanguage training audio. It works on a **laptop and on a phone**, and everything happens on your own device. Nothing gets uploaded.

## What it does

| Feature | Where |
|---|---|
| Cut a long recording into clips: auto-split on pauses, tap Start/End while listening, or drag on the waveform | **Cut & Name** |
| Name each clip from your Airtable sentences (paste the cells or import the CSV) | **Cut & Name** |
| Convert MP3 / M4A / OGG / WAV → **WAV** (16 or 24-bit, mono, 16k/22.05k/24k/44.1k/48k Hz) | everywhere |
| Sort mixed files (e.g. English + Tiv) into a **folder per language** | **Sort & Convert** |
| Remove background noise and low rumble, trim silence, even out the volume | Settings |
| `metadata.csv` with file → sentence → language for every export | every ZIP |

## Using it

**Option A: put it online (easiest for your phone).** Turn on GitHub Pages:
repo **Settings → Pages → Source: Deploy from a branch → `main` / root**. After a minute
the app is live at `https://<your-username>.github.io/slang-audio-tool/`.
Open that link on your phone and choose **Add to Home Screen**. It then works like an app, even offline.
(GitHub Pages on a *private* repo needs a paid GitHub plan. You can also make the repo public, since it contains no audio.)

**Option B: on a laptop, no internet.** Download the repo and double-click `index.html`.

See the **Help** tab in the app for step-by-step instructions.

## Files

- `index.html`, `css/style.css`: the page
- `js/app.js`: user interface
- `js/audio.js`: decoding, WAV writing, resampling, splitting on pauses, clean-up
- `js/denoise.js`: noise reduction (spectral gating)
- `js/zip.js`, `js/csv.js`: ZIP export and CSV import, with no outside libraries
- `sw.js`, `manifest.webmanifest`, `icons/`: install on phone and work offline

## Limits

- Very long recordings (over about an hour) can use a lot of memory, especially on phones. Lower sample rates use less, or you can split the recording into parts first.
- Telling languages apart is done by **you** (listening and tapping a button), by file-name keywords, or by a repeating order. Automatic language detection doesn't work reliably for Tiv.
