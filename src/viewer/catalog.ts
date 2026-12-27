// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
import { preferences } from './preferences.js';
import { bindDockSearch, readLocalModels } from './dock-search.js';
import { CONFIRMED_DUALFORM_PAIRS, DUALFORM_MODES } from './foundation.js';
import { createRuntimeRepository, projectSkinResources, repositoryDockGroups } from './domain-repository.js';

// Owner-approved visibility exceptions only. Keep both JP identities in the repository.
const HIDDEN_DOCK_ALTERNATIVES = new Set(['900001', '900330']);

// Shared JP shipframe files: <hash>_<sprite>.png. Match the whole sprite key.
const DOCK_FRAMES = new Map([
    ['1', 'normal'],
    ['2', 'rare'],
    ['3', 'elite'],
    ['4', 'super-rare'],
    ['5', 'ultra-rare'],
    ['4_0', 'priority'],
    ['5_0', 'decisive'],
    ['3_1', 'meta-elite'],
    ['4_1', 'meta-super-rare'],
]);

function configureDockFrame(visual, frame) {
    const sprite = frame?.match(/(?:^|\/)[a-f0-9]+_(\d+(?:_\d+)?)\.png$/i)?.[1];
    const variant = DOCK_FRAMES.get(sprite);
    if (variant) visual.dataset.frame = variant;
}

// Keep the original URL (including file://) and let CSS scale the end caps uniformly.
function appendDockFrame(visual, path, appendImage) {
    if (!visual.dataset.frame) return appendImage(path, 'dock-layer-frame');
    const layer = document.createElement('div');
    layer.className = 'dock-layer-frame';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.borderImageSource = `url("${new URL('./' + path, document.baseURI).href}")`;
    visual.appendChild(layer);
}

