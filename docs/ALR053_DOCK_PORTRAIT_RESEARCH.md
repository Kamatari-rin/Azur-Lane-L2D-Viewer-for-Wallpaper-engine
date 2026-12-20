# ALR-053 Dock portrait resolution research

## Findings

The current local portraits come from the JP `shipyardicon` endpoint. The importer stores the first successful candidate as `icon.<ext>` and tries `shipyardicon`, `paintingface`, then `squareicon`. It tries the skin prefab name, lowercase name, and `_n` / `_g` variants at each endpoint. The `painting` endpoint is not currently checked.

All ten sampled installed skins have a 216×288 PNG `icon.png`. Their local files were 249,259 bytes each. The corresponding JP `shipyardicon` requests returned the same dimensions and byte count. `paintingface` returned 404 for the importer’s candidate names across the sample. `squareicon` returned a 116×116 PNG of 54,013 bytes, so it has fewer pixels than the current portrait.

The Dock CSS gives the portrait an element box of 196.1875×255.765625 CSS pixels in Edge at a 1366×768 viewport. Edge reported `devicePixelRatio = 1`. Windows `GetDpiForSystem` returned 96 DPI. With `object-fit: cover`, the image scales by 0.9083 from its 216×288 raster, then crops about 5.8 CSS pixels vertically. The raster is downscaled on this host, so the Dock does not enlarge it at the measured display scale. At DPR 1.5 the same source would cover about 1.36 physical pixels per source pixel, and at DPR 2 it would cover about 1.82.

The small source raster limits detail on high-DPI displays. On the measured 96-DPI host, the browser scale does not itself explain visible softness. The source PNG already has the appearance and detail available at 216×288.

## Measurements

The sample uses one installed skin for each of ten distinct ships. Napoli and Golden Hind use the exact Live2D skins requested in the task.

| Ship | shipId | skinCode | Current icon | JP `painting` image | Width kept by centered card crop |
| --- | ---: | --- | --- | --- | ---: |
| Napoli — Lost White Bird | 69902 | `nabulesi_3` | 216×288, 249,259 B | 3814×2544, 38,825,670 B | 51.2% |
| Golden Hind — The Pale Phantom’s Smile | 960003 | `jinluhao_3` | 216×288, 249,259 B | 3161×2451, 31,002,712 B | 59.5% |
| Allen M. Sumner — Charming Rabbit | 10145 | `ailunsamuna_2` | 216×288, 249,259 B | 1998×2048, 16,374,840 B | 78.6% |
| Alsace — Heat-Beating Summer Sacrament | 80503 | `aersasi_2` | 216×288, 249,259 B | 5650×3314, 74,922,103 B | 45.0% |
| Amagi — Red Kite Respite | 30405 | `tiancheng_3` | 216×288, 249,259 B | 2650×2025, 21,473,697 B | 58.6% |
| Amagi(CV) — The Mermaid of the Emerald Sea | 30715 | `tiancheng_cv_3` | 216×288, 249,259 B | 2904×1867, 21,696,077 B | 49.3% |
| Anchorage — Dolphins and Swim Lessons | 19903 | `ankeleiqi_2` | 216×288, 249,259 B | 2048×1426, 11,687,202 B | 53.4% |
| Bennington — Sunshine Chaser | 10720 | `benningdun_2` | 216×288, 249,259 B | 3196×1904, 24,350,330 B | 45.7% |
| Normandie — Who Shall be Conquered Tonight? | 80504 | `nuomandi_2` | 216×288, 249,259 B | 5294×3118, 66,049,833 B | 45.2% |
| U-2501 — Treasure Behind the Water Curtain | 40815 | `u2501_2` | 216×288, 249,259 B | 4796×2792, 53,581,372 B | 44.7% |

The CSS scale factor is the same for all ten because their source and displayed dimensions match. At the measured DPR 1, the physical-pixel/source-pixel factor is 0.9083. At other display densities it is `0.9083 × devicePixelRatio`.

## Alternative JP artwork

The JP endpoint `https://azlassets.nagami.moe/JP/painting/<skinCode>.png` returned an original PNG for each of the ten tested skin codes. Widths range from 1998 to 5650 pixels, heights from 1426 to 3314 pixels, and file sizes from 11.7 MB to 74.9 MB. The sample mean is 36.0 MB per image. Linear extrapolation to the 241 installed Live2D skins is about 8.68 GB of source paintings. This is a planning estimate from ten samples, not a full-library measurement.

The `painting` resources show the full skin illustration and scene. They do not have the tight 3:4 framing of `shipyardicon`. A centered crop matching the Dock portrait box retains 44.7% to 78.6% of source width in this sample. Visual checks of Napoli and Golden Hind showed a smaller character within the scene, with room/background details and scene elements visible. The current `icon.png` uses close framing around the character. Directly assigning `painting` to the current portrait element would therefore change composition and cover much of the decorative card background.

As a storage comparison, temporary 392×512 center-crop PNGs made from the Napoli and Golden Hind paintings were 402,109 B and 476,720 B. Their mean projects to about 106 MB for 241 skins. This estimate describes cropped, downsampled files with the full scene still visible. It does not account for per-skin crop tuning or transparent portrait extraction, and the visual samples do not preserve the current close-up framing.

The verified sources are:

- `https://azlassets.nagami.moe/JP/shipyardicon/nabulesi_3.png` — 216×288 current Napoli portrait.
- `https://azlassets.nagami.moe/JP/painting/nabulesi_3.png` — 3814×2544 Napoli full painting.
- `https://azlassets.nagami.moe/JP/shipyardicon/jinluhao_3.png` — 216×288 current Golden Hind portrait.
- `https://azlassets.nagami.moe/JP/painting/jinluhao_3.png` — 3161×2451 Golden Hind full painting.

## Recommendation

Use `painting/<skinCode>.png` as an optional high-resolution source for a small next-stage prototype. Generate a local 2× portrait derivative near 392×512 pixels with a per-skin crop chosen to retain the framing and focal position. Keep the existing `shipyardicon` image as fallback when a suitable crop cannot be produced. Measure and visually review Napoli and Golden Hind first, then expand only if the crop preserves the approved Dock composition. Do not download the multi-gigabyte full paintings into every package when a prepared portrait derivative can serve the card.

The recommended prototype should explicitly compare the derived crop with the current icon at DPR 1 and a high-DPI setting. The current study confirmed the candidate source and storage range, while the two temporary center crops demonstrate that a direct center crop changes the visual composition.

## Verification

- Inspected `get_skin.py` icon route and filename precedence and the `.dock-card-visual` / `.dock-card-portrait` CSS rules in `index.html`.
- Read PNG dimensions from local installed files for ten distinct ships and queried the matching JP routes.
- Queried the high-resolution JP painting route with HTTP byte ranges and recorded the declared total image lengths and PNG dimensions.
- Measured the live local Dock in Microsoft Edge at 1366×768 and recorded `devicePixelRatio`, the portrait element rectangle, and the loaded image dimensions.
- Viewed the local Napoli and Golden Hind portraits beside temporary previews of their JP painting artwork and center-cropped samples. Temporary image files remained under the system temp directory.
