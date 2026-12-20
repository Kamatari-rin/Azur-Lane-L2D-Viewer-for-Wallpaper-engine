# Azur Lane Live2D Viewer (Wallpaper Engine)

A local interactive Live2D web wallpaper for Wallpaper Engine. This repository contains only the viewer code, offline engine sync, and asset download scripts — no copyrighted models, textures, audio files, or backgrounds are included.

## Quick Start

1. **Requirements:** Windows 10 or Windows 11 (uses preinstalled `curl.exe` as a fallback) and Python 3 (standard library only, no `pip install` needed; enable `Add python.exe to PATH` during installation).
2. **Download or extract** this repository into your Wallpaper Engine projects folder (`...\wallpaper_engine\projects\myprojects\Azur lane Live 2D Viewer`).
3. **Download all skins & backgrounds:** Double-click `update.bat` (auto-detects `py` or `python`), or run `py get_all_skins.py` / `python get_all_skins.py`.
4. **Download a single skin:** Run `py get_skin.py` (or `python get_skin.py`) inside the project folder.
5. **Open in Wallpaper Engine:** Select the project under *My Projects* or open `project.json` in the editor.

> **Troubleshooting:** If voice audio is silent in Wallpaper Engine, open display settings (*Choose Display*) and make sure the active monitor is not muted.

For the separate local Windows setup for Napoli `nabulesi_3`, see [NAPOLI.md](NAPOLI.md). That setup uses the local HTTP launcher and is prepared from owner-supplied research files.

## 1. Project and Folder Structure

All frontend paths are relative to the project root so the wallpaper loads directly in Wallpaper Engine without a local web server:

- `index.html`: Base layout (background `<img>`, PIXI canvas, `#charModal` modal with alphabet bar and 4-column `.selectCharacter` grid, and settings such as `#lookAtPointerCheckbox`) plus skin card CSS.
- `js/main.js`: Manages the `Viewer` class (`window.viewerInstance`), PIXI setup, skin loading/switching, background assignment (`selectBG`), favorites, filtering, and mouse follow.
- `js/charData.js`: Locally generated mapping from `displayName` (`"Ship - Skin"`) to `folder`.
- `js/backgroundData.js`: Locally generated list of image files inside `assets/bg/`.
- `update.bat`: Windows launcher that detects `py` or `python` and runs `get_all_skins.py`.
- `get_all_skins.py` and `get_skin.py`: Python scripts for full library syncing (with changelog tracking) and interactive single-skin downloads.
- `update_engine.py`: Mirrors and bundles the Live2D viewer engine scripts into `lib/nagami-engine/` for offline `file://` execution.
- `lib/nagami-engine/`: Stores synced engine chunks, `engine_manifest.json`, `engine-entry.js`, and the classic offline bundle `nagami-bundle.js`.
- `assets/bg/<folder>.<ext>`: Local background images (`png`, `webp`, `jpg`, `jpeg`).
- `assets/.last_changelog_run`: Stores the latest processed `data.nagami.moe` changelog run ID.
- `assets/<folder>/`: One directory per skin containing `<folder>.model3.json`, `<folder>.animator.json`, `states.json`, `icon.<ext>`, `meta.json`, `subtitles.json`, `sounds/*.ogg`, and `.oath_synced_v2`.

## 2. Asset Fetching with Python (`get_all_skins.py` & `get_skin.py`)

### Server Separation

- **Data and metadata (`data.nagami.moe`):** `l2d_mapping.json` maps ships, skins (`skin_code` / `prefab`), and the `bg` field. Interaction/state files are fetched from `/live2d/{EN,JP,CN}/skins/<skin_code>.json` (with root and legacy fallbacks) and saved locally as `states.json`.
- **Media files (`azlassets.nagami.moe`):** Models, `.animator.json`, backgrounds, portraits, and `/voicelines/<cue>.ogg` audio files are resolved across `EN/`, `JP/`, `CN/`, and unprefixed paths.

### Download Mechanics & Incremental Updates

- **Primary path (`urllib.request`):** Uses matching `User-Agent` and `Referer` headers and discards HTML error pages (`<!DOCTYPE`). HTTP `404` returns `False` immediately; other errors fall back to Windows `curl.exe -s -L -f`.
- **Changelog tracking (`get_all_skins.py`):** Checks `https://nagami.moe` against `assets/.last_changelog_run` and resets `.oath_synced_v2` / `.no_bg` only for skins modified in newer runs.
- **Background and card icon resolution:** Resolves `bg` values across plain names, `bg_<name>`, and `star_level_bg_<name>` (`png`, `webp`, `jpg`, `jpeg`). Card portraits (`icon.*`) prioritize `shipyardicon`, followed by `paintingface` and `squareicon`.
- **Single-skin download (`get_skin.py`):** Filters the catalog by ship/skin name or `skin_code`, checks `is_skin_complete()` (requiring `states.json` to be at least `200` bytes alongside `<folder>.model3.json` and `<folder>.animator.json`), downloads missing files, and rebuilds `js/charData.js` and `js/backgroundData.js`.

## 3. Offline Engine Sync and Bundling (`update_engine.py`)

- **Entry node discovery (`discover_entry_nodes`):** Downloads `/live2d-viewer` via `curl.exe`, collects `_app/immutable/nodes/` and `_app/immutable/chunks/` references, and scans node files for `newMainOffset` or `live2d-viewer`.
- **Chunk download & path rewriting (`process_file`):** Rewrites relative `../chunks/` imports to `./` for local resolution and recursively downloads imported sub-chunks.
- **SHA-256 manifest & bundles:** Tracks file hashes in `lib/nagami-engine/engine_manifest.json`, removes obsolete chunks, writes `engine-entry.js` (`window.NagamiEngine`), and builds the classic IIFE bundle `nagami-bundle.js` (`window.NagamiCore`) for `file://` loading.

## 4. Rendering Pipeline, Selector UI, and Mouse Follow (`js/main.js`)

- **Transparent PIXI canvas:** Runs `new PIXI.Application(...)` with `backgroundAlpha: 0`, `resizeTo: window`, `antialias: true`, `stencil: true`, and `premultipliedAlpha: false`.
- **Background control (`selectBG(id)`):** Updates `#backgroundImage` with `./assets/bg/<id>` (`display: block`) or hides it when no background file exists.
- **4-column skin selector (`.selectCharacter`):** Renders `.skin-card-wrap` cards with `3:4` portrait thumbnails (`./assets/<folder>/icon.*`), `L2D` / `BG` badges, `localStorage` favorites (`favoriteSkins`), and `ALL` / `#` / `A`-`Z` filtering.
- **Mouse follow & parameter focus:** Normalizes pointer coordinates in `this.focusTarget`, smooths them with `smoothDamp(..., 0.15, dt)` while `#lookAtPointerCheckbox` is active, and re-applies `applyParaRangeFocus` after `this.nagamiController.update(...)` so idle motions do not override gaze parameters.

## Credits & License

- Based on the original web viewer project: `N1ades (GitHub: https://github.com/N1ades | Website: https://n1ades.github.io/ | Steam Workshop: https://steamcommunity.com/sharedfiles/filedetails/?id=3038726815)`.
- Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see `LICENSE` for details.
