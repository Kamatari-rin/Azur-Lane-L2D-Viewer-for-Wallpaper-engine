# Per-skin framing

Open a skin in Viewer and choose **Adjust Model**. Drag on the scene to move the model, or scroll on the scene to zoom about its composition anchor. You can also enter **X**, **Y** and **Scale** as percentages. Positive X moves right, positive Y moves down, and 100% scale uses the baseline.

- **Center** moves the composition anchor to the middle of the viewport and keeps the selected scale.
- **Reset** previews the baseline for the active skin and representation. **Save** commits the reset. **Cancel** or **Escape** restores the previously saved view.
- **Save** commits the current draft. With the local launcher, wait for **Local profile · saved** under **User profile** before closing the Viewer. Selecting a skin, changing the representation or returning to Dock discards any open draft. A renderer fallback also discards the draft and loads the saved framing for the fallback representation.

The scene pauses pointer-driven Touch, model drag, background drag and mouse follow while the editor is open. The ordinary controls return when the editor closes. Idle animation continues. Center or Reset can recover an off-screen model from the sidebar.

## Coordinates and rendering

The working area is the whole Viewer viewport in CSS pixels. The profile stores displacement in fractions of its width and height, and stores a multiplier of the baseline scale. The renderer-specific anchor stays fixed relative to its geometry while scaling. The offset is measured after scale so translating a draft produces the same CSS displacement at any magnification.

| Renderer | Baseline and composition |
| --- | --- |
| Static | The centered, contained image and existing 1.08 overscan. The editor scales about the viewport center and translates in CSS viewport units. Dock portraits and backgrounds have independent rendering. |
| Live2D | The existing authored fit at design height 1080, the Cubism pixels-per-unit, and legacy per-folder Model Size and Drag Model preferences. The editor composes onto the Pixi root anchor and its position. Canvas client coordinates map to Pixi logical pixels. Cubism Touch, drag hit tests and the hitbox overlay use the resulting world transform. |
| Spine | The existing authored or bounds-fitted orthographic camera. All layers share a camera. The editor divides the camera zoom by the scale multiplier and converts the CSS-relative offset to world units with the resulting zoom. The camera uses device pixels for its framebuffer and flips the sign of the horizontal camera movement relative to artwork motion. |

Resize and renderer reload start from the baseline each time. Static uses CSS viewport units. Pixi uses its logical screen dimensions. Spine refreshes its framebuffer and fit when the size or DPR changes. A neutral transform keeps the existing composition. The global ALR-108 `modelX` and `modelY` keys remain compatible and continue to be cleared by **Center Model & BG**. The pre-existing Live2D positioning code reads the per-folder offsets for actual model placement.

## Profile and identity

The ALR-108 Preferences Adapter stores one JSON string per representation in the existing `preferences` map. For example, `skinTransform_aljp_50301_503011_spine` can contain `{"version":1,"x":0.12,"y":-0.05,"scale":1.25}`. The key uses the canonical JP domain ship and skin IDs and the renderer suffix `static`, `live2d` or `spine`. A legacy Dock ID resolves to its current ship/skin. Both source aliases of a DualForm resolve to the canonical pair. Each of its two animated forms and its Static view have separate records.

The browser and launcher accept offsets from −2 to +2 and scale from 0.1 to 5. The version identifies the coordinate and anchor conventions. A committed Reset removes the value through the adapter and records an explicit deletion in the file profile. With the local launcher the profile follows the user across ports and restarts. Direct `file://` uses that browser's local storage.

## Local acceptance

Run `py run_local.py --profile-dir <synthetic-profile-dir>` from an installation with the existing local JP packages. For an empty test profile, choose a new directory outside the installation. These examples exercise the same paths as `node tools/smoke-skin-transform.cjs`.

| Example | Ship ID | Skin ID and mode |
| --- | --- | --- |
| Laffey | `10117` | `131171` or `101172`, Static |
| Napoli | `69902` | `699022`, Live2D |
| New Jersey | `10517` | `105170`, turn on Animation for Spine |
| Chien Wu | `50301` | `503011` (source alias `503012`), choose Static, Live2D and Spine in the Mode menu |

For each form, drag and zoom, then save an identifiable position. Switch forms and return. Use Center and Cancel, then Reset and Save. Resize the window and restart the launcher with the same profile directory. On Napoli, enable **Show Hitboxes** and tap the displaced TouchHead area after saving.
