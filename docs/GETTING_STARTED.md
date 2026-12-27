# Getting started

This guide is for **people who use the app** to prepare audio. You don't need any programming knowledge.

There are two ways to run Slang Audio. Pick the one that suits you, or set up both.

| | Way A: Online link | Way B: Files on your laptop |
|---|---|---|
| Works on phone | Yes | No |
| Works on laptop | Yes | Yes |
| Needs internet | Only the first time | Only to download it |
| Setup time | ~5 minutes, once | ~2 minutes |

---

## Way A: Put it online with GitHub Pages (recommended)

You do this **once**. After that, anyone on the team can open the link on a phone or laptop.

1. Go to the repository on GitHub: `https://github.com/unengesamuel/slang-audio-tool`
2. Click **Settings** (the tab with the gear icon, near the top right of the repo page).
3. In the left menu, click **Pages**.
4. Under **Build and deployment → Source**, choose **Deploy from a branch**.
5. Under **Branch**, choose the branch that holds the app (`main` once the work is merged, otherwise `claude/gallant-johnson-jnzlf7`). Leave the folder as **/ (root)** and click **Save**.
6. Wait 1–2 minutes and refresh the page. A box appears at the top saying
   **"Your site is live at https://unengesamuel.github.io/slang-audio-tool/"**.
7. Open that link. That's the app.

> **If the Pages option says you need to upgrade:** GitHub Pages is free only for **public** repositories.
> Either make the repo public (**Settings → General → Danger Zone → Change visibility**; the repo contains only the app, never your recordings) or use Way B.

### Moving from another address (e.g. Netlify)

Saved work in **My work** lives in the browser **for one web address**. On the new GitHub Pages link, *My work*
starts empty. Your work is still there at the old address. To bring it all over at once:

1. On the **old** address, in **My work**, press **Back up everything**. One file downloads
   (`slang-audio-backup-<date>.slangbackup`), holding every recording with its clips, text, notes, ✓ checks and
   problem labels, plus your folders, the *done* ticks, the *To record again* and *Clips to fix* lists and your
   settings. It is about the size of all your audio together.
2. On the **new** link, in **My work**, press **Restore from backup** and pick that file.

Do this on **each device** you used (phone and laptop each keep their own *My work*). Nothing is deleted when
you restore, and restoring the same backup twice doesn't make copies. The Airtable token is never put in a backup:
type it again on the new site. Also send your team the new link.

**Back up everything** is also a good habit now and then: if the phone is lost or the browser's data is cleared, the
backup file brings everything back.

If the old address was on Netlify, stop it from rebuilding (every update there costs credits): Netlify → your
project → **Project configuration → Build & deploy → Continuous deployment → Build settings → Configure → Stop
builds**.

### Install it on your phone

1. Open the link from step 6 on your phone.
2. **Android (Chrome):** tap the **⋮** menu → **Add to Home screen** (or **Install app**).
   **iPhone (Safari):** tap the **Share** button → **Add to Home Screen**.
3. A "Slang Audio" icon appears on your home screen. It opens full-screen like a normal app and keeps working without internet.

### Getting updates

When the code on GitHub changes, the website updates by itself within a few minutes. On your phone, close the app and open it again (sometimes twice) to get the new version.

---

## Way B: Run it from files on your laptop

1. On the GitHub repo page, switch to the branch with the app (the branch dropdown near the top left).
2. Click the green **Code** button → **Download ZIP**.
3. Unzip the downloaded file (right-click → **Extract All** on Windows, or double-click on Mac).
4. Open the unzipped folder and **double-click `index.html`**. It opens in your web browser and is ready to use.

Tip: drag `index.html` to your bookmarks bar so you can open it again quickly. Chrome, Edge and Firefox all work. Safari works too.

---

## How the app is arranged

- **The start screen** asks *What would you like to do?* and offers three choices: **Cut a long recording**,
  **Name a folder of clips**, and **Continue from another device**. Below them is **My work**: everything you have
  saved, in folders.
- **When a recording (or folder of clips) is open**, the top bar shows its name, whether it is saved and where, a
  **‹ My work** button to go back (your work stays saved), and a **⋯** menu (*Replace recording*, *Save project file*,
  *Output settings*, *Help*).
