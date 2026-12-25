# ALR-095 Ship 40407 / Skin 404071 voice regression

## Confirmed cause

The package-relative action voice path depends on `assets/<selected-folder>/voice-index.json`. A missing or failed index request was silently converted to `{}`. `playActionVoice()` then found no action cue, stopped playback, and returned before constructing an `HTMLAudioElement`. As a result, there was no OGG request and no playback error for the old diagnostics path to record.

For the local Ship `40407` / Skin `404071` row, the Dock package folder is `admiral_zenker_fun_with_interrogations`. The directory and its `voice-index.json` are absent in this local asset set. The selected Skin's Static catalog has an effective `detail` cue `cv-40407/detail_1`, with local path `assets/static-skins/audio/cv-40407/detail_1.ogg`. The file exists and the browser decoded and advanced playback from it.

The ALR-070 report records that Skin 404071's Live2D package previously loaded with idle and physics. Comparing the pre-ALR-092 `js/main.js` with the ALR-092 TypeScript migration shows the same package-index-only action resolver. ALR-093 corrected package-folder precedence, but did not add a Static catalog fallback when the chosen folder has no index. The confirmed failure mechanism is the missing-index early return with a valid Static voice source left unused. Since local `assets/` is ignored by Git, the repository cannot establish when this machine's package index disappeared.

## Change

The Viewer now reports voice-index HTTP, request, and payload failures through ALR-094 Runtime Diagnostics with the originating Ship/Skin. When an action has no valid package-index cue, the Viewer resolves that action through the selected Skin's effective Static voice records, including base/shared inheritance, and plays the recorded local audio path. Existing valid `voice-index.json` routing remains first choice.

## Reproduction evidence

On loopback, the local package index returned HTTP 404 with `text/html;charset=utf-8`. The direct voice returned HTTP 200 with `audio/ogg`. Edge showed the resulting audio element at `readyState=4`, `paused=false`, `audio.error=null`, duration `12.621338` seconds, and `currentTime > 0`. On `file://`, the missing index fetch rejected with `TypeError`, and the same OGG advanced playback. Automated browser checks establish successful decode/play progression, not human-perceived loudness on the owner's audio device.

The unaffected Ship `10000` / Skin `100000` package-index voice also continued playback in both Edge smoke origins. Unit regressions cover a package-index 404, skin-specific OGG routing, inherited/shared base voice routing, and an existing valid package index.

To verify audibly after merge, open Ship `40407`, select Skin `404071`, enable audio output and nonzero Viewer voice volume, then trigger the `detail` action when its Live2D model is installed. The local Static catalog's `detail_1.ogg` should play. The Static quote grid for the same Skin also provides a direct verification route when the local model package is absent.
