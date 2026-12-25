import { CONFIRMED_DUALFORM_PAIRS, DUALFORM_MODES } from './foundation.js';
import { createRuntimeRepository, projectSkinResources } from './domain-repository.js';

export function installCatalogMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
        async buildDockCatalog() {
                const grid = document.getElementById('dockGrid');
                const summary = document.getElementById('dockSummary');
                if (!grid) return;
                const densityControls = document.getElementById('dockDensityControls');
                const densityPreference = localStorage.getItem('dockDensity');
                this.setDockDensity(densityPreference || 'compact');
                if (densityControls) {
                    for (const button of densityControls.querySelectorAll('[data-dock-density]')) {
                        button.onclick = () => this.setDockDensity(button.dataset.dockDensity);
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
                this.fullDockCatalog = fullCatalog;
                this.fullDockNames = fullNames;
                if (!Array.isArray(this.dockCatalog)) this.dockCatalog = [];
                const grouped = window.DockCatalog.groupByShip(this.dockCatalog);
                if (!grouped.size && !fullCatalog.length) {
                    grid.replaceChildren();
                    if (summary) summary.textContent = 'No generated local Dock catalog. Prepare the local JP Dock assets first.';
                    return;
                }
                grid.replaceChildren();
                for (const [shipId, skins] of grouped) {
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
                    image.loading = 'lazy';
                    image.decoding = 'async';
                    this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
                    visual.appendChild(image);
                    appendDecorationImage(decoration?.frame, 'dock-layer-frame');
                    appendDecorationImage(decoration?.rarity, 'dock-layer-rarity');
                    appendDecorationImage(decoration?.classIcon, 'dock-layer-class');
                    appendDecorationImage(decoration?.factionIcon, 'dock-layer-faction');
                    const name = document.createElement('div');
                    name.className = 'dock-card-name';
                    name.textContent = this.dockNames[shipId] || portrait.displayName.split(' - ')[0] || portrait.displayName;
                    visual.appendChild(name);
                    const open = () => {
                        this.openDockShip(shipId);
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
                    grid.appendChild(card);
                }
                const installedIds = new Set(grouped.keys());
                for (const item of fullCatalog) {
                    const shipId = String(item.shipId);
                    if (installedIds.has(shipId)) continue;
                    const card = document.createElement('article');
                    card.className = 'dock-card dock-card-static';
                    card.dataset.shipId = shipId;
                    card.setAttribute('role', 'button');
                    const decoration = fullDecorations[shipId] || {};
                    card.classList?.add((decoration.background || decoration.frame) ? 'dock-card-decorated' : 'dock-card-neutral');
                    card.tabIndex = 0;
                    const visual = document.createElement('div');
                    visual.className = 'dock-card-visual';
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
                    const image = document.createElement('img');
                    image.className = 'dock-card-portrait';
                    image.alt = fullNames[shipId] || item.displayName;
                    image.loading = 'lazy';
                    image.decoding = 'async';
                    const portrait = this.dockPortraitResolution(shipId, [], item.portraitPath);
                    this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
                    visual.appendChild(image);
                    appendStaticLayer(decoration.frame, 'dock-layer-frame');
                    appendStaticLayer(decoration.classIcon, 'dock-layer-class');
                    appendStaticLayer(decoration.factionIcon, 'dock-layer-faction');
                    const name = document.createElement('div');
                    name.className = 'dock-card-name';
                    name.textContent = fullNames[shipId] || item.displayName;
                    visual.appendChild(name);
                    card.addEventListener('click', () => {
                        this.openDockShip(shipId);
                        this.hideDock();
                    });
                    card.addEventListener('keydown', event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            this.openDockShip(shipId);
                            this.hideDock();
                        }
                    });
                    card.append(visual);
                    grid.appendChild(card);
                }
                const totalShips = fullCatalog.length || grouped.size;
                if (summary) summary.textContent = totalShips + ' JP ships · ' + this.dockCatalog.length + ' local Live2D skins';
                this.updateQaControls();
            },

        dockDecorationForShip(shipId, skins = []) {
                const id = String(shipId);
                const direct = this.fullDockDecorations?.[id] || {};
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
                const defaultId = localStorage.getItem('viewerDefaultSkin_' + id);
                const selected = skins.find(skin => skin.skinId === defaultId);
                let preferredPaths = [];
                if (selected?.dockPortraitAvailable === true &&
                    /^assets\/static-skins\/dock-icons\/[\w-]+\.png$/.test(selected.dockPortraitPath || '')) {
                    preferredPaths = [selected.dockPortraitPath];
                    if (selected.imageAvailable === true && selected.imagePath) preferredPaths.push(selected.imagePath);
                } else if (selected?.mode === 'live2d' && selected.folder) {
                    preferredPaths = window.DockCatalog.portraitCandidates(selected.folder);
                    if (selected.imageAvailable === true && selected.imagePath) preferredPaths.push(selected.imagePath);
                }
        
                const fallbackPaths = [];
                const addExactSkinMedia = skin => {
                    if (!skin) return;
                    if (skin.dockPortraitAvailable === true && skin.dockPortraitPath) fallbackPaths.push(skin.dockPortraitPath);
                    if (skin.imageAvailable === true && skin.imagePath) fallbackPaths.push(skin.imagePath);
                    // Imported Spine packages carry the JP painting key in spine-catalog.json.
                    // Use that exact key for a cached static icon or painting. Atlas pages are
                    // deliberately excluded because they are not Dock portraits.
                    const model = skin.prefab ? this.spineCatalog?.get(String(skin.prefab)) : null;
                    const mapping = model?.jpSkins?.find(row =>
                        String(row.shipId) === id && String(row.skinId) === String(skin.skinId)
                    );
                    const painting = mapping?.painting;
                    if (painting && /^[\w-]+$/.test(painting)) {
                        fallbackPaths.push(`assets/static-skins/dock-icons/${painting}.png`);
                        fallbackPaths.push(`assets/static-skins/images/${painting}.png`);
                    }
                };
                addExactSkinMedia(selected);
                if (installedSkins.length) {
                    const folders = installedSkins.map(skin => skin.folder);
                    const legacyFolder = window.DockCatalog.getPreference(
                        localStorage, 'dockPortrait_' + id, installedSkins[0].folder, folders
                    );
                    fallbackPaths.push(...window.DockCatalog.portraitCandidates(legacyFolder));
                    installedSkins.forEach(addExactSkinMedia);
                }
                if (fallbackPath) fallbackPaths.push(fallbackPath);
                const staticShip = (this.staticSkinCatalog || []).find(ship => String(ship.shipId) === id);
                const staticSkins = staticShip?.skins || [];
                const chosenStatic = staticSkins.find(skin => String(skin.skinId) === String(selected?.skinId)) ||
                    staticSkins.find(skin => skin.isDefault) || staticSkins[0];
                for (const skin of [chosenStatic, ...staticSkins]) {
                    if (skin?.dockPortraitAvailable === true && skin.dockPortraitPath) fallbackPaths.push(skin.dockPortraitPath);
                    if (skin?.imageAvailable === true && skin.imagePath) fallbackPaths.push(skin.imagePath);
                }
        
                const displayName = selected?.displayName ||
                    installedSkins[0]?.displayName || this.fullDockNames?.[id] || id;
                return {
                    skinId: selected?.skinId || null,
                    displayName,
                    paths: [...new Set([...preferredPaths, ...fallbackPaths])],
                };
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
                };
                if (candidates.length) image.src = './' + candidates[0];
                else {
                    image.removeAttribute('src');
                    image.alt = 'Portrait unavailable';
                    visual.dataset.portraitUnavailable = 'true';
                }
            },

        setDockDensity(density) {
                const allowed = ['large', 'medium', 'compact'];
                const selected = allowed.includes(density) ? density : 'compact';
                const dock = document.getElementById('dockView');
                if (dock) dock.dataset.density = selected;
                localStorage.setItem('dockDensity', selected);
                const controls = document.getElementById('dockDensityControls');
                if (controls) {
                    for (const button of controls.querySelectorAll('[data-dock-density]')) {
                        button.setAttribute('aria-pressed', String(button.dataset.dockDensity === selected));
                    }
                }
                return selected;
            },

        handleQaKeydown(event) {
                if (!this.qaModeEnabled || event.altKey || event.ctrlKey || event.metaKey) return false;
                if (!this.isQaShipOpen()) return false;
                const target = event.target;
                if (!document.getElementById('qaReportForm')?.hidden) return false;
                if (document.getElementById('charModal')?.classList.contains('open') ||
                    document.querySelector('dialog[open], [role="dialog"].open, .modal.open')) return false;
                if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
                    target.tagName === 'SELECT' || target.tagName === 'BUTTON' || target.tagName === 'A' || target.isContentEditable ||
                    target.closest?.('button, a, [role="button"], [contenteditable="true"]') ||
                    document.getElementById('qaReportForm')?.contains(target))) return false;
                const key = String(event.key).toLowerCase();
                if (!['arrowleft', 'a', 'arrowright', 'd', 'arrowup', 'w', 'arrowdown', 's'].includes(key)) return false;
                const moved = key === 'arrowleft' || key === 'a' ? this.qaNavigate(-1) :
                    key === 'arrowright' || key === 'd' ? this.qaNavigate(1) :
                    this.qaNavigateSkin(key === 'arrowup' || key === 'w' ? -1 : 1);
                if (moved) event.preventDefault();
                return moved;
            },

        qaShipIds() {
                const ids = [];
                const seen = new Set();
                const add = row => {
                    if (!row || row.shipId === undefined || row.shipId === null) return;
                    const id = String(row.shipId);
                    if (!id || seen.has(id)) return;
                    seen.add(id);
                    ids.push(id);
                };
                // Match buildDockCatalog card order: installed groups first in
                // dock-catalog order, followed by remaining full Dock rows.
                for (const row of this.dockCatalog || []) add(row);
                for (const row of this.fullDockCatalog || []) add(row);
                for (const row of this.staticSkinCatalog || []) add(row);
                return ids;
            },

        qaReports() {
                try {
                    const records = JSON.parse(localStorage.getItem('manualQaReports') || '[]');
                    return Array.isArray(records) ? records.filter(item => item && typeof item === 'object') : [];
                } catch (_) { return []; }
            },

        setQaMode(enabled) {
                this.qaModeEnabled = Boolean(enabled);
                localStorage.setItem('qaModeEnabled', String(this.qaModeEnabled));
                const ids = this.qaShipIds();
                if (this.qaModeEnabled && this.currentViewerShipId) {
                    this.qaShipIndex = Math.max(0, ids.indexOf(String(this.currentViewerShipId)));
                }
                this.updateQaControls();
            },

        updateQaControls() {
                const enabled = Boolean(this.qaModeEnabled);
                const shipOpen = this.isQaShipOpen();
                const ids = this.qaShipIds();
                const index = ids.indexOf(String(this.currentViewerShipId || ''));
                const status = document.getElementById('qaModeStatus');
                const navigation = document.getElementById('qaModeNavigation');
                const reportButton = document.getElementById('qaReportButton');
                const exportButton = document.getElementById('qaExportReportsButton');
                const reports = this.qaReports();
                if (status) {
                    status.hidden = !enabled || !shipOpen;
                    status.textContent = index >= 0 ? `Ship ${index + 1} / ${ids.length}` : `Ship — / ${ids.length}`;
                }
                if (navigation) navigation.hidden = !enabled || !shipOpen;
                const previous = document.getElementById('qaPreviousButton');
                const next = document.getElementById('qaNextButton');
                if (previous) previous.disabled = index <= 0;
                if (next) next.disabled = index < 0 || index >= ids.length - 1;
                if (reportButton) reportButton.hidden = !enabled || !shipOpen || index < 0;
                const reference = document.getElementById('qaCurrentReference');
                const skin = this.unifiedSkinsForShip(this.currentViewerShipId || '')
                    .find(item => String(item.skinId) === String(this.currentUnifiedSkinId || ''));
                if (reference) reference.hidden = !enabled || !shipOpen || index < 0;
                const assign = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value || '—'; };
                assign('qaCurrentShipId', index >= 0 ? String(this.currentViewerShipId) : '—');
                assign('qaCurrentSkinId', skin?.skinId || '—');
                assign('qaCurrentSourceSkinIds', skin?.sourceSkinIds?.join(', ') || skin?.skinId || '—');
                assign('qaCurrentPrefab', skin?.prefab || '—');
                assign('qaCurrentMode', skin?.mode || (index >= 0 ? 'unprepared' : '—'));
                if (exportButton) exportButton.hidden = !enabled || reports.length === 0;
                this.renderQaReports();
            },

        qaNavigate(direction) {
                if (!this.isQaShipOpen()) return false;
                const ids = this.qaShipIds();
                if (!ids.length) return false;
                const current = ids.indexOf(String(this.currentViewerShipId || ''));
                const start = current >= 0 ? current : Math.min(this.qaShipIndex, ids.length - 1);
                const next = start + Math.sign(Number(direction));
                if (next < 0 || next >= ids.length) return false;
                this.qaOpenShip(ids[next]);
                return true;
            },

        qaNavigateSkin(direction) {
                if (!this.isQaShipOpen()) return false;
                const skins = this.unifiedSkinsForShip(String(this.currentViewerShipId));
                if (skins.length < 2) return false;
                const current = skins.findIndex(skin => String(skin.skinId) === String(this.currentUnifiedSkinId));
                const start = current >= 0 ? current : 0;
                const next = (start + Math.sign(Number(direction)) + skins.length) % skins.length;
                this.selectUnifiedSkin(String(this.currentViewerShipId), skins[next].skinId);
                this.updateQaControls();
                return true;
            },

        isQaShipOpen() {
                return Boolean(this.qaModeEnabled && this.currentViewerShipId &&
                    document.getElementById('dockView')?.hidden === true);
            },

        qaOpenShip(shipId) {
                const id = String(shipId);
                const ids = this.qaShipIds();
                this.qaShipIndex = Math.max(0, ids.indexOf(id));
                const skins = this.unifiedSkinsForShip(id);
                const saved = localStorage.getItem('viewerDefaultSkin_' + id);
                const skin = skins.find(item => item.skinId === saved) || skins.find(item => item.isDefault) || skins[0];
                if (skin) this.selectUnifiedSkin(id, skin.skinId);
                else this.loadDockPortraitFallback(id);
                this.updateQaControls();
                return Boolean(skin);
            },

        qaAutoEnableSpine(skin) {
                if (!this.qaModeEnabled || !skin || !['spine', 'dual'].includes(skin.mode)) return;
                const revision = this.modeIntentRevision;
                const checkbox = document.getElementById('spineAnimationCheckbox');
                if (checkbox) checkbox.checked = true;
                // QA activation is transient. It intentionally bypasses the persisted
                // preference so existing Dynamic settings remain untouched.
                this.setSpineAnimationEnabled(true, { persist: false, qa: true, revision });
            },

        toggleQaReportForm(show) {
                const form = document.getElementById('qaReportForm');
                if (form) form.hidden = !show;
                if (show) document.getElementById('qaReportDescription')?.focus();
            },

        saveQaReport() {
                const description = document.getElementById('qaReportDescription')?.value.trim();
                const category = document.getElementById('qaReportCategory')?.value || '';
                const validation = document.getElementById('qaReportValidation');
                const fail = message => {
                    if (validation) { validation.textContent = message; validation.hidden = false; }
                    document.getElementById('qaReportDescription')?.focus();
                    return false;
                };
                if (!category && !description) return fail('Choose a category or describe the problem.');
                if (category === 'other' && !description) return fail('Add a description for “Другая проблема”.');
                if (validation) { validation.textContent = ''; validation.hidden = true; }
                const id = String(this.currentViewerShipId || '');
                const skin = this.unifiedSkinsForShip(id).find(item => item.skinId === String(this.currentUnifiedSkinId || '')) || null;
                const reference = this.qaReferenceValues();
                const record = {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    createdAt: new Date().toISOString(),
                    shipId: reference.shipId,
                    shipName: this.fullDockNames?.[id] || this.dockNames?.[id] || skin?.displayName || id || null,
                    skinId: reference.skinId,
                    ...(skin?.dualForm ? { sourceSkinIds: reference.sourceSkinIds } : {}),
                    ...(skin?.dualForm ? { cubismSkinId: reference.cubismSkinId, spineSkinId: reference.spineSkinId } : {}),
                    skinName: skin?.displayName || null,
                    prefab: reference.prefab,
                    mode: reference.mode,
                    category: category || null,
                    description,
                };
                const records = this.qaReports();
                records.push(record);
                localStorage.setItem('manualQaReports', JSON.stringify(records));
                document.getElementById('qaReportDescription').value = '';
                document.getElementById('qaReportCategory').value = '';
                this.toggleQaReportForm(false);
                this.updateQaControls();
                return true;
            },

        qaReferenceValues() {
                const shipId = String(this.currentViewerShipId || '');
                const skin = this.unifiedSkinsForShip(shipId).find(item =>
                    String(item.skinId) === String(this.currentUnifiedSkinId || '')
                ) || null;
                const skinId = skin?.skinId || null;
                const sourceSkinIds = skin?.sourceSkinIds || (skinId ? [skinId] : []);
                const sourceDetail = skin?.dualForm ? ` sourceSkinIds=${sourceSkinIds.join(',')}` : '';
                return {
                    shipId: shipId || null,
                    skinId,
                    sourceSkinIds,
                    cubismSkinId: skin?.cubismSkinId || null,
                    spineSkinId: skin?.spineSkinId || null,
                    prefab: skin?.prefab || null,
                    mode: skin?.mode || (shipId ? 'unprepared' : null),
                    reference: `shipId=${shipId || '?'} skinId=${skinId || '?'}${sourceDetail} prefab=${skin?.prefab || '?'} type=${skin?.mode || (shipId ? 'unprepared' : '?')}`,
                };
            },

        async copyQaValue(kind) {
                const values = this.qaReferenceValues();
                const value = kind === 'shipId' ? values.shipId : kind === 'skinId' ? values.skinId : values.reference;
                if (!value) return false;
                try {
                    await navigator.clipboard.writeText(String(value));
                    return true;
                } catch (_) {
                    const field = document.createElement('textarea');
                    field.value = String(value);
                    field.style.position = 'fixed';
                    field.style.opacity = '0';
                    document.body.appendChild(field);
                    field.select();
                    const copied = document.execCommand('copy');
                    field.remove();
                    return copied;
                }
            },

        renderQaReports() {
                const container = document.getElementById('qaReportList');
                if (!container) return;
                const records = this.qaReports();
                container.hidden = records.length === 0;
                if (container.replaceChildren) container.replaceChildren();
                else container.innerHTML = '';
                for (const record of records) {
                    const item = document.createElement('div');
                    item.className = 'qa-report-item';
                    const summary = document.createElement('span');
                    summary.textContent = `${record.shipName || record.shipId || 'Unknown ship'} · ${record.skinName || record.skinId || 'No skin'} — ${record.description}`;
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.textContent = 'Delete';
                    remove.addEventListener('click', () => {
                        localStorage.setItem('manualQaReports', JSON.stringify(this.qaReports().filter(value => value.id !== record.id)));
                        this.updateQaControls();
                    });
                    item.append(summary, remove);
                    container.appendChild(item);
                }
            },

        exportQaReports() {
                const payload = { schemaVersion: 1, exportedAt: new Date().toISOString(), reports: this.qaReports() };
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `azurlane-viewer-qa-${new Date().toISOString().slice(0, 10)}.json`;
                link.click();
                URL.revokeObjectURL(url);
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
                    const saved = localStorage.getItem('viewerSkinRailCollapsed');
                    setCollapsed(saved === null ? narrow.matches : saved === 'true');
                };
                restore();
                narrow.addEventListener('change', restore);
                toggle.addEventListener('click', () => {
                    setCollapsed(!content.hidden);
                    localStorage.setItem('viewerSkinRailCollapsed', String(content.hidden));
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
                    const savedDefault = localStorage.getItem('viewerDefaultSkin_' + shipId);
                    const isDefault = savedDefault === skin.skinId || skin.sourceSkinIds?.includes(savedDefault);
                    setDefault.setAttribute('aria-pressed', String(isDefault));
                    setDefault.textContent = isDefault ? '★' : '☆';
                    setDefault.title = 'Use as default for this ship · ' + skin.displayName;
                    setDefault.setAttribute('aria-label', setDefault.title);
                    setDefault.addEventListener('click', () => {
                        localStorage.setItem('viewerDefaultSkin_' + shipId, skin.skinId);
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
                const domainSkins = this.domainRepository?.listSkins(id) || [];
                if (!domainSkins.length) return [];
                const domainById = new Map(domainSkins.map(skin => [String(skin.skinId), skin]));
                const staticSource = (this.staticSkinCatalog || []).find(ship => String(ship.shipId) === id);
                const prepared = staticSource ? {
                    ...staticSource,
                    skins: (staticSource.skins || []).filter(skin => domainById.has(String(skin.skinId))).map(skin => ({
                        ...skin,
                        ...projectSkinResources(domainById.get(String(skin.skinId))),
                    })),
                } : null;
                const installed = (this.dockCatalog || [])
                    .filter(skin => String(skin.shipId) === id && domainById.has(String(skin.skinId)))
                    .map(skin => ({ ...skin, ...projectSkinResources(domainById.get(String(skin.skinId))) }));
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
                return skins;
            },

        dualFormModeForSkin(shipId, skinId) {
                const key = `dualFormMode_${String(shipId)}_${String(skinId)}`;
                const saved = localStorage.getItem(key);
                if (DUALFORM_MODES.has(saved)) return saved;
                if (localStorage.getItem('spineAnimationEnabled_' + String(CONFIRMED_DUALFORM_PAIRS[String(shipId)]?.spineSkinId || '')) === 'true') {
                    return 'spine';
                }
                return localStorage.getItem('spineAnimationEnabled_' + String(skinId)) === 'false' ? 'static' : 'live2d';
            }
    });
}
