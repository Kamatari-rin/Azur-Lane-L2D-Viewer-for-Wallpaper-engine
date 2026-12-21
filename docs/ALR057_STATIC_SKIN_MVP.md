# ALR-057 JP static skin and voice prototype

## Scope

The first end-to-end slice covers Buli (`groupId` 10000), Dewey (10102), and Laffey (10117). The generated local manifest contains 18 skins, including 16 ordinary/static skins and two skins marked Live2D in JP game metadata. The viewer shows the original full painting for each prepared skin, lets the user switch skins on the ship page, displays available Japanese line text, and plays the matching local OGG file. Existing Live2D card activation and animation controls are unchanged. The Dock layout remains Compact at ten columns on the 2560×1440 CSS target.

## Confirmed sources and joins

- JP skin identity, group membership, skin name, painting key, and Live2D animation metadata come from `AzurLaneTools/AzurLaneData` at commit `4cca5c2437007b62d30a6235fcfc0c0203231378`, file `JP/ShareCfg/ship_skin_template.json`. The join is `ship_group` to ship and `id` to skin. The image key is the exact `painting` field.
- JP voice text and cue mapping come from `https://data.nagami.moe/voices/JP/<skinId>.json`. Each record keeps the exact skin ID and cue supplied by that endpoint.
- Full painting files come from `https://azlassets.nagami.moe/JP/painting/<painting>.png`. Voice audio comes from `https://azlassets.nagami.moe/JP/voicelines/<cue>.ogg`. The preparer downloads only the three selected ships and validates complete PNG chunks, CRCs, pixel data, Ogg page boundaries, Vorbis identification, sequence numbers, and checksums before atomic local placement.
- No image or audio request occurs when opening the viewer. Runtime reads the ignored local catalogue and local resources.

## Availability checks

- The pinned JP skin table has 2,716 rows across 1,205 historical or current `ship_group` values.
- Cross-referencing the current 913 unique groups in the local Nagami JP ship metadata yields 2,362 skin rows for 857 groups. Fifty-six current ship groups have no matching row in the pinned skin table. This prototype does not invent rows for them.
- The selected three ships have 18 matching skin rows. All 18 exact painting URLs returned valid PNG files. Their original dimensions range from 670×1024 to 3427×2264 pixels. The images total 171,565,705 bytes locally.
- The selected skin IDs returned 505 JP voice records backed by 256 unique cue files. These are 505 cue/text records, not 505 distinct audio files. Fifty-four cue paths are referenced by more than one record. All 256 unique files pass local OGG page and checksum validation. Repeated cues remain shared by their exact local cue path.

## Prototype behavior and limits

Dock cards for these three groups show a `Skins` action. It opens a local full-size image view with a skin selector and a list of available JP voice lines. A chosen voice uses the skin ID's exact Nagami cue and the matching local OGG. Missing images use an explicit placeholder. The viewer checks local voice paths when a skin is selected, omits unavailable entries, and reports playback errors. Closing the viewer, returning to Dock, switching skins, or loading a Live2D ship stops playback and clears the audio source.

The importer defaults to the three sample groups and does not download resources for all ships. The source comparison reports 56 unmatched current JP groups. The remainder of the full skin and voice resource preparation is outside this prototype. Although two sample skin rows have a Live2D flag in JP metadata, this new selector still displays their full painting illustration. The existing Dock card continues to launch the installed Live2D model. This prototype does not connect its skin selector to the interactive model.

## Verification

- Python suite: 46 tests passed, including exact group/skin/painting joins, source-derived voice paths, complete media validation, and missing-file handling.
- Node suite: 22 tests passed, including keyboard activation of parent cards and child Skins buttons, local voice availability checks, playback errors, and audio cleanup on close and skin changes.
- JavaScript and Python syntax checks passed. `git diff --check` passed.
- Interactive Edge check at 2560×1440 CSS px and DPR 1.5 rendered 913 Dock cards in ten Compact columns. Buli, Dewey, and Laffey opened their local viewers, switched among skins, loaded exact painting dimensions, and played local OGG audio. Closing while audio played paused and cleared the audio source. Browser requests stayed on localhost. The Skins button cleared the class icon region. Screenshot review confirmed the three Japanese images and viewer layout. Laffey's existing Live2D card was not successfully verified in this Edge pass.
- Local preparation produced 3 ships, 18 skins, 18 fully validated images, 505 voice records, and 256 unique fully validated voice files. Image and audio resources remain under ignored `assets/` paths.
