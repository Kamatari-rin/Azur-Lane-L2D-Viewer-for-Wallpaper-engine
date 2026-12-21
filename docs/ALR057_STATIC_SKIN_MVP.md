# ALR-057 unified JP skin and voice viewer

## Scope

The end-to-end slice covers Buli (`groupId` 10000), Dewey (10102), and Laffey (10117). The local manifest contains 18 skins, including 16 ordinary skins and two rows marked Live2D by JP game metadata. The existing main Viewer now hosts one scrollable Japanese skin list for prepared ordinary skins and installed Live2D skins. Dock cards open this Viewer directly. Ordinary skins show their local JP full painting, line text, and the associated local voice cues. Installed Live2D skins use the existing model loader, interaction controller, voice handling, and animation list. A JP metadata flag alone does not make a model installed. Compact Dock remains capped at ten columns at the 2560×1440 CSS target.

## Confirmed sources and joins

- JP skin identity, group membership, skin name, painting key, and Live2D animation metadata come from `AzurLaneTools/AzurLaneData` at commit `4cca5c2437007b62d30a6235fcfc0c0203231378`, file `JP/ShareCfg/ship_skin_template.json`. The join is `ship_group` to ship and `id` to skin. The image key is the exact `painting` field.
- JP voice text and cue mapping come from `https://data.nagami.moe/voices/JP/<skinId>.json`. Each record keeps the exact skin ID and cue supplied by that endpoint.
- Full painting files come from `https://azlassets.nagami.moe/JP/painting/<painting>.png`. Voice audio comes from `https://azlassets.nagami.moe/JP/voicelines/<cue>.ogg`. The preparer downloads only the three selected ships and validates complete PNG chunks, CRCs, pixel data, Ogg page boundaries, Vorbis identification, sequence numbers, and checksums before atomic local placement.
- No image or audio request occurs when opening the viewer. Runtime reads the ignored local catalogue and local resources.

## Availability checks

- The pinned JP skin table has 2,716 rows across 1,205 historical or current `ship_group` values.
- Cross-referencing the current 913 unique groups in the local Nagami JP ship metadata yields 2,362 skin rows for 857 groups. Fifty-six current ship groups have no matching row in the pinned skin table. This prototype does not invent rows for them.
- The selected three ships have 18 matching skin rows. All 18 exact painting URLs returned valid PNG files. Their original dimensions range from 670×1024 to 3427×2264 pixels. The images total 171,565,705 bytes locally.
- The selected skin IDs returned 505 JP voice records backed by 256 unique cue files. These are 505 cue/text records, not 505 distinct audio files. Fifty-four cue paths are referenced by more than one record. Preparation retains a voice record only when its local OGG validates. The last three-group preparation reports 480 records and 245 unique cues available across the current local selection. Resource availability can differ as metadata endpoints and local caches change.

## Prototype behavior and limits

Clicking any Dock card opens the existing main Viewer. The scrollable list combines the JP prepared entries with installed model entries, shows Japanese skin names, marks installed Live2D skins, highlights the active entry, and offers a per-ship default action. The localStorage key is `viewerDefaultSkin_<shipId>`. Startup precedence is a valid saved choice, the JP base skin when prepared, then the first prepared skin. Existing `selectedSkin_<shipId>` and `dockPortrait_<shipId>` preferences are left intact. For ships without prepared full skin data, the existing local Dock portrait and an explanatory notice remain available in the Viewer.

Ordinary skin audio uses the existing `playAudioSource` implementation and shared Viewer quote grid. Switching skins and returning to Dock stop playback. Returning to Dock also invalidates pending asynchronous loads and clears the active model scene. Static mode hides model-only controls and Animations. A static painting load failure falls back to the local Dock portrait and informs the user. The Viewer and resources make no runtime requests to external hosts.

The importer defaults to the three sample groups and does not download resources for all ships. The source comparison reports 56 unmatched current JP groups. The remainder of full skin and voice resource preparation is outside this prototype. Two rows have a JP Live2D flag, while only rows with a matching installed catalog entry launch an actual Live2D model. Other prepared JP paintings remain static. No extra image, audio, or animation system was introduced. Zoom and pan for static paintings and Live2D gestures are deferred to ALR-058 as requested in HQ review.

## Verification

- Python suite: 46 tests passed, including exact group/skin/painting joins, source-derived voice paths, complete media validation, and missing-file handling.
- Node suite: 25 tests passed, including unified list rendering, installed-model badges, per-ship defaults, prepared-resource fallback cleanup, and audio and async-scene cleanup on skin changes and Dock return.
- JavaScript and Python syntax checks passed. `git diff --check` passed.
- Interactive Edge check used Microsoft Edge 159 with a CDP viewport of 2560×1440 CSS px and DPR 1.5. It reported `innerWidth=2560`, `innerHeight=1440`, 913 Dock cards, and ten 145.94px columns. Laffey opened the unified Viewer with 12 prepared skins. Ordinary-to-ordinary switching loaded a 759px-wide JP illustration and updated the voice grid from 27 to 28 records. Ordinary-to-Live2D loading produced a model, controller, active ticker, and 14 animation buttons. Live2D-to-ordinary and return to Dock removed the model. Static mode hid Animations. Returning to Dock cleared audio and viewer state. A voice began playing in Edge, a per-ship default was stored as `viewerDefaultSkin_10117=101172`, and reopening Laffey restored that skin.
- A missing optional `assets/bg/zgreen.png` produced a local 404. The checked viewer actions used local resources and made no external requests. A transient Cubism texture release exception was observed during earlier rapid load attempts. Model cleanup now avoids releasing shared textures, and the completed final run verified the model/controller/ticker and animation list after the fix.
- The last three-group local preparation produced 18 skins and 245 unique OGG cues. Prepared art and voice resources remain under ignored `assets/` paths. No game resource files were staged.
