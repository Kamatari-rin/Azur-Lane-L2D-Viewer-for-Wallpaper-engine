# ALR-054 HD Dock portrait prototype

## Scope and result

This local prototype uses the JP full illustrations for Napoli `nabulesi_3` and Golden Hind `jinluhao_3`. It creates 432×576 PNG derivatives, twice the dimensions of the existing 216×288 icons. Original `icon.png` files and Dock decoration assets remain untouched.

The HD images, full painting sources, and browser captures are ignored local assets under `assets/` or temporary files under `%TEMP%`. No game image is tracked by Git.

The A/B control is available only when the local viewer is opened with `?dockPortraitAB=1`. It toggles the two experimental portraits between the existing icon and the local HD derivative. The default viewer does not show the control and continues to use the original portraits. The same card elements remain in place, so the Dock frame, background, class and faction icons, and ship name stay visible.

## Crop parameters

The crop coordinates refer to source pixel coordinates from the top-left. Each source crop is resized to 432×576 with GDI+ high-quality bicubic interpolation. The crop is portrait 3:4 and its dimensions stay close to twice the existing icon dimensions.

| Ship | Source dimensions | Crop rectangle x, y, width, height | Output | Output bytes |
| --- | ---: | ---: | ---: | ---: |
| Napoli | 3814×2544 | 2097, 650, 420, 560 | 432×576 | 562,901 |
| Golden Hind | 3161×2451 | 1010, 420, 430, 573 | 432×576 | 445,833 |

Napoli’s crop follows the existing close face and bust framing. It keeps the face near the center and excludes most of the treatment-room scene. Golden Hind’s crop centers the face and upper torso while clipping the source painting’s broad hat and scene. Her original icon and painting use different pose details and framing, so the HD crop remains an experiment and does not reproduce the icon exactly.

The reproducible preparation command is:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/prepare_hd_dock_portraits.ps1
```

The script downloads only the two named JP painting sources when their ignored local copies are absent. Each download is capped at 50 MiB while streaming. Before a downloaded source can enter the cache, the script checks its PNG signature, decodes it, and confirms its expected dimensions in the temporary file. Existing cached sources receive the same validation before cropping. A damaged cached source stops preparation and remains untouched for inspection. Generated derivatives are written to temporary files and then moved into the ignored prototype folder.

## A/B comparison and display checks

The browser comparison was captured from the local Dock using the explicit comparison query parameter. Edge ran at a 1366×768 CSS viewport with forced DPR 1 and DPR 2. Both original and HD modes were captured for both ships at each DPR. At DPR 1 the browser draws the 432×576 portrait in the same CSS box as the 216×288 icon, giving the HD file twice the source density. At DPR 2 the HD source supplies 432 pixels per roughly 392 CSS pixels of decorated portrait width. The original source supplies only 216 pixels for that width.

Visual inspection confirmed that the HD portraits render in the same card slot and the approved background, frame, icons and Japanese names remain visible. Napoli’s face and bust framing is close to the current icon. Golden Hind’s HD image has clearer face detail at DPR 2, while the visible hat and horn crop differs from the icon. An exact match would require a different source illustration or manually reconstructed composition. The provided `painting` source does not supply the same tight crop without including or clipping pose-specific details.

The A/B query and button do not write to localStorage or alter the selected portrait preference. They only change the displayed image source for the two exact skin folders. HD failure is tracked as display state instead of comparing the browser's absolute `image.src` with a relative path. A failed HD image returns to the PNG icon candidate and resumes the existing PNG, WebP, JPG, JPEG fallback chain. The comparison button reports `HD (some originals)` when an HD failure falls back to an original.

## Recommendation

The Napoli derivative is suitable for owner review as a visual-quality prototype. Golden Hind demonstrates that a larger raster alone does not guarantee equivalent framing. Keep both images behind the local A/B switch until the owner approves the framing. For broader use, add per-skin crop review and retain the existing icon when the painting cannot reproduce the approved card composition.

## Verification

- `powershell -NoProfile -ExecutionPolicy Bypass -File tools/prepare_hd_dock_portraits.ps1` — generated both 432×576 files from the local JP paintings. A separate temporary-cache check confirmed damaged cached data is rejected without mutation, then two consecutive preparations passed after restoring valid sources. This exercised cached-file validation and repeat preparation without a network request.
- `python -m unittest discover -s tests -p 'test_*.py' -v` — 36 passed.
- `node --test` for every `tests/*.test.cjs` file — 18 passed. The Dock test models browser URL resolution to absolute URLs, triggers HD `onerror`, and checks the PNG → WebP → JPG → JPEG fallback sequence and the comparison button label.
- `node --check js/main.js`, `node --check tests/dock-catalog.test.cjs`, Python compilation checks, PowerShell parse check, and `git diff --check` — passed.
- Edge headless screenshot comparison — original and HD portrait for both ships at forced DPR 1 and DPR 2.
- Edge visual inspection — confirmed card composition and the distinct framing of each HD image.

The automated and controlled checks above were run in this workspace. HQ's review comment stated that its earlier review did not independently reproduce the browser captures or tests. The damaged-cache check used a temporary copy of the already downloaded sources. It did not simulate an oversized response from the remote host.