- Under it, the **step bar** shows the four steps and what is done:
  **1 Names → 2 Cut → 3 Check → 4 Finish**. Tap a step to jump to it.
  1. **Clip names:** how clips are named (sentence list, ID sequence or file names). Once it is set up, it folds into
     one line, e.g. *ID sequence from ANI_6051 · language: tiv*. Press **Change** to open it again.
  2. **Cut:** the waveform with **Play / Mark start / Mark end** right under it, then the editing tools and **Auto-slice**.
  3. **Check the clips:** the clip list with quality labels (on a laptop it stays on the right side).
  4. **Finish:** **Export clips** or **Send to Airtable**.

## Cutting a recording to match its text (recommended)

> The text in step 1 belongs to **one recording**. A new recording (or folder of clips) starts with an empty box; the
> text you upload or paste is saved with that recording and comes back when you open it again from **My work**.

If you have the text of the recording (the sentences, with or without their IDs), let the app use it:

1. Open the recording (**Choose recording**).
2. In step **1 Clip names**, press **Upload text (Excel, Word, CSV, TXT)** and pick the file:
   - **Excel (.xlsx)**: pick the **sheet** (if there are several) and the columns, e.g. **A · Sentence_ID** and
     **B · English**. Old `.xls` files must first be saved as `.xlsx` (or CSV) in Excel.
   - **Word (.docx)**: a table (e.g. *Sentence_ID | English*) or one sentence per paragraph. Old `.doc` files must
     first be saved as `.docx` in Word.
   - **CSV / TSV**: e.g. *Download CSV* from Airtable.
   - **TXT**: one sentence per line.

   For a table, the app guesses which column is the **ID**, the **sentence** and (optionally) the **language**, and
   shows the first rows so you can check. Only have IDs? Choose **(none — IDs only)** as the sentence column: the
   clips are then named with the IDs. Change a column if needed, then press **Use these columns**. You can also
   paste instead: one sentence per line, or *ID ⇥ sentence* (copied from Airtable).
3. In step **2 Cut**, the button now says **Cut to match text**. Press it. The app cuts the recording into exactly one clip per sentence, choosing the pauses that best fit **how long each sentence is**. This gets it right much
   more often than pauses alone when the speaker pauses briefly between sentences or mid-sentence.
4. In step **3 Check**, every clip is shown **next to its sentence** (and its ID). Go through them:
   - press ▶ to listen (or select the clip), compare with the sentence, and fix the edges if needed;
   - press **Looks right — next clip** (or **Enter** on a laptop) to tick it ✓ and jump to the next one;
   - clips the app is unsure about are marked **check**. A clip whose length doesn't fit its sentence is labelled
     **Longer than its text** (probably two sentences, or a late end) or **Shorter than its text** (probably cut too
     early). Start with those.
   - The summary shows *12 of 48 checked*. Tap a ✓ again to undo it.
   - **Expand** (top of *Check the clips*) shows the list across the whole page: the clip you are fixing on the left,
     and every clip as one wide row: *number · ▶ · ID · sentence · labels · length · ✓*. Much easier for going
     through many clips on a laptop. **Side panel** puts it back. The app remembers your choice.
   - **Fixing one clip re-fits the rest, but only when it matters.** When you change where a clip *ends* (drag the
     edge, type the time, ±, or *Set to playhead*) and that **cuts off real speech** (more than about 0.7 s of
     talking) or **stretches the clip into the next one**, the clips after it are cut to their sentences again.
     They start after a small gap following your new end, never touching it. So if one clip swallowed the next
     sentence, fixing it puts the following clips back in line.
   - **Small trims leave the rest alone.** Pulling an end back a little (a breath, a tail, a click) or out into the
     silence doesn't move any other clip.
   - The message after a re-fit has a **Keep them where they were** button: it puts the next clips back and keeps
     your own edit. Clips you have ticked ✓ or adjusted yourself are never moved (re-fitting stops at the next one).
     One **Undo** puts everything back. Turn re-fitting off completely with **Re-fit the next clips when I fix an
     end** under *Looks right — next clip*.
     Tip: work from the top down and fix the first clip that is wrong. Usually the rest follow.
     **Split** and **Join next** do the same: split a clip that holds two sentences, and the first part keeps its
     sentence while the clips after it are re-fitted from the cut; join two pieces of one sentence, and the clips
     after it are re-fitted with one clip more. If the number of clips and sentences ever stops matching (e.g. you
     added a clip by hand), a yellow note under *Looks right* tells you, because re-fitting is off until they match.
   - **A sentence said twice (or a cough, chatter):** select the clip with the extra take and press the 🗑 delete
     button (or **Delete**). The audio is dropped but **no sentence is lost**: the clips after it are re-fitted, so
     every sentence keeps its clip. Ticked ✓ and hand-fixed clips stay put. If one clip holds both takes, first
     fix its end (or **Split** it) so the repeat is a clip of its own, then delete that. Undo brings it back.
   - **A sentence was skipped** (the speaker never said it): select the clip where it goes wrong, i.e. where you hear
     the *next* sentence instead, and press **Not in the recording** under the sentence. The sentence (and its ID) is
     removed from the text, and the clips after it are re-fitted to the remaining sentences. Its ID simply gets no
     audio. Undo brings the sentence back.
   - Every skipped sentence goes to **To record again** (under the clips). It collects them from all your
     recordings, with ID, sentence, recording and date. **Copy list (to send)** copies a ready message for your
     team (paste it into WhatsApp or an email); **Download CSV** saves it as a spreadsheet. Press × on an item once
     it has been recorded. The list stays in this browser until you clear it.
   - **A clip with a problem** (background noise, a wrong word, too quiet, cut off…): select it, open **Report a
     problem** in the clip editor, pick what is wrong, add a note if you like, and press **Add to “Clips to fix”**.
     The clip gets a red *problem* label and goes on the **Clips to fix** list (separate from *To record again*),
     with *Copy list (to send)* and *Download CSV* in the same way. When it's sorted, press **Problem fixed —
     remove** (or × in the list).

