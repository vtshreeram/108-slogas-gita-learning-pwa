# Verse audio audit

What was checked, what was wrong, and how it was fixed. Re-run the checks after adding or replacing files in `public/audio/`.

## How every recording was checked

1. **Present and playable:** every verse in `src/data/verse-index.json` has `public/audio/<reference>.mp3` and decodes with ffmpeg without errors.
2. **Not silent:** mean loudness and long gaps of silence (`volumedetect`, `silencedetect`).
3. **Not a copy:** no two verses share an identical file (a unit test now enforces this).
4. **The right verse:** speech recognition (faster-whisper, `base` model, Sanskrit) transcribed every recording. Each transcript was compared with the transliteration of all 657 verses (overlap of 4-letter groups after folding spellings such as sh/ś, w/v). A recording passes when its own verse is the best match. The few that came back empty or in another script were transcribed again with the `small` model and checked by hand.

## What was wrong (December 2026)

| Verses | Problem | Fix |
|---|---|---|
| 13.30 | Identical to 13.26 (the 13.26 recitation), since the audio was first added. | File removed; the player says "No recording for this verse yet". |
| 1.39-1.45 | Each file held the verse before it (1.40's file was 1.39, and so on). | Files moved down one number. |
| 1.46 | Held 1.45; this app's 1.46 (*evam uktvārjunaḥ saṅkhye*) had no recording. | File removed; the player says "No recording for this verse yet". |
| 1.20-1.37-38 | Each file was half a verse off: it began with the second half of the verse before, or ended without its last line. | Rebuilt from the same recordings by `scripts/rebuild-chapter-1-audio.py`. |

**Cause:** the chapter 1 videos follow the 47-verse numbering. This app uses the 46-verse numbering of *Bhagavad-gītā As It Is*. The two agree up to 1.19. From 1.20 on, each verse in the other numbering starts half a verse later, until 1.40 (theirs) = 1.39 (ours). Ranges such as 1.32-35 were joined from the wrong pieces as a result.

All other recordings were checked and match their verse, including 15.15 and 10.12-13. 15.15 is short because it is recited once, without the line-by-line practice; 10.12-13 contains both verses.

## The rebuilt chapter 1 files

Each source recording is a full recitation followed by line-by-line practice. The script cuts each recording into those parts and, where needed, into half-verses (cut points found by speech recognition and snapped to the quietest moment nearby). It then plays a verse's full recitation pieces in order, followed by its practice pieces, and encodes the result like the rest of `public/audio` (32 kbps mono, 22.05 kHz). The rebuilt files were checked again with speech recognition: each now matches its own verse first. None of the 108 is in chapter 1 after 1.1, so line timings (`src/data/line-cues.json`) are unaffected. Copies a learner saved for offline use before the fix are replaced in the background once the app is open online: their size no longer matches `src/data/audio-sizes.json`. Saved copies of 1.46 and 13.30 are deleted.

## Adding the two missing recordings

`src/data/verses-without-audio.json` lists 1.46 and 13.30. The player shows "No recording for this verse yet" for them, and the "All 657" offline pack leaves them out.

To add one:

1. Find a per-verse recitation of the verse:
   - 1.46 (*sañjaya uvāca, evam uktvārjunaḥ saṅkhye…*) is **1.47** in the 47-verse numbering.
   - 13.30 (*prakṛtyaiva ca karmāṇi…*). Ideally use the same channel as the other files.
2. Add its link to `requested-youtube-links-all.txt`, replacing the `# 1.46` or `# 13.30` comment line. Then run `npm run audio:fetch:all` on a computer that can reach YouTube.
3. Listen to the new file, remove the reference from `src/data/verses-without-audio.json`, and run `node scripts/build-audio-sizes.mjs`. Then run `npm run test`; it fails if the list and `public/audio/` disagree.
