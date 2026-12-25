# ALR-097 voice gap triage and targeted recovery

## ALR-096 P2 corrections

Voice index paths are now read only when Dock `folder` is a safe single directory name. `spine-painting/<prefab>` is explicitly classified as not applicable to Cubism `voice-index.json`; its nested folder is never joined to `assets/` as a voice package. The report distinguishes 455 unique Dock folder strings from per-Skin index status. The current snapshot has 241 valid folders, 8 absent indexes, 206 SpinePainting folders where a voice index does not apply, and no invalid package folders. At the Skin row level there are 241 valid, 8 missing, 215 not applicable, and 2,075 with no Dock package folder.

Static fallback results now expose catalog declaration and filesystem confirmation separately. A present file with `available=false` or no availability declaration is visible as a catalog mismatch. Runtime eligibility still requires the Viewer catalog to mark the row available. Synthetic tests cover unknown/unavailable declarations with files present, missing files, unsafe paths, shared physical folders and repeated report determinism.

## Triage and before/after

ALR-096 reported 87 Skins with no confirmed voice source and 20 with unknown coverage. The unknown group comprised 7 package-less rows and 13 SpinePainting rows where a Cubism voice index does not apply. Nine of those routing identities had exact Static cue metadata and missing audio files. Six underlying Static source Skin rows supplied 188 unique OGG cue mappings.

The updated route audit shows 87 identities with no voice records or usable package-index routes. Eleven Spine-only identities remain without Static voice records or an applicable package index. The nine affected route identities now have verified Static WAV routes. The final audit classifies 87 as no confirmed voice source and 11 as Spine package with Static voice coverage unverified, for 98 total Skin identities without a verified runtime voice route. Compared with ALR-096, nine route gaps were resolved and the unknown group decreased from 20 to 11. No indexed package OGG failures were found.

## MuMu extraction evidence

MuMu instance 0 had Azur Lane JP package `com.YoStarJP.AzurLane` installed. Existing ALR-067 recovery code and ALR-067 documentation establish the audio path: read `hashes-cv.csv`, verify exact `.b` source bank size and MD5, inspect cue names with vgmstream, decode only the selected stream, and verify PCM parameters and nonzero output. `C:\Projects\vgmstream\Extract-ACB.ps1` itself exports every stream and was not used. `tools/inspect_voice.py` is a bounded, read-only parser for selected ACB/AFS2/HCA metadata. UnityPy workflows in ALR-060/072 target UnityFS AssetBundles with Cubism/Spine assets and are not used for `.b` sound banks.

Only 18 voice banks named by the missing catalog cues were pulled from the already-installed MuMu instance. Their total source size was 31,800,640 bytes. Every pulled source matched the installed `hashes-cv.csv` size and MD5. vgmstream `r2168-73-gcd98dc33` found a unique exact stream name for all 188 requested cues. All 188 PCM16 WAVs matched stream channel count, sample rate and sample count, and contained nonzero PCM. Those cues repaired nine Skin route identities using six source catalog Skin rows. No original game file was modified. The banks and WAVs remain under ignored local `assets/` paths. The ignored `reports/voice-recovery-manifest.json` records relative source/destination paths, hashes, stream indexes and cue results.

The local Static catalog now points those 188 records to verified WAV files and marks them available with `status=mumu`, SHA-256 and source-bank metadata. The Viewer already accepts local WAV voice paths. Edge `file://` smoke played an extracted `cv-10720/detail.wav` route to `currentTime > 0`, `readyState=4`, `paused=false`, and no `audio.error`. Existing unaffected OGG routes and the 40407/404071 route also passed. This verifies decode/play progression, not a human listening judgment on the owner's output device.

## Remaining gaps

The 87 no-source Skin identities have no usable Static voice rows and no valid package-index route in the inspected local catalogs. The 11 remaining Spine-only rows have no Static JP voice records. The ALR-096/ALR-097 local catalogs do not provide exact action-to-cue metadata for these cases. Although the installed game manifest can enumerate banks, assigning unnamed bank streams to a Ship/Skin/action without confirmed cue metadata would be ambiguous. No audio was fabricated or mapped by stream order. Existing installed data did not expose a verified mapping for these remaining identities through the supported targeted workflow.

## Reproducible commands

`npm run audit:resources` refreshes ignored resource and voice-routing JSON/Markdown reports. To recover an audited set of missing local cues from an already-running MuMu instance, run `python tools/recover_local_voice_gaps.py --adb-path <mumu-adb> --serial <device-serial> --vgmstream <vgmstream-cli>`. The command derives exact missing cues from the latest local voice report, pulls only their banks, validates manifest hashes and exact stream names, and updates only the local Static catalog and ignored audio files.