### Marking recordings done, and how much audio is left

In **My work**, every recording shows its **length** and the **length of its final clips** (all clips added
up), e.g. *Recording 12:30 → final clips 9:45*. Press the round ✓ in front of a recording to **mark it done** (press
again to undo); you can also press **Mark as done** in the bar at the top while working on it. A line above the
list adds up what you see: *3 of 8 recordings done · Final clips 1:04:12 from 1:35:40 recorded · Done: 27:03 of
final clips*. Folders show how many of their recordings are done.

### Notes about a recording

Press **Notes** in the bar at the top (next to the file name) to write what you think of the recording or what
needs to be done or changed. Notes belong to the whole recording, not to a clip. They are saved with it, shown
under the recording in **My work** (📝), included in project files, and exported as `notes.txt` in the ZIP. When a
recording has notes, the button reads **Notes ✓** and the box opens by itself next time.
   - The waveform and the list stay **in sync**: selecting a clip in the list shows it on the waveform; playing a
     clip (Original or Cleaned) moves the red playhead through it; and while the whole recording plays, the clip
     being spoken is highlighted and the list scrolls along, so you can read its sentence as you listen.
5. Step **4 Finish**: export or send to Airtable. With IDs, the files are named with them (e.g. `ANI_6051.wav`), and
   `metadata.csv` has each sentence next to its file.