export function installCatalogMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
        async buildDockCatalog() {
                const buildRevision = (this.dockBuildRevision || 0) + 1;
                this.dockBuildRevision = buildRevision;
                this.dockPortraitDiagnostics = [];
                const grid = document.getElementById('dockGrid');
                const summary = document.getElementById('dockSummary');
                if (!grid) return;
                const densityControls = document.getElementById('dockDensityControls');
                const densityPreference = preferences.getItem('dockDensity');
                this.setDockDensity(densityPreference || 'compact', false);
                if (densityControls) {
                    for (const button of densityControls.querySelectorAll('[data-dock-density]')) {
                        button.onclick = () => {
                            this.dockState?.saveScroll();
                            this.setDockDensity(button.dataset.dockDensity);
                            this.dockState?.restoreScroll();
                        };
                    }
                }
                try {
                    const response = await fetch('./assets/dock-catalog.json', { cache: 'no-store' });
                    this.dockCatalog = response.ok ? await response.json() : [];
                } catch (_) {
                    this.dockCatalog = [];
                }
                try {
                    const response = await fetch('./assets/spine-catalog.json', { cache: 'no-store' });
                    const data = response.ok ? await response.json() : null;
                    this.spineCatalogSource = data;
                    this.spineCatalog = new Map((data?.models || []).map(model => [String(model.prefab), model]));
                } catch (_) {
                    this.spineCatalogSource = null;
                    this.spineCatalog = new Map();
                }
                try {
                    const namesResponse = await fetch('./assets/dock-names-ja.json', { cache: 'no-store' });
                    const names = namesResponse.ok ? await namesResponse.json() : {};
                    this.dockNames = names && typeof names === 'object' && !Array.isArray(names) ? names : {};
                } catch (_) {
                    this.dockNames = {};
                }
                try {
                    const decorationResponse = await fetch('./assets/dock-decorations.json', { cache: 'no-store' });
                    const decorations = decorationResponse.ok ? await decorationResponse.json() : null;
                    this.dockDecorations = decorations && typeof decorations === 'object' && !Array.isArray(decorations) ? decorations : null;
                } catch (_) {
                    this.dockDecorations = null;
                }
                try {
                    const metaResponse = await fetch('./assets/dock-ship-meta.json', { cache: 'no-store' });
                    const metadata = metaResponse.ok ? await metaResponse.json() : {};
                    this.dockShipMeta = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
                } catch (_) {
                    this.dockShipMeta = {};
                }
                let fullCatalog = [];
                let fullNames = {};
                let fullDecorations = {};
                try {
                    const fullResponse = await fetch('./assets/dock-catalog-full.json', { cache: 'no-store' });
                    fullCatalog = fullResponse.ok ? await fullResponse.json() : [];
                    if (!Array.isArray(fullCatalog)) fullCatalog = [];
                } catch (_) {
                    fullCatalog = [];
                }
                try {
                    const fullNamesResponse = await fetch('./assets/dock-full-names-ja.json', { cache: 'no-store' });
                    const value = fullNamesResponse.ok ? await fullNamesResponse.json() : {};
                    fullNames = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
                } catch (_) {
                    fullNames = {};
                }
                try {
                    const fullDecorationsResponse = await fetch('./assets/dock-full-decorations.json', { cache: 'no-store' });
                    const value = fullDecorationsResponse.ok ? await fullDecorationsResponse.json() : {};
                    fullDecorations = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
                } catch (_) {
                    fullDecorations = {};
                }
                this.fullDockDecorations = fullDecorations;
                try {
                    const skinResponse = await fetch('./assets/static-skin-catalog.json', { cache: 'no-store' });
                    const skinData = skinResponse.ok ? await skinResponse.json() : null;
                    this.staticSkinCatalogSource = skinData;
                    this.staticSkinCatalog = skinData && Array.isArray(skinData.ships) ? skinData.ships : [];
                } catch (_) {
                    this.staticSkinCatalogSource = null;
                    this.staticSkinCatalog = [];
                }
                const runtimeDomain = createRuntimeRepository(this.staticSkinCatalogSource, this.dockCatalog, this.spineCatalogSource);
                this.domainRepository = runtimeDomain.repository;
                this.domainInputDiagnostics = runtimeDomain.inputDiagnostics;
                this.shipAliases = new Map(this.dockCatalog.filter(row => row.legacyShipId)
                    .map(row => [String(row.shipId), row]));
                this.repositoryDockRows = repositoryDockGroups(this.domainRepository, this.dockCatalog);
                this.unifiedSkinCache = new Map();
                this.fullDockCatalog = fullCatalog;
                this.fullDockNames = fullNames;
                if (!Array.isArray(this.dockCatalog)) this.dockCatalog = [];
                if (!this.domainRepository) {
                    const runtimeDomain = createRuntimeRepository({ ships: this.staticSkinCatalog || [] }, this.dockCatalog, this.spineCatalogSource || { models: [] });
                    this.domainRepository = runtimeDomain.repository;
                    this.domainInputDiagnostics = runtimeDomain.inputDiagnostics;
                }
                const modelAudit = await readLocalModels(this.dockCatalog, this.spineCatalogSource?.models ?? []);
                if (buildRevision !== this.dockBuildRevision) return;
                this.dockState?.dispose();
                this.dockState = undefined;
                this.refreshDockPreferences = undefined;
                const grouped = this.repositoryDockRows;
                if (!grouped.size && !fullCatalog.length) {
                    grid.replaceChildren();
                    if (summary) summary.textContent = 'No generated local Dock catalog. Prepare the local JP Dock assets first.';
                    return;
                }
                grid.replaceChildren();
                const cardContainer = document.createDocumentFragment ? document.createDocumentFragment() : grid;
                let totalShips = 0;
                for (const [shipId, skins] of grouped) {
                    if (HIDDEN_DOCK_ALTERNATIVES.has(String(shipId))) continue;
                    totalShips++;
                    const card = document.createElement('article');
                    card.className = 'dock-card';
                    card.dataset.shipId = shipId;
                    card.setAttribute('role', 'button');
                    const fullDecoration = this.dockDecorationForShip(shipId, skins);
                    const specificDecoration = this.dockDecorations?.[shipId] || {};
                    const decorationMap = { [shipId]: { ...fullDecoration, ...specificDecoration } };
                    const decoration = window.DockCatalog.decorationForShip(shipId, decorationMap);
                    card.classList?.add(decoration ? 'dock-card-decorated' : 'dock-card-neutral');
                    card.tabIndex = 0;
                    const full = fullCatalog.find(item => String(item.shipId) === String(shipId));
                    const portrait = this.dockPortraitResolution(shipId, skins, full?.portraitPath);
                    const visual = document.createElement('div');
                    visual.className = 'dock-card-visual';
                    configureDockFrame(visual, decoration?.frame);
                    const appendDecorationImage = (path, className) => {
                        if (!path) return;
                        const layer = document.createElement('img');
                        layer.className = className;
                        layer.alt = '';
                        layer.loading = 'lazy';
                        layer.decoding = 'async';
                        layer.setAttribute('aria-hidden', 'true');
                        layer.src = './' + path;
                        layer.onerror = () => layer.remove();
                        visual.appendChild(layer);
                    };
                    appendDecorationImage(decoration?.background, 'dock-layer-background');
                    const image = document.createElement('img');
                    image.className = 'dock-card-portrait';
                    image.alt = portrait.displayName;
                    image.dataset.shipId = shipId;
                    image.dataset.skinId = portrait.skinId || '';
                    image.dataset.displayName = portrait.displayName;
                    image.width = 200;
                    image.height = 267;
                    image.loading = 'lazy';
                    image.decoding = 'async';
                    this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
                    visual.appendChild(image);
                    appendDockFrame(visual, decoration?.frame, appendDecorationImage);
                    appendDecorationImage(decoration?.rarity, 'dock-layer-rarity');
                    appendDecorationImage(decoration?.classIcon, 'dock-layer-class');
                    const name = document.createElement('div');
                    name.className = 'dock-card-name';
                    name.textContent = this.dockNames[shipId] || portrait.displayName.split(' - ')[0] || portrait.displayName;
                    visual.appendChild(name);
                    const open = event => {
                        const clickedShipId = String(event?.currentTarget?.dataset?.shipId || shipId);
                        this.openDockShip(clickedShipId);
                        this.hideDock();
                    };
                    card.addEventListener('click', open);
                    card.addEventListener('keydown', event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            open();
                        }
                    });
                    card.append(visual);
                    cardContainer.appendChild(card);
                }
                const installedIds = new Set(grouped.keys());
                for (const item of fullCatalog) {
                    const shipId = String(item.shipId);
                    if (installedIds.has(shipId) || HIDDEN_DOCK_ALTERNATIVES.has(shipId)) continue;
                    totalShips++;
                    const card = document.createElement('article');
                    card.className = 'dock-card dock-card-static';
                    card.dataset.shipId = shipId;
                    card.setAttribute('role', 'button');
                    const decoration = fullDecorations[shipId] || {};
                    card.classList?.add((decoration.background || decoration.frame) ? 'dock-card-decorated' : 'dock-card-neutral');
                    card.tabIndex = 0;
                    const visual = document.createElement('div');
                    visual.className = 'dock-card-visual';
                    configureDockFrame(visual, decoration?.frame);
                    const appendStaticLayer = (path, className) => {
                        if (!path) return;
                        const layer = document.createElement('img');
                        layer.className = className;
                        layer.alt = '';
                        layer.loading = 'lazy';
                        layer.decoding = 'async';
                        layer.setAttribute('aria-hidden', 'true');
                        layer.src = './' + path;
                        layer.onerror = () => layer.remove();
                        visual.appendChild(layer);
                    };
                    appendStaticLayer(decoration.background, 'dock-layer-background');
                    const portrait = this.dockPortraitResolution(shipId, [], item.portraitPath);
                    const image = document.createElement('img');
                    image.className = 'dock-card-portrait';
                    image.alt = fullNames[shipId] || item.displayName;
                    image.dataset.shipId = shipId;
                    image.dataset.skinId = portrait.skinId || '';
                    image.dataset.displayName = portrait.displayName;
                    image.width = 200;
                    image.height = 267;
                    image.loading = 'lazy';
                    image.decoding = 'async';
                    this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
                    visual.appendChild(image);
                    appendDockFrame(visual, decoration.frame, appendStaticLayer);
                    appendStaticLayer(decoration.classIcon, 'dock-layer-class');
                    const name = document.createElement('div');
                    name.className = 'dock-card-name';
                    name.textContent = fullNames[shipId] || item.displayName;
                    visual.appendChild(name);
                    card.addEventListener('click', event => {
                        const clickedShipId = String(event?.currentTarget?.dataset?.shipId || shipId);
                        this.openDockShip(clickedShipId);
                        this.hideDock();
                    });
                    card.addEventListener('keydown', event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            this.openDockShip(String(event.currentTarget?.dataset?.shipId || shipId));
                            this.hideDock();
                        }
                    });
                    card.append(visual);
                    cardContainer.appendChild(card);
                }
                if (cardContainer !== grid) grid.appendChild(cardContainer);
                this.dockState = bindDockSearch(grid, this.domainRepository, { ...fullNames, ...this.dockNames },
                    this.spineCatalogSource?.models ?? [], this.dockCatalog, modelAudit, () => {
                        this.setDockDensity('compact', false);
                        preferences.removeItem('dockDensity');
                    }, new Map(this.dockCatalog.filter(row => row.legacyShipId && row.shipId)
                        .map(row => [String(row.legacyShipId), String(row.shipId)])));
                this.refreshDockPreferences = this.dockState?.refresh;
                if (summary) summary.textContent = totalShips + ' JP ships · ' + this.dockCatalog.length + ' catalog entries';
                this.dockPortraitDiagnostics = this.collectDockPortraitDiagnostics(grouped, fullCatalog);
                this.updateQaControls();
            },

        collectDockPortraitDiagnostics(grouped, fullCatalog = []) {
                const missing = [];
                // Dock cards already populated this cache, including Static-only ships.
                // Raw package rows lack the projected per-Skin portrait.
                const projected = new Map(grouped);
                for (const [shipId, skins] of this.unifiedSkinCache || []) {
                    if (skins.length) projected.set(shipId, skins);
                }
                for (const [shipId, rows] of projected) {
                    for (const row of rows) {
                        const paths = this.compactPortraitPathsForSkin(row);
                        if (!paths.length) missing.push({ shipId: String(shipId), skinId: String(row.skinId), displayName: row.displayName });
                    }
                }
                for (const row of fullCatalog || []) {
                    const shipId = String(row.shipId);
                    if (!projected.has(shipId) && !this.compactPortraitCandidates(shipId, [], row.portraitPath).length) {
                        missing.push({ shipId, skinId: null, displayName: row.displayName || this.fullDockNames?.[shipId] || shipId });
                    }
                }
                return missing;
            },

        compactPortraitCandidates(shipId, installedSkins = [], fallbackPath = null) {
                const id = String(shipId);
                const candidates = [];
                const add = path => {
                    if (typeof path !== 'string' || !path) return;
                    if (!this.isCompactPortraitPath(path)) return;
                    if (!candidates.includes(path)) candidates.push(path);
                };
                for (const skin of installedSkins || []) {
                    if (skin.dockPortraitAvailable === true) add(skin.dockPortraitPath);
                }
                add(fallbackPath);
                for (const skin of installedSkins || []) {
                    if (skin.folder) add(`assets/${skin.folder}/icon.png`);
                }
                return candidates.slice(0, 4);
            },

        dockDecorationForShip(shipId, skins = []) {
                const id = String(shipId);
                const direct = this.fullDockDecorations?.[id] || this.dockDecorations?.[id] || {};
                if (Object.keys(direct).length) return direct;
                // Alternate/event skin IDs can share an exact prefab with a normal JP
                // ship. Reuse only that ship's verified decoration set. Unknown
                // special IDs stay neutral below.
                const model = skins.map(skin => skin.prefab && this.spineCatalog?.get(String(skin.prefab)))
                    .find(candidate => candidate?.jpSkins?.some(row => String(row.shipId) === id));
                const alias = model?.jpSkins?.filter(row =>
                    Array.isArray(row.matchedFields) && row.matchedFields.includes('painting')
                ).map(row => String(row.shipId)).find(candidate => this.fullDockDecorations?.[candidate]);
                return alias ? (this.fullDockDecorations[alias] || {}) : {};
            },

        dockPortraitResolution(shipId, installedSkins, fallbackPath) {
                const id = String(shipId);
                const skins = this.unifiedSkinsForShip(id);
                const preferred = this.preferredSkin(id, skins);
                const selected = preferred || skins.find(skin => skin.isDefault) || skins[0];
                const paths = this.compactPortraitPathsForSkin(selected);
                if (!selected && this.isCompactPortraitPath(fallbackPath)) paths.push(fallbackPath);

                const displayName = selected?.displayName ||
                    this.fullDockNames?.[id] || id;
                if (!paths.length) {
                    this.recordMissingDockPortrait(id, selected?.skinId || null, displayName);
                }
                return {
                    skinId: selected?.skinId || null,
                    displayName,
                    paths,
                };
            },

        recordMissingDockPortrait(shipId, skinId, displayName) {
                this.dockPortraitDiagnostics ||= [];
                const key = `${String(shipId)}:${skinId || 'unknown'}`;
                if (this.dockPortraitDiagnostics.some(item => item.key === key)) return;
                this.dockPortraitDiagnostics.push({ key, shipId: String(shipId), skinId: skinId || null, displayName });
            },

        compactPortraitPathsForSkin(skin) {
                if (!skin) return [];
                const paths = [];
                const add = path => {
                    if (typeof path !== 'string' || !path) return;
                    if (!this.isCompactPortraitPath(path)) return;
                    if (!paths.includes(path)) paths.push(path);
                };
                if (skin.dockPortraitAvailable === true) add(skin.dockPortraitPath);
                if (skin.folder) add(`assets/${skin.folder}/icon.png`);
                return paths.slice(0, 2);
            },

        isCompactPortraitPath(path) {
                return typeof path === 'string' && (
                    /^assets\/static-skins\/dock-icons\/[^/]+\.(?:png|webp|jpg|jpeg)$/i.test(path) ||
                    /^assets\/dock-full\/portraits\/[^/]+\.(?:png|webp|jpg|jpeg)$/i.test(path) ||
                    /^assets\/[^/]+\/icon\.(?:png|webp|jpg|jpeg)$/i.test(path)
                );
            },

        getDockPortraitDiagnostics() {
                return [...(this.dockPortraitDiagnostics || [])];
            },

        preferredSkin(id, skins) {
                const resolve = value => value && skins.find(skin =>
                    skin.skinId === value || skin.sourceSkinIds?.includes(value));
                const viewerKey = 'viewerDefaultSkin_' + id;
                const portraitKey = 'dockPortrait_' + id;
                const saved = preferences.getItem(viewerKey);
                const portrait = preferences.getItem(portraitKey);
                let preferred = resolve(saved) || resolve(portrait);
                const alias = this.shipAliases?.get(String(id));
                if (alias && resolve(alias.skinId)) {
                    const old = alias.legacyShipId;
                    const marker = 'migratedShip_' + old;
                    if (!preferences.getItem(marker)) {
                        const animation = 'spineAnimationEnabled_';
                        const enabled = preferences.getItem(animation + old);
                        const legacyPreferred = preferences.getItem('viewerDefaultSkin_' + old) === old ||
                            preferences.getItem('dockPortrait_' + old) === old;
                        if (enabled != null && !preferences.hasEntry(animation + alias.skinId))
                            preferences.setItem(animation + alias.skinId, enabled);
                        if (!preferences.hasEntry(viewerKey) && !preferences.hasEntry(portraitKey) &&
                            legacyPreferred) {
                            preferred = resolve(alias.skinId);
                            preferences.setItem(viewerKey, preferred.skinId);
                            preferences.setItem(portraitKey, preferred.skinId);
                        }
                        if (enabled != null || legacyPreferred) preferences.setItem(marker, '1');
                    }
                }
                return preferred;
            },

        setDockPortraitSkin(shipId, skinId) {
                const id = String(shipId);
                const skins = this.unifiedSkinsForShip(id);
                const skin = skins.find(row =>
                    row.skinId === String(skinId) || row.sourceSkinIds?.includes(String(skinId)));
                if (skinId !== null && !skin) return false;
                // Finish any one-time alias import before clearing both preference keys.
                if (skinId === null) this.preferredSkin(id, skins);
                for (const prefix of ['viewerDefaultSkin_', 'dockPortrait_']) {
                    if (skin) preferences.setItem(prefix + id, skin.skinId);
                    else preferences.removeItem(prefix + id);
                }
                const old = globalThis.document?.querySelector?.('#dockGrid .dock-card-portrait[data-ship-id="' + id + '"]');
                if (old?.parentElement) {
                    const visual = old.parentElement;
                    const portrait = this.dockPortraitResolution(id);
                    const image = old.cloneNode(false);
                    old.onerror = null;
                    image.removeAttribute('src');
                    image.dataset.skinId = portrait.skinId || '';
                    image.dataset.displayName = portrait.displayName;
                    delete visual.dataset.portraitUnavailable;
                    old.replaceWith(image);
                    this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
                }
                return true;
            },

        setDockPortraitImage(image, visual, paths, displayName) {
                const candidates = Array.isArray(paths) ? paths.filter(path => typeof path === 'string' && path) : [];
                let index = 0;
                image.alt = displayName;
                image.onerror = () => {
                    index += 1;
                    if (index < candidates.length) {
                        image.src = './' + candidates[index];
                        return;
                    }
                    image.onerror = null;
                    image.removeAttribute('src');
                    image.alt = 'Portrait unavailable';
                    visual.dataset.portraitUnavailable = 'true';
                    this.recordResourceRuntimeError?.({ action: 'dock-portrait', resourcePath: candidates[candidates.length - 1] || '', stage: 'image-load', errorCode: 'image-error' }, {
                        shipId: String(image.dataset.shipId || ''), skinId: String(image.dataset.skinId || ''), mode: 'dock',
                    });
                    this.recordMissingDockPortrait(image.dataset.shipId, image.dataset.skinId, image.dataset.displayName || displayName);
                };
                if (candidates.length) image.src = './' + candidates[0];
                else {
                    image.removeAttribute('src');
                    image.alt = 'Portrait unavailable';
                    visual.dataset.portraitUnavailable = 'true';
                    this.recordResourceRuntimeError?.({ action: 'dock-portrait', resourcePath: '', stage: 'mapping', errorCode: 'missing-path' }, {
                        shipId: String(image.dataset.shipId || ''), skinId: String(image.dataset.skinId || ''), mode: 'dock',
                    });
                }
            },

        setDockDensity(density, persist = true) {
                const allowed = ['large', 'medium', 'compact'];
                const selected = allowed.includes(density) ? density : 'compact';
                const dock = document.getElementById('dockView');
                if (dock) dock.dataset.density = selected;
                if (persist) preferences.setItem('dockDensity', selected);
                const controls = document.getElementById('dockDensityControls');
                if (controls) {
                    for (const button of controls.querySelectorAll('[data-dock-density]')) {
                        button.setAttribute('aria-pressed', String(button.dataset.dockDensity === selected));
                    }
                }
                return selected;
            },

        initSkinRail() {
                if (this.skinRailInitialized) return;
                this.skinRailInitialized = true;
                const rail = document.getElementById('skinRail');
                const toggle = document.getElementById('skinRailToggle');
                const content = document.getElementById('skinRailContent');
                const narrow = window.matchMedia('(max-width: 1366px)');
                const setCollapsed = collapsed => {
                    rail.classList.toggle('collapsed', collapsed);
                    content.hidden = collapsed;
                    toggle.setAttribute('aria-expanded', String(!collapsed));
                    toggle.textContent = collapsed ? '‹ Skins' : '› Skins';
                    toggle.title = collapsed ? 'Show JP skins' : 'Hide JP skins';
                    if (!collapsed) rail.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
                };
                const restore = () => {
                    const saved = preferences.getItem('viewerSkinRailCollapsed');
                    setCollapsed(saved === null ? narrow.matches : saved === 'true');
                };
                restore();
                narrow.addEventListener('change', restore);
                toggle.addEventListener('click', () => {
                    setCollapsed(!content.hidden);
                    preferences.setItem('viewerSkinRailCollapsed', String(content.hidden));
                });
                rail.addEventListener('keydown', event => {
                    if (event.key === 'Escape' && !content.hidden) {
                        toggle.click();
                        toggle.focus();
                    }
                });
            },

        staticQuotes(ship, skin) {
                const base = ship.skins.find(item => item.isDefault === true);
                const lines = new Map();
                for (const voice of base?.voices || []) {
                    lines.set(voice.key, { ...voice, specific: false, sourceSkinId: base.skinId });
                }
                for (const voice of skin.voices || []) {
                    const original = lines.get(voice.key);
                    const comparable = Boolean(original?.cue && voice.cue);
                    const specific = skin !== base && (voice.own === true || (
                        voice.own !== false && comparable && voice.cue !== original.cue
                    ));
                    lines.set(voice.key, { ...voice, specific, sourceSkinId: skin.skinId });
                }
                return Array.from(lines.values());
            },

        populateShipSkinSelect(shipId) {
                this.currentViewerShipId = String(shipId);
                const skins = this.unifiedSkinsForShip(shipId);
                const list = document.getElementById('viewerSkinList');
                const rail = document.getElementById('skinRail');
                if (rail) rail.hidden = !skins.length;
                if (!list) return;
                list.replaceChildren();
                const activeId = String(this.currentUnifiedSkinId || '');
                const preferred = this.preferredSkin(shipId, skins);
                for (const skin of skins) {
                    const row = document.createElement('div');
                    row.className = 'viewer-skin-row';
                    const choice = document.createElement('button');
                    choice.type = 'button';
                    choice.className = 'viewer-skin-choice';
                    choice.dataset.skinId = skin.skinId;
                    choice.setAttribute('aria-current', String(skin.skinId === activeId));
                    choice.textContent = skin.displayName;
                    if (skin.mode === 'live2d' || skin.mode === 'dual' || skin.mode === 'dualform') {
                        const badge = document.createElement('span');
                        badge.className = 'viewer-skin-badge';
                        badge.textContent = skin.mode === 'dualform'
                            ? ' Static / Live2D / Spine'
                            : (skin.mode === 'dual'
                            ? (skin.staticAvailable ? ' Static / Dynamic' : ' Live2D / Dynamic')
                            : ' Live2D');
                        choice.appendChild(badge);
                    }
                    choice.addEventListener('click', () => {
                        this.selectUnifiedSkin(shipId, skin.skinId);
                        list.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
                    });
                    const setDefault = document.createElement('button');
                    setDefault.type = 'button';
                    setDefault.className = 'viewer-skin-default';
                    const isDefault = preferred?.skinId === skin.skinId;
                    setDefault.setAttribute('aria-pressed', String(isDefault));
                    setDefault.textContent = isDefault ? '★' : '☆';
                    setDefault.title = (isDefault ? 'Reset to original skin' : 'Use for Viewer and Dock') + ' · ' + skin.displayName;
                    setDefault.setAttribute('aria-label', setDefault.title);
                    setDefault.addEventListener('click', () => {
                        this.setDockPortraitSkin(shipId, isDefault ? null : skin.skinId);
                        this.populateShipSkinSelect(shipId);
                        list.querySelector?.('[aria-pressed="true"]')?.focus();
                    });
                    row.append(choice, setDefault);
                    list.appendChild(row);
                }
                list.querySelector?.('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
            },

        unifiedSkinsForShip(shipId) {
                const id = String(shipId);
                if (this.unifiedSkinCache?.has(id)) return this.unifiedSkinCache.get(id);
                if (!this.domainRepository) {
                    const runtimeDomain = createRuntimeRepository({ ships: this.staticSkinCatalog || [] }, this.dockCatalog || [], { models: [] });
                    this.domainRepository = runtimeDomain.repository;
                    this.domainInputDiagnostics = runtimeDomain.inputDiagnostics;
                }
                if (!this.repositoryDockRows) {
                    const dock = this.dockCatalog || [];
                    this.shipAliases = new Map(dock.filter(row => row.legacyShipId)
                        .map(row => [String(row.shipId), row]));
                    this.repositoryDockRows = repositoryDockGroups(this.domainRepository, dock);
                }
                const domainSkins = this.domainRepository?.listSkins(id) || [];
                if (!domainSkins.length) return [];
                const domainById = new Map(domainSkins.map(skin => [String(skin.skinId), skin]));
                const staticSource = (this.staticSkinCatalog || []).find(ship => String(ship.shipId) === id);
                const prepared = staticSource ? {
                    ...staticSource,
                    skins: (staticSource.skins || []).filter(skin => domainById.has(String(skin.skinId))).map(skin => ({
                        ...skin,
                        ...projectSkinResources(domainById.get(String(skin.skinId)), skin),
                    })),
                } : null;
                const installed = [...(this.repositoryDockRows?.get(id) || [])]
                    .map(row => ({
                        ...row,
                        ...projectSkinResources(domainById.get(String(row.skinId)), row),
                    }));
                const installedById = new Map(installed.map(skin => [String(skin.skinId), skin]));
                const skins = [];
                const seen = new Set();
                const dualPair = CONFIRMED_DUALFORM_PAIRS[id];
                const preparedById = new Map((prepared?.skins || []).map(skin => [String(skin.skinId), skin]));
                const cubismSkin = dualPair && preparedById.get(dualPair.cubismSkinId);
                const spineSkin = dualPair && preparedById.get(dualPair.spineSkinId);
                const cubismLive = dualPair && installedById.get(dualPair.cubismSkinId);
                const spineLive = dualPair && installedById.get(dualPair.spineSkinId);
                const dualFormResolution = dualPair && this.domainRepository.resolvePresentation({ shipId: id, skinId: dualPair.cubismSkinId });
                const aliasContainsSpine = dualFormResolution?.sourceRefs.some(ref =>
                    String(ref.shipId) === id && String(ref.skinId) === dualPair?.spineSkinId);
                if (dualPair && aliasContainsSpine && cubismSkin && spineSkin &&
                    cubismLive?.mode !== 'spine' && cubismLive?.folder &&
                    spineLive?.mode === 'spine' && spineLive?.folder) {
                    const cubismVoices = this.staticQuotes(prepared, cubismSkin);
                    const voiceKeys = new Set(cubismVoices.map(voice => voice.key));
                    const voices = cubismVoices.concat(this.staticQuotes(prepared, spineSkin)
                        .filter(voice => !voiceKeys.has(voice.key)));
                    seen.add(dualPair.cubismSkinId);
                    seen.add(dualPair.spineSkinId);
                    skins.push({
                        shipId: id,
                        skinId: dualPair.cubismSkinId,
                        sourceSkinIds: [dualPair.cubismSkinId, dualPair.spineSkinId],
                        cubismSkinId: dualPair.cubismSkinId,
                        spineSkinId: dualPair.spineSkinId,
                        displayName: (typeof cubismSkin.name === 'string' && !cubismSkin.name.includes('?')) ?
                            cubismSkin.name : (this.fullDockNames?.[id] || id),
                        mode: 'dualform',
                        dualForm: true,
                        dualFormMode: this.dualFormModeForSkin(id, dualPair.cubismSkinId),
                        modes: ['static', 'live2d', 'spine'],
                        folder: cubismLive.folder,
                        prefab: cubismLive.prefab || cubismSkin.animationPrefab || null,
                        spineFolder: spineLive.folder,
                        spinePrefab: spineLive.prefab || spineLive.folder.split('/').pop(),
                        painting: cubismSkin.painting || null,
                        imagePath: cubismSkin.imagePath || null,
                        imageAvailable: cubismSkin.imageAvailable === true,
                        dockPortraitPath: cubismSkin.dockPortraitPath || null,
                        dockPortraitAvailable: cubismSkin.dockPortraitAvailable === true,
                        staticAvailable: cubismSkin.imageAvailable === true && Boolean(cubismSkin.imagePath),
                        dynamicAvailable: true,
                        isDefault: cubismSkin.isDefault === true,
                        voices,
                    });
                }
                for (const skin of prepared?.skins || []) {
                    const key = String(skin.skinId);
                    if (seen.has(key)) continue;
                    const live = installedById.get(key);
                    const staticAvailable = skin.imageAvailable === true && Boolean(skin.imagePath);
                    const dynamicAvailable = Boolean(live && live.mode !== 'spine' && live.folder);
                    const spinePrefab = live?.prefab || (live?.mode === 'spine' ? live.folder?.split('/').pop() : null);
                    skins.push({
                        shipId: id,
                        skinId: key,
                        sourceSkinIds: [key],
                        displayName: (typeof skin.name === 'string' && !skin.name.includes('?')) ?
                            skin.name : (this.fullDockNames?.[id] || skin.name || id),
                        mode: live?.mode === 'spine' || (key === '131172' && id === '10117') ? 'spine' :
                            (key === '9600032' && id === '960003' && live ? 'dual' :
                            (dynamicAvailable && staticAvailable ? 'dual' : (dynamicAvailable ? 'live2d' : 'static'))),
                        folder: live?.folder || null,
                        prefab: spinePrefab || skin.animationPrefab || null,
                        painting: skin.painting || null,
                        imagePath: skin.imagePath || null,
                        imageAvailable: skin.imageAvailable === true,
                        dockPortraitPath: skin.dockPortraitPath || null,
                        dockPortraitAvailable: skin.dockPortraitAvailable === true,
                        staticAvailable,
                        dynamicAvailable,
                        isDefault: skin.isDefault === true,
                        voices: dynamicAvailable && !staticAvailable ? [] : this.staticQuotes(prepared, skin)
                    });
                    seen.add(key);
                }
                for (const skin of installed) {
                    const key = String(skin.skinId);
                    if (seen.has(key)) continue;
                    skins.push({
                        shipId: id,
                        skinId: key,
                        sourceSkinIds: [key],
                        displayName: (typeof skin.displayName === 'string' && !skin.displayName.includes('?')) ?
                            skin.displayName : (this.fullDockNames?.[id] || skin.displayName || id),
                        mode: skin.mode === 'spine' ? 'spine' :
                            (key === '9600032' && id === '960003' ? 'dual' : 'live2d'),
                        folder: skin.folder,
                        prefab: skin.prefab,
                        painting: skin.painting || null,
                        imagePath: null,
                        imageAvailable: false,
                        isDefault: false,
                        voices: []
                    });
                }
                this.unifiedSkinCache?.set(id, skins);
                return skins;
            },

        dualFormModeForSkin(shipId, skinId) {
                const key = `dualFormMode_${String(shipId)}_${String(skinId)}`;
                const saved = preferences.getItem(key);
                if (DUALFORM_MODES.has(saved)) return saved;
                if (preferences.getItem('spineAnimationEnabled_' + String(CONFIRMED_DUALFORM_PAIRS[String(shipId)]?.spineSkinId || '')) === 'true') {
                    return 'spine';
                }
                return preferences.getItem('spineAnimationEnabled_' + String(skinId)) === 'false' ? 'static' : 'live2d';
            }
    });
}
