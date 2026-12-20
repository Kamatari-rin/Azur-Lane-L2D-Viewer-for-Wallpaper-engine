# ALR-046 Dock

## Implemented

The viewer now opens with a local Dock catalog. It reads existing meta.json and charData.js, keeps only packages with a model3 file, groups skins by shipId, and renders one card per ship. Each card shows the local icon, ship name, and Live2D skin count.

The portrait selector lists the local skins belonging to that ship. Its choice is stored under a ship-specific localStorage key and is restored after rebuilding the Dock. Missing icons leave an accessible Portrait unavailable image placeholder.

Selecting a card hides the Dock and loads the existing Live2D viewer. The Dock button returns to the catalog. Existing skin selection, Nagami Controller interactions, animation lists and voice handling remain in place.

## Verification

The local library contains 242 Live2D skins grouped into 165 ships. 57 ships have more than one skin. Napoli (shipId 69902) has three skins and is grouped into one card.

Commands:

- python -m unittest discover -s tests -p test_*.py — 19 tests passed.
- node --check js/main.js — passed.
- git diff --check — passed.

A Windows Edge interactive run was not available in this environment because Edge and Playwright were not installed. The Dock-to-viewer-to-Dock path therefore remains to be checked by the owner in Edge. No game assets were added to Git and the Live2D engine was not modified.