> The app does not understand the words (speech recognition for Tiv isn't available). It matches by sentence
> **lengths and pauses**, so listening through the clips (step 3) is still the final check. It just goes much faster.

## Your first job: cutting a long recording

1. Click the **settings pill** at the top right (it says something like `WAV · 16 kHz · 16-bit`).
   Choose the **sample rate** your training needs. If you're not sure, ask whoever trains the model.
   16 kHz is typical for speech recognition, 22.05 kHz for text-to-speech.
2. On the start screen, open the folder in **My work** where it should be saved (optional), then press
   **Choose recording** under *Cut a long recording* (or drag the file onto the page).
3. In step **1 Clip names**, choose how the clips should be named, then press **Done**:
   - **ID sequence** (e.g. `ANI_6051`, `ANI_6052`, `ANI_6053`…): type the **first ID** for this recording. (If your
     list already has its own IDs, the app offers **Use the IDs from the list** — that switches to *From text*.) Each next clip
     counts up by one. Leading zeros are kept, so `ANI_0099` is followed by `ANI_0100`.
     - After you export, a link appears: **Continue from the last export: start at ANI_6064**. Press it before your
       next recording so numbering carries on.
     - Optional: also paste the sentences. They are then saved next to each ID in `metadata.csv`.
   - **From text** (called *Sentence list* before): paste the sentences (or IDs, or *ID ⇥ sentence*) from Airtable, one per line, **in the order they are spoken**.
     - In Airtable, click the first cell of the sentence column, Shift-click the last one, copy, and paste here.
     - Or in Airtable use **Download CSV**, then click **Import Airtable CSV** here and pick the column.
4. Make the clips, either way:
   - **Automatic (recommended):** use the **Auto-slice** bar under the waveform.
     - Type how many sentences the recording holds in **Expected clips** (e.g. `48`), then press **Auto-slice**.
       The slicer tries different settings until it gets exactly that many clips, one per sentence.
       With a sentence list it uses the number of sentences automatically.
     - Leave **Expected clips** empty to let it decide on its own.
     - Clips the slicer is unsure about (maybe two sentences, or half of one) are marked **check**. Listen to those
       first. The mark goes away when you adjust the clip's start or end.
     - **Fine-tune** has extra options: **Longest clip** (anything longer is cut at its quietest point),
       **Slice automatically when a recording opens**, and the exact silence level and pause length if you want to set
       them yourself.
   - **By hand:** press play, press **Mark start** when a sentence begins and **Mark end** when it ends. Repeat.
5. Check the clips. With a sentence list, the count at the top of **Clips** must match, e.g. `48 clips / 48 sentences`.
   With an ID sequence, check the last clip has the ID you expect (e.g. if the recording covers ANI_6051 to ANI_6098,
   there should be 48 clips). If the numbers are off, some sentences were merged or split. Click the clips to listen
   and fix them (see *Fixing clips* below).
6. Click **Export clips**. A ZIP file downloads containing:
   - `tiv/Good morning.wav`, `english/...` (one folder per language, if that setting is on)
   - `metadata.csv`: a table of every file, its sentence, language and length. This is handy for importing back into Airtable.

### Fixing clips

- **Select** a clip in the list to see its editor.
- **− / +** move the start or end by 0.05 seconds. **Set to playhead** moves it to where you last tapped in the waveform.
- **Hear start / Hear end** play just around the cut (a moment before and after it), so you can check it quickly.
- On the waveform you can **drag a clip's yellow edge** to move it.
- **Delete** a clip that shouldn't be there. The names (or IDs) of the clips after it shift up by one, so they stay in order.
- If you type a name yourself, that clip keeps your name even if the sentence list changes.

### Keeping lots of recordings tidy: folders

**My work** on the start screen works like the folders on a computer, and folders can go inside folders as deep as you
like, e.g. *Animals and Livestock › Batch 1 › Week 3*.

- **New folder** makes a folder inside the folder you are looking at. Tap a folder to open it. The path bar at the
  top (*My work › Animals and Livestock › Batch 1*) takes you back up.
- **New work is saved in the folder you have open.** Open the right folder first, then choose the recording (or
  folder of clips). The editor shows where it is saved, e.g. *in My work › Animals and Livestock › Batch 1*.
- **Rename right in the list:** press the ✏️ pencil next to a recording's or folder's name (or double-click a
  recording's name on a laptop), type the new name and press **Enter**. **Esc** cancels. Renaming a recording doesn't
  change the audio file; the new name also shows at the top while you work on it. Clear the name to go back to the
  file name.
- **⋯** next to a recording or folder:
  - **Rename…**: give a recording a tidier name (it doesn't change the audio file, and opening the same file again
    still finds it);
  - **Move to folder…**: pick a folder from the tree (or make a new one there);
  - **Delete**: a folder is deleted together with everything inside it, after you confirm.
- **On a laptop** you can also drag a recording or folder onto another folder (or onto a part of the path bar) to move it.
- **Search all folders** finds recordings and folders anywhere and shows where each one is. **Most recent / Name A–Z** sorts the list.
- Each folder shows what is inside it, e.g. *2 folders · 14 recordings*.
- The app remembers the folder you were in.

### Moving work to another device (phone ↔ laptop)

1. On the device you are working on, press **⋯** → **Save project file** in the top bar of the open work (or
   **⋯** → **Save project file** in My work).
   This makes one file, e.g. `Business and Trade.slangaudio`. It holds the audio **and** all your work on it: clips,
   names, sentence list, ID sequence and output settings. It is about the size of the recording (20–40 MB for 20 minutes).
2. Get the file to the other device:
   - on a phone, press **Share…** and choose WhatsApp, Google Drive, email, Nearby Share…;
   - otherwise press **Download** and send it any way you like (WhatsApp, email, Drive, USB cable).
3. On the other device, open Slang Audio and press **Open project file** at the bottom of the start screen (on a
   computer you can also drag the file onto the page). You continue exactly where you stopped, and from then on the
   work is saved on that device too.

Good to know:
- The two devices do **not** stay in sync by themselves. Send a new project file each time you switch.
- If the other device already has an older copy of the same recording, it asks whether to replace it with the
  work in the file (OK) or keep its own copy (Cancel). A replaced copy keeps its folder and name in My work; a new
  one goes in the folder you have open.
- Opening a project file also takes over its sentence list, ID sequence and output settings, so the clips come out
  exactly the same on both devices.
- Nothing is uploaded by the app. The file only goes where you send it.

### Quality checks

Every clip is checked automatically as soon as it exists, and again whenever you change its start or end.
Clips with something wrong get a coloured label in the list:

| Label | Means | What to do |
|---|---|---|
| **Distorted** (red) | The recording was too loud and the sound is flattened. | Cannot be repaired: record it again, a little further from the microphone. |
| **No speech** (red) | Mostly silence or background. | Delete it, or move its edges onto the sentence. |
| **Very noisy** / **Noisy** | The voice is not clearly louder than the background. | Try *Reduce background noise*, or record somewhere quieter. |
| **Very quiet** / **Quiet** | The voice is far below a normal level. | It is turned up on export, but the background too: closer to the microphone is better. |
| **Cut off at start / end** (amber) | Sound is still loud at the very edge, so a word may be cut. | Use *Hear start* / *Hear end* and move the edge a little. |
| **Very short** / **Short** / **Long** | Much shorter or longer than the other clips. | Maybe half a sentence (join) or two sentences (split). |

Red = probably not usable as it is. Amber = worth a listen.

- The line at the top of the Clips panel counts them, e.g. *280 good · 18 to check · 2 problems*.
- Switch on **Only clips that need attention** to see just those. **Previous / Next** (or **N**) then jump from one to the next.
- Select a clip to see what was found, the measurements, and what to do.
- When you export, the app warns you if any clips have red labels.
- `metadata.csv` gets the columns `quality`, `quality_issues`, `voice_db` and `voice_above_background_db`, so you can
  also filter in a spreadsheet or in Airtable.
- The same labels appear on the **Sort & convert** page.

### The editing toolbar

Under the waveform there is a strip showing the **whole recording**: the clips are marked on it, and a white frame
shows the part you are looking at. Tap or drag on the strip to jump around a long recording.

| Button | What it does |
|---|---|
| **Undo / Redo** | Take back the last change (delete, split, join, moved edge, auto-slice, renamed clip…), or redo it. Up to 200 steps. |
| **Split** | Cuts the clip under the playhead in two at the playhead. Tap the waveform where the cut should go, then press Split. |
| **Join next** | Joins the selected clip with the clip after it (for a sentence that was cut in half). |
| **Previous / Next** | Selects and plays the previous or next clip. Good for listening through all clips quickly. |
| **− / +** | Zoom out / in. |
| **Clip** | Zooms to the selected clip. |
| **All** | Shows the whole recording. |
| **1×** | Playback speed (0.5× to 1.5×). Slower helps to find the exact end of a word. |
| **Loop** | Repeats the clip until you press stop. |

**On a phone:** drag the waveform with one finger to scroll, **pinch** with two fingers to zoom, and drag a yellow
edge to adjust a clip.

**On a laptop:** the **Clips** panel sits on the right and stays on screen, so the waveform, the selected clip and the
clip list are all visible together.
- Drag across the waveform to make a new clip.
- Hold **Ctrl** and scroll (or pinch the trackpad) to zoom.
- Scroll sideways, or hold **Shift** and scroll, to move along the recording.
- Plain up/down scrolling scrolls the page as usual.
- Keyboard shortcuts make the work much faster. See the **Guide** tab, or the *Keyboard shortcuts* link under the waveform.

### Saving your work and continuing later

You don't need to do anything: **everything is saved on your device automatically** as you work. That includes the
recording itself, all clips, their names, the zoom and where you were. The editor shows *Saved on this device* next to the time.

- Close the website whenever you like. Next time, the start screen shows **My work**. Press **Continue** next to a
  recording and you are back where you stopped, without choosing the file again.
- Opening the same file again also continues the saved work, wherever it is filed.
- Folders of clips are saved too.
- To delete saved work you no longer need, press **⋯** next to it → **Delete**. Your original file is not affected.
  Recordings take up space on the device (My work shows how much).
- Saved work is kept in **this browser on this device**. To continue on another device, use a project file (next section).
- If the browser cannot keep a copy (for example, the phone is full), the editor says *Not saved on this device*.
  Clip positions are still remembered, and they come back when you open the same file again.

### Naming a folder of clips that are already cut

Use this when every file already holds **one sentence**, and you just need to name them in ID order and convert them to WAV.

1. Open the folder of clips (see step 2), then in step **1 Clip names** choose **ID sequence** and type the first ID, e.g. `ANI_6051`.
2. On the start screen, under **Name a folder of clips**:
   - **Computer:** press **Choose folder** and pick the folder, or drag the folder onto the page.
   - **Phone:** press **Choose files**, open the folder and select all the clips. Phones can't pick a whole folder.
3. Each file becomes one clip. They are numbered in **file-name order**, the way a person counts: `rec_2` comes before
   `rec_10`. The original file name is shown next to each clip. Check that the order matches your Airtable list.
   - To skip a file, select it and press the bin icon. The IDs after it move up by one.
   - To give one clip a different ID, select it and type in **Name**.
4. Press **Export clips**. The ZIP contains `ANI_6051.wav`, `ANI_6052.wav`… plus `metadata.csv`, which lists the
   original file name next to each ID. Then use **Continue from the last export** to carry on with the next folder.
5. Press **‹ My work** at the top to go back to the start screen (the work stays saved).

> Your original files are never changed or deleted. The app only reads them and makes renamed WAV copies in the ZIP.

### Sending a folder from your laptop to Airtable

Use this when you already have a folder of files named with IDs (`ANI_6051.wav`, `ANI_6052.wav`, …), for example
an export from this app that you unzipped, or files your team named.

1. On **Cut & name**, press **Choose folder** and pick the folder. You can also drag the folder onto the page.
   Sub-folders are included.
2. The app notices the files are already named like IDs and shows **Keep file names** at the top. Press it.
   (Or choose **File names** under *Clip names* yourself.) Each clip now keeps its file's name.
   - Files inside a language sub-folder (`english/`, `tiv/`) get that language automatically.
3. Press **Send to Airtable**, then **Check matches**, then **Upload**, as described in the next section.
   - **Upload the original files unchanged** is switched on automatically when every file is a WAV.
     The files go to Airtable exactly as they are, with no second round of clean-up. Switch it off to convert them with
     your output settings first (e.g. MP3 → WAV).

### Sending clips straight into Airtable

Instead of dragging files into Airtable one by one, the app can put each clip into its row for you. It matches the
clip's name (`ANI_6051`) to the **Sentence_ID** column.

**One-time setup:**

1. **Make an Attachment column** in your Airtable table for the audio, e.g. called `Audio_File`
   (column menu → **Edit field** → type **Attachment**). Skip this if you already have one.
2. **Create a personal access token**, which lets the app write to your base:
   - Go to **airtable.com/create/tokens** → **Create token**.
   - Name: `Slang Audio`.
   - Scopes: add **`data.records:read`** and **`data.records:write`**.
   - Access: add **only the base** with your sentences.
   - Press **Create token** and copy it. Airtable shows it only once. Treat it like a password.

**Each time:**

1. Make your clips as usual, named with the **ID sequence**, or open a folder of already-named files (see above).
2. Press **Send to Airtable** (next to *Export clips*).
3. Fill in the window:
   - **Airtable view link:** in Airtable, open the **view** you want to fill (e.g. *Animals and Livestock*,
     *Education*, *Healthcare*) and copy the address from the browser bar
     (it looks like `https://airtable.com/app…/tbl…/viw…`). With **Only fill rows in this view** on (the default), the app
     only looks at, and only uploads into, rows that are visible in that view, including the view's filters.
     To fill another view, open it in Airtable and paste its link instead.
   - **Personal access token:** paste it. Switch on *Remember the token on this device* if this is your own device.
   - **ID column** `Sentence_ID` and **Audio column** `Audio_File`: spelled exactly as in Airtable.
4. Press **Check matches**. Nothing is changed yet. The app reads the table and tells you, for example:
   *"48 of 50 clips match a row. 2 clips have no row with that ID: ANI_7000, ANI_7001."*
5. If some rows already have audio, choose **Skip them** (the default), **Replace audio**, or **Add another**.
6. Press **Upload**. Each clip goes into its row. Keep the page open until it says *Done*.

> **First time:** try it with 2–3 clips and check them in Airtable before sending a whole batch.
> If something goes wrong, the window says why (wrong token, wrong column name, …). Clips that failed are listed.
> Pressing *Upload* again only happens after a new *Check matches*, so nothing is uploaded twice by accident.

Note on views: a view is just a filtered window onto the table. The audio is stored in the row itself, so
it also shows up in every other view that contains that row.

Limits: each file must be under 5 MB. At 16 kHz that is about 2½ minutes per clip, far more than one sentence.
Airtable accepts about 4–5 uploads per second, so 100 clips take roughly half a minute.

### Sorting mixed English / Tiv files

1. Go to **Sort & convert** and click **Choose files** (or **Choose folder** on a laptop).
2. In **Languages**, type the languages in the batch, e.g. `english, tiv`.
3. Label each file by tapping its language button. Press ▶ to listen first. You can also use:
   - **Detect from file names**: for names like `hello_en.mp3` or `greet_tiv.mp3`.
   - **Alternate in order**: english, tiv, english, tiv… for recordings made in pairs.
   - **Rename in order**: names the files with the ID sequence (or sentence list) chosen on the Cut & name page.
4. Click **Convert & export**. You get a ZIP with one folder per language, everything converted to WAV.

### Cleaning up noise and echo

Open settings → **Clean-up**:
- **Reduce background noise:** for hiss, fans and traffic. Start with strength **12–18 dB**.
- **Reduce echo (room sound):** for recordings made in an empty or hard room that sound "boomy" or far away.
  Choose **Gentle** (small room), **Medium**, or **Strong** (large or empty room).
- Then select a clip and switch it between **Original** and **Cleaned** to compare. The clip plays again each time you switch.
- If the voice starts to sound hollow, "underwater" or robotic, lower the strength. Use the lowest setting that sounds clean.
- Clean-up is applied to every exported clip (and to clips sent to Airtable). Your original recording is never changed.
- For a long recording with a steady hum or hiss, you can give the app a better noise sample: mark a short stretch with
  **no talking**, select it, open **Noise sample** → **Use selected clip as noise sample**, then delete that clip.

---

## Questions

**Is my audio uploaded anywhere?** No. Everything happens inside your browser on your device. Even when you use the online link, only the app itself is downloaded. Your recordings never leave your device.

**Will I lose my work if I close the page?** No. The recording and all the work on it are saved on the device as you
work. Press **Continue** on the start screen next time (see *Saving your work and continuing later*). If you clear the
browser's data (history, cookies and site data), the saved work is deleted too, so export clips you want to keep.

**My phone struggles with a very long recording.** Phones have less memory. Use a lower sample rate (16 kHz uses the least memory), or ask the team to send recordings in parts of about 30 minutes.

**A file won't open.** Try converting it to MP3 or WAV first. Most browsers can't open formats like `.wma` or `.amr`.

**Something is broken.** Tell the maintainer what you clicked, what you expected, and what happened, and include a screenshot. See [MAINTAINER_GUIDE.md](MAINTAINER_GUIDE.md).
