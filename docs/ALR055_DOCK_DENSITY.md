# ALR-055 Dock density and display measurements

## Implementation

The Dock now offers Large, Medium, and Compact card density buttons. Compact is the default and each selection is saved as `dockDensity` in local storage. The control exposes its selected state through `aria-pressed`.

The grid fills the available viewport width. Its columns adapt to the viewport while using minimum card widths of 230 CSS px for Large, 185 CSS px for Medium, and 145 CSS px for Compact. At the requested LG C3 target of 2560×1440 CSS px and DPR 1.5, Compact fits 16 columns. Card labels scale with their card using container query units. Portraits, backgrounds, frames, and the class and faction icons keep their existing percentage based positioning and sizing inside the card visual.

The Dock continues to use local `icon.png` portraits. No ALR-054 HD portrait paths were added to the main branch implementation. No original image or importer file was changed.

## Browser measurements

An isolated Edge headless session initially reported `innerWidth=500`, `innerHeight=320`, and `devicePixelRatio=1.5`. Its default headless window is only 500×320 CSS px, so it does not represent the configured monitor. The Windows display API in this session reported 2560×1440. For the requested monitor configurations, DevTools device metrics were set to the four specified CSS viewport sizes and DPR values, then the browser's `innerWidth`, `innerHeight`, `devicePixelRatio`, computed card rectangles, column positions, and loaded image natural dimensions were read from the live DOM.

All 165 cards in the available local catalog used source portraits with natural dimensions of 216×288 pixels. The following table reports Compact mode. Physical dimensions are the measured CSS dimensions multiplied by the browser DPR.

| CSS viewport | DPR | Columns | Card size in CSS px | Decorated portrait box in CSS px | Portrait box in physical px |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2560×1440 | 1.5 | 16 | 145.39×193.42 | 129.65×169.01 | 194.47×253.52 |
| 3840×2160 | 1 | 24 | 146.92×195.44 | 131.02×170.80 | 131.02×170.80 |
| 1920×1080 | 2 | 12 | 147.28×195.94 | 131.34×171.24 | 262.69×342.48 |
| 1366×768 | 1 | 8 | 157.95×210.17 | 140.95×183.75 | 140.95×183.75 |

At the target viewport, the portrait box is about 0.767:1 while the source is 0.75:1. With `object-fit: cover`, the source is scaled to the box width and about 1.93 CSS px are clipped from the top and bottom of the rendered image. This is about 3.21 source pixels per edge. The transparent source PNG remains unchanged.

At 2560×1440 CSS px and DPR 1.5, the other density modes measured 10 columns at 238.00 CSS px per card in Large mode and 12 columns at 196.84 CSS px per card in Medium mode. Compact measured 16 columns at 145.39 CSS px.

## Verification

- The Dock Node test checks the Compact default, valid mode selection, persistence across catalog rebuilds, and fallback for an invalid stored mode.
- Live Edge DOM measurements covered all four requested viewport and DPR combinations and all three density modes at the primary target.
- The browser loaded 216×288 portrait files from the existing local assets cache. No source images were added to Git or edited.
