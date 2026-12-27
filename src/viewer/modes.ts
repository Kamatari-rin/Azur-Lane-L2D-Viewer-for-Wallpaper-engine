// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
import { preferences } from './preferences.js';
import { releaseLiveModel } from './live-model-lifetime.js';
import { CONFIRMED_DUALFORM_PAIRS, DUALFORM_MODES } from './foundation.js';
import { parseSkinTransform } from './skin-transform.js';

export function installModesMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
        openDockShip(shipId) {
                const id = this.canonicalViewerShipId(shipId);
                if (id !== String(shipId) && this.selectUnifiedSkin(id, shipId)) return;
                const skins = this.unifiedSkinsForShip(id);
                const skin = this.preferredSkin(id, skins) || skins.find(item => item.isDefault) || skins[0];
                if (skin) {
                    this.selectUnifiedSkin(id, skin.skinId);
                    return;
                }
                this.loadDockPortraitFallback(id);
            },

        selectUnifiedSkin(shipId, skinId) {
                const id = this.canonicalViewerShipId(shipId);
                const legacy = this.shipAliases?.get(id);
                const requestedSkin = legacy && String(skinId) === String(legacy.legacyShipId) ? legacy.skinId : String(skinId);
                const skin = this.unifiedSkinsForShip(id).find(item =>
                    item.skinId === requestedSkin || item.sourceSkinIds?.includes(requestedSkin));
                if (!skin) return false;
                this.transformEditor?.attach();
                this.viewerGeneration += 1;
                const modeIntentRevision = ++this.modeIntentRevision;
                this.currentUnifiedSkinId = skin.skinId;
                this.currentViewerShipId = id;
                this.stopSpinePainting();
                const animationControl = document.getElementById('spineAnimationControl');
                if (animationControl) animationControl.hidden = !['spine', 'dual', 'dualform'].includes(skin.mode);
                const dualFormModeControl = document.getElementById('dualFormModeControl');
                if (dualFormModeControl) dualFormModeControl.hidden = skin.mode !== 'dualform';
                if (skin.mode !== 'dualform') this.currentDualFormMode = null;
                if (skin.mode === 'dualform') {
                    this.selectDualFormMode(this.dualFormModeForSkin(id, skin.skinId));
                    this.updateQaControls();
                    return true;
                }
                if (animationControl) animationControl.hidden = skin.mode !== 'spine' && skin.mode !== 'dual';
                if (skin.mode === 'live2d' && skin.folder) {
                    this.currentStaticSkin = null;
                    document.body.classList.remove('static-viewer-mode');
                    document.getElementById('staticViewerPainting').hidden = true;
                    document.getElementById('staticViewerNotice').hidden = true;
                    document.querySelector('.Canvas').style.visibility = 'visible';
                    this.loadCharacter(skin.folder, skin);
                    this.updateQaControls();
                    return true;
                }
                if (skin.mode === 'dual' && skin.folder && skin.staticAvailable && !(
                    id === '960003' && skin.skinId === '9600032'
                )) {
                    this.currentStaticSkin = null;
                    this.selectedDualSkinFolder = skin.folder;
                    document.body.classList.remove('static-viewer-mode');
                    this.showSpineAnimationControl('', 'Static / Dynamic');
                    const saved = preferences.getItem('spineAnimationEnabled_' + skin.skinId) !== 'false';
                    const checkbox = document.getElementById('spineAnimationCheckbox');
                    if (checkbox) checkbox.checked = saved;
                    if (saved) {
                        Promise.resolve(this.loadCharacter(skin.folder, skin)).catch(() => {
                            if (this.modeIntentRevision === modeIntentRevision &&
                                this.currentViewerShipId === id && this.currentUnifiedSkinId === skin.skinId) {
                                this.showSpineAnimationControl('Live2D is unavailable. Showing the static illustration.', 'Static / Dynamic');
                                this.loadStaticShipSkin(id, skin);
                                this.showSpineAnimationControl('Live2D is unavailable. Showing the static illustration.', 'Static / Dynamic');
                            }
                        });
                    } else {
                        this.loadStaticShipSkin(id, skin);
                        this.showSpineAnimationControl('', 'Static / Dynamic');
                    }
                    this.updateQaControls();
                    return true;
                }
                if (skin.mode === 'dual' && skin.folder) {
                    this.currentStaticSkin = null;
                    this.selectedDualSkinFolder = skin.folder;
                    document.body.classList.remove('static-viewer-mode');
                    this.showSpineAnimationControl('', 'Live2D / Dynamic');
                    const saved = this.qaModeEnabled || preferences.getItem('spineAnimationEnabled_' + skin.skinId) === 'true';
                    const checkbox = document.getElementById('spineAnimationCheckbox');
                    if (checkbox) checkbox.checked = saved;
                    Promise.resolve(this.loadCharacter(skin.folder, skin)).then(() => {
                        if (this.modeIntentRevision !== modeIntentRevision ||
                            this.currentViewerShipId !== id || this.currentUnifiedSkinId !== skin.skinId ||
                            document.getElementById('spineAnimationCheckbox')?.checked !== saved ||
                            (!this.qaModeEnabled && (preferences.getItem('spineAnimationEnabled_' + skin.skinId) === 'true') !== saved)) return;
                        this.showSpineAnimationControl('', 'Live2D / Dynamic');
                        if (saved) this.setSpineAnimationEnabled(true, { persist: !this.qaModeEnabled, qa: this.qaModeEnabled });
                    }).catch(() => {
                        if (this.modeIntentRevision === modeIntentRevision &&
                            this.currentViewerShipId === id && this.currentUnifiedSkinId === skin.skinId) {
                            this.showSpineAnimationControl('Live2D is unavailable.', 'Live2D / Dynamic');
                        }
                    });
                    this.updateQaControls();
                    return true;
                }
                if (skin.mode === 'spine') {
                    this.loadStaticShipSkin(id, skin);
                    this.showSpineAnimationControl();
                    const saved = preferences.getItem('spineAnimationEnabled_' + skin.skinId) === 'true';
                    const checkbox = document.getElementById('spineAnimationCheckbox');
                    if (this.qaModeEnabled) {
                        if (checkbox) checkbox.checked = false;
                        this.qaAutoEnableSpine(skin);
                    } else {
                        if (checkbox) checkbox.checked = saved;
                        this.setSpineAnimationEnabled(saved);
                    }
                    this.updateQaControls();
                    return true;
                }
                this.loadStaticShipSkin(id, skin);
                this.updateQaControls();
                return true;
            },

        canonicalViewerShipId(shipId) {
                const id = String(shipId);
                return this.dockCatalog?.find(row => row.legacyShipId && String(row.legacyShipId) === id)?.shipId || id;
            },

        selectDualFormMode(mode) {
                const id = String(this.currentViewerShipId || '');
                const skin = this.unifiedSkinsForShip(id).find(item => item.skinId === String(this.currentUnifiedSkinId || ''));
                if (!skin || skin.mode !== 'dualform' || !DUALFORM_MODES.has(mode)) return false;
                this.transformEditor?.attach();
                const revision = ++this.modeIntentRevision;
                ++this.viewerGeneration;
                this.currentDualFormMode = mode;
                preferences.setItem(`dualFormMode_${id}_${skin.skinId}`, mode);
                this.stopSpinePainting();
                const modeControl = document.getElementById('dualFormModeControl');
                const modeSelect = document.getElementById('dualFormModeSelect');
                if (modeControl) modeControl.hidden = false;
                if (modeSelect) modeSelect.value = mode;
                this.showSpineAnimationControl('', 'Static / Live2D / Spine');
                if (mode === 'static') {
                    this.loadStaticShipSkin(id, skin);
                    this.showSpineAnimationControl('', 'Static / Live2D / Spine');
                    return true;
                }
                if (mode === 'live2d') {
                    this.currentStaticSkin = null;
                    document.body.classList.remove('static-viewer-mode');
                    document.getElementById('staticViewerPainting').hidden = true;
                    document.getElementById('staticViewerNotice').hidden = true;
                    document.querySelector('.Canvas').style.visibility = 'visible';
                    const isCurrent = () => this.modeIntentRevision === revision &&
                        this.currentViewerShipId === id && this.currentUnifiedSkinId === skin.skinId &&
                        this.currentDualFormMode === mode;
                    const fallbackToStatic = () => {
                        if (!isCurrent()) return;
                        this.currentDualFormMode = 'static';
                        preferences.setItem(`dualFormMode_${id}_${skin.skinId}`, 'static');
                        const currentSelect = document.getElementById('dualFormModeSelect');
                        if (currentSelect) currentSelect.value = 'static';
                        this.setDualFormLegacyCheckboxHidden(true);
                        this.loadStaticShipSkin(id, skin);
                        this.showSpineAnimationControl('Live2D unavailable. Showing Static.', 'Static / Live2D / Spine');
                    };
                    let loadResult;
                    try {
                        loadResult = this.loadCharacter(skin.folder, skin);
                    } catch (_) {
                        fallbackToStatic();
                        return true;
                    }
                    Promise.resolve(loadResult).then(() => {
                        if (isCurrent()) this.showSpineAnimationControl('', 'Static / Live2D / Spine');
                    }).catch(() => fallbackToStatic());
                    return true;
                }
                this.loadStaticShipSkin(id, skin);
                this.currentDualFormMode = 'spine';
                const checkbox = document.getElementById('spineAnimationCheckbox');
                if (checkbox) checkbox.checked = false;
                this.setSpineAnimationEnabled(true, { persist: false, dualForm: true, revision });
                return true;
            },

        showSpineAnimationControl(message = '', label = 'Animation') {
                const control = document.getElementById('spineAnimationControl');
                const status = document.getElementById('spineAnimationStatus');
                const labelNode = document.getElementById('spineAnimationLabel');
                const legacyToggle = document.getElementById('spineAnimationLegacyToggle');
                if (control) control.hidden = false;
                if (status) status.textContent = message;
                if (labelNode) labelNode.textContent = label;
                if (legacyToggle) legacyToggle.hidden = this.currentDualFormMode !== null && this.currentDualFormMode !== undefined;
            },

        setDualFormLegacyCheckboxHidden(hidden) {
                const legacyToggle = document.getElementById('spineAnimationLegacyToggle');
                const checkbox = document.getElementById('spineAnimationCheckbox');
                if (legacyToggle) legacyToggle.hidden = Boolean(hidden);
                if (hidden && checkbox) checkbox.checked = false;
            },

        stopSpinePainting() {
                if (this.spinePainting) {
                    this.spinePainting.dispose();
                    this.spinePainting = null;
                }
                this.spinePaintingEnabled = false;
                const checkbox = document.getElementById('spineAnimationCheckbox');
                if (checkbox) checkbox.checked = false;
                this.setDualFormLegacyCheckboxHidden(this.currentDualFormMode !== null && this.currentDualFormMode !== undefined);
                const canvas = this.app?.view;
                if (canvas) canvas.style.visibility = '';
                const control = document.getElementById('spineAnimationControl');
                if (control) control.hidden = true;
            },

        resolveGoldenHindFolder() {
                const selected = (this.dockCatalog || []).find(item =>
                    String(item.shipId) === '960003' && String(item.skinId) === '9600032' &&
                    typeof item.folder === 'string' && item.folder
                );
                return selected?.folder || this.selectedDualSkinFolder || null;
            },

        setSpineAnimationEnabled(enabled, options = {}) {
                const generation = ++this.viewerGeneration;
                const modeIntentRevision = ++this.modeIntentRevision;
                const skinId = String(this.currentUnifiedSkinId || '');
                const isLaffeySpine = this.currentViewerShipId === '10117' && skinId === '131172';
                const isGoldenHindDual = this.currentViewerShipId === '960003' && skinId === '9600032';
                const selectedSkin = this.unifiedSkinsForShip(this.currentViewerShipId || '').find(item => item.skinId === skinId);
                const isStaticDynamic = selectedSkin?.staticAvailable === true &&
                    selectedSkin.dynamicAvailable === true && selectedSkin.mode === 'dual' &&
                    Boolean(selectedSkin.folder) && !isGoldenHindDual;
                const isDualFormSpine = selectedSkin?.mode === 'dualform' &&
                    this.currentDualFormMode === 'spine' && Boolean(selectedSkin.spinePrefab);
                const isImportedSpine = (selectedSkin?.mode === 'spine' && selectedSkin.prefab) || isDualFormSpine;
                const checkbox = document.getElementById('spineAnimationCheckbox');
                if (!isLaffeySpine && !isGoldenHindDual && !isImportedSpine && !isStaticDynamic) {
                    if (checkbox) checkbox.checked = false;
                    return;
                }
                this.transformEditor?.attach();
                const on = Boolean(enabled);
                if (checkbox) checkbox.checked = isDualFormSpine ? false : on;
                if (options.persist !== false) preferences.setItem('spineAnimationEnabled_' + skinId, String(on));
                const controlLabel = isDualFormSpine ? 'Static / Live2D / Spine' :
                    (isStaticDynamic ? 'Static / Dynamic' : (isGoldenHindDual ? 'Live2D / Dynamic' : 'Animation'));
                this.showSpineAnimationControl(on ? (isStaticDynamic ? 'Loading local Dynamic model…' : 'Loading local Spine animation…') : '', controlLabel);
                this.spinePaintingEnabled = on;
                if (isStaticDynamic) {
                    const fallbackShipId = String(this.currentViewerShipId);
                    if (!on) {
                        this.stopSpinePainting();
                        this.stopStaticViewerPlayback();
                        this.loadStaticShipSkin(fallbackShipId, selectedSkin);
                        this.showSpineAnimationControl('', 'Static / Dynamic');
                        return;
                    }
                    Promise.resolve(this.loadCharacter(selectedSkin.folder, selectedSkin)).then(() => {
                        if (this.modeIntentRevision === modeIntentRevision &&
                            this.currentViewerShipId === fallbackShipId &&
                            this.currentUnifiedSkinId === skinId) {
                            this.showSpineAnimationControl('', 'Static / Dynamic');
                        }
                    }).catch(() => {
                        if (this.modeIntentRevision === modeIntentRevision && this.currentUnifiedSkinId === skinId) {
                            this.showSpineAnimationControl('Live2D is unavailable. Showing the static illustration.', 'Static / Dynamic');
                            this.loadStaticShipSkin(fallbackShipId, selectedSkin);
                            this.showSpineAnimationControl('Live2D is unavailable. Showing the static illustration.', 'Static / Dynamic');
                        }
                    });
                    return;
                }
                if (!on) {
                    this.stopSpinePainting();
                    this.stopStaticViewerPlayback();
                    if (options.persist !== false) preferences.setItem('spineAnimationEnabled_' + skinId, 'false');
                    if (isGoldenHindDual) {
                        const folder = this.resolveGoldenHindFolder();
                        if (!folder) {
                            this.fallbackSpinePainting('Golden Hind Live2D package is unavailable.');
                            return;
                        }
                        Promise.resolve(this.loadCharacter(folder, selectedSkin)).then(() => {
                            if (this.modeIntentRevision === modeIntentRevision &&
                                this.currentViewerShipId === '960003' && this.currentUnifiedSkinId === '9600032' &&
                                document.getElementById('spineAnimationCheckbox')?.checked === false &&
                                preferences.getItem('spineAnimationEnabled_9600032') !== 'true') {
                                this.showSpineAnimationControl('', 'Live2D / Dynamic');
                            }
                        }).catch(() => {
                            if (this.modeIntentRevision === modeIntentRevision) {
                                this.showSpineAnimationControl('Live2D is unavailable.', 'Live2D / Dynamic');
                            }
                        });
                        return;
                    }
                    const painting = document.getElementById('staticViewerPainting');
                    if (painting) painting.hidden = false;
                    document.querySelector('.Canvas').style.visibility = 'hidden';
                    this.attachStaticTransform(this.currentViewerShipId, skinId);
                    this.showSpineAnimationControl();
                    if (options.qa && this.currentUnifiedSkinId === skinId) this.qaOpenShip(this.qaShipIds()[this.qaShipIndex]);
                    return;
                }

                const adapterClass = window.SpinePaintingAdapter;
                if (!adapterClass) {
                    this.fallbackSpinePainting('Spine adapter is unavailable.');
                    return;
                }
                if (isGoldenHindDual) {
                    this.stopStaticViewerPlayback();
                    const folder = this.resolveGoldenHindFolder();
                    if (!folder) {
                        this.fallbackSpinePainting('Golden Hind Dynamic resources are unavailable.');
                        return;
                    }
                    this.clearModelForStaticView();
                    this.currentCharFolder = folder;
                    this.currentStaticSkin = null;
                    this.spinePaintingEnabled = true;
                    if (checkbox) checkbox.checked = true;
                    document.body.classList.remove('static-viewer-mode');
                }
                const importedPackage = isImportedSpine ? this.spineCatalog?.get(String(isDualFormSpine ? selectedSkin.spinePrefab : selectedSkin.prefab)) : null;
                if (isImportedSpine && !importedPackage) {
                    this.fallbackSpinePainting('Spine package catalog is unavailable.');
                    return;
                }
                const canvas = document.createElement('canvas');
                canvas.className = 'spine-painting-canvas';
                canvas.setAttribute('aria-hidden', 'true');
                document.querySelector('.Canvas').appendChild(canvas);
                const descriptor = isImportedSpine ? {
                    layers: importedPackage.layers,
                    animation: 'normal',
                    loop: true,
                    camera: { fitBounds: true, zoomFactor: 0.85, invertY: false, padding: 0.88 }
                } : (isGoldenHindDual ? window.SpinePaintingDescriptors?.goldenHind :
                    window.SpinePaintingDescriptors?.laffey);
                const assetRoot = isImportedSpine ? `./assets/${importedPackage.folder}/` :
                    (isGoldenHindDual ? './assets/spine-probe/jinluhao_4/' : './assets/spine-probe/lafei_12/');
                const adapter = new adapterClass(canvas, assetRoot, descriptor);
                const transformKey = this.transformKey(this.currentViewerShipId, skinId, 'spine');
                if (transformKey) adapter.setUserTransform?.(parseSkinTransform(preferences.getItem(transformKey)));
                this.spinePainting = adapter;
                adapter.onContextLost = () => {
                    if (this.viewerGeneration === generation && this.spinePainting === adapter) {
                        this.fallbackSpinePainting('WebGL was lost. Showing the static illustration.');
                    }
                };
                document.querySelector('.Canvas').style.visibility = 'visible';
                if (this.app?.view) this.app.view.style.visibility = 'hidden';
                const painting = document.getElementById('staticViewerPainting');
                if (painting) painting.hidden = true;
                adapter.start().then(() => {
                    if (this.viewerGeneration !== generation || this.spinePainting !== adapter || !this.spinePaintingEnabled) {
                        adapter.dispose();
                        return;
                    }
                    if (transformKey) this.transformEditor?.attach({
                        key: transformKey,
                        render: () => adapter.setUserTransform(this.transformEditor.value),
                    });
                    this.showSpineAnimationControl('Spine 3.8.99 · normal loop', controlLabel);
                }).catch(error => {
                    if (this.viewerGeneration !== generation || this.spinePainting !== adapter) return;
                    console.warn('Laffey Spine animation unavailable. Showing the static JP illustration.', error);
                    this.fallbackSpinePainting('Animation unavailable. Showing the static illustration.');
                });
            },

        fallbackSpinePainting(message) {
                this.transformEditor?.attach();
                const modeIntentRevision = ++this.modeIntentRevision;
                const isGoldenHindDual = this.currentViewerShipId === '960003' &&
                    String(this.currentUnifiedSkinId) === '9600032';
                this.stopSpinePainting();
                if (!this.qaModeEnabled) {
                    preferences.setItem('spineAnimationEnabled_' + String(this.currentUnifiedSkinId || ''), 'false');
                }
                const checkbox = document.getElementById('spineAnimationCheckbox');
                if (checkbox) checkbox.checked = false;
                if (isGoldenHindDual) {
                    const folder = this.resolveGoldenHindFolder();
                    if (!folder) {
                        this.showSpineAnimationControl(message, 'Live2D / Dynamic');
                        return;
                    }
                    Promise.resolve(this.loadCharacter(folder)).then(() => {
                        if (this.modeIntentRevision === modeIntentRevision &&
                            this.currentViewerShipId === '960003' && this.currentUnifiedSkinId === '9600032') {
                            this.showSpineAnimationControl(message, 'Live2D / Dynamic');
                        }
                    }).catch(() => {});
                    return;
                }
                const painting = document.getElementById('staticViewerPainting');
                if (painting) painting.hidden = false;
                document.querySelector('.Canvas').style.visibility = 'hidden';
                this.attachStaticTransform(this.currentViewerShipId, this.currentUnifiedSkinId);
                this.showSpineAnimationControl(message,
                    this.currentViewerShipId === '960003' && String(this.currentUnifiedSkinId) === '9600032'
                        ? 'Live2D / Dynamic' : 'Animation');
            },

        stopStaticViewerPlayback() {
                this.stopCurrentAudio();
                this.clearQuotePlayback();
            },

        clearModelForStaticView() {
                this.transformEditor?.attach();
                this.liveTransformKey = null;
                // Invalidate an in-flight Cubism load before disposing the current
                // model. Otherwise a request started for Live2D can install a model
                // after Dynamic has already taken over the canvas.
                this.modelLoadSession = {};
                this.voiceSession = this.modelLoadSession;
                this.stopSpinePainting();
                this.app?.stop?.();
                if (this._nagamiTicker) {
                    this.app.ticker.remove(this._nagamiTicker);
                    this._nagamiTicker = null;
                }
                releaseLiveModel(this);
            },

        loadStaticShipSkin(shipId, skin) {
                this.modelLoadSession = {};
                this.voiceSession = this.modelLoadSession;
                this.stopStaticViewerPlayback();
                this.voiceIndex = {};
                this.localVoiceMode = false;
                this.localVoiceMetadata = null;
                this.clearModelForStaticView();
                this.currentCharFolder = null;
                this.currentStaticSkin = skin;
                this.currentStaticShipId = String(shipId);
                this.currentSubtitles = Object.fromEntries((skin.voices || []).map(voice => [voice.key, voice.text || '']));
                this.currentStates = null;
                this.paramOverrides = {};
                document.querySelector('.Canvas').style.visibility = 'hidden';
                const painting = document.getElementById('staticViewerPainting');
                const notice = document.getElementById('staticViewerNotice');
                const full = (this.staticSkinCatalog || []).find(ship => String(ship.shipId) === String(shipId));
                painting.onerror = () => {
                    this.recordResourceRuntimeError?.({ action: 'static-painting', resourcePath: skin.imagePath || '', stage: 'image-load', errorCode: 'image-error' }, {
                        shipId: String(shipId), skinId: String(skin.skinId || ''), mode: 'static',
                    });
                    if (this.currentStaticSkin !== skin) return;
                    painting.removeAttribute('src');
                    painting.alt = '';
                    painting.hidden = true;
                    if (!this.spinePainting) this.transformEditor?.attach();
                    notice.textContent = 'The full-size JP skin illustration is unavailable locally.';
                    notice.hidden = false;
                };
                if (skin.imageAvailable && skin.imagePath) {
                    painting.src = './' + skin.imagePath;
                    painting.alt = skin.displayName;
                    painting.hidden = false;
                    notice.hidden = true;
                } else {
                    painting.removeAttribute('src');
                    painting.alt = '';
                    painting.hidden = true;
                    notice.textContent = 'The full-size JP skin illustration is unavailable locally.';
                    notice.hidden = false;
                }
                this.attachStaticTransform(shipId, skin.skinId);
                document.body.classList.add('static-viewer-mode');
                this.updateRarityBadge(null);
                this.populateShipSkinSelect(shipId);
                const animationTab = document.getElementById('tab-animations');
                if (animationTab?.classList.contains('active')) {
                    document.querySelector('[data-tab="tab-viewer"]')?.click();
                }
                this.buildQuotesGrid();
                this.updateStaticViewerTitle(full?.name || this.fullDockNames?.[shipId] || skin.displayName);
                this.hideDock();
                return true;
            },

        loadDockPortraitFallback(shipId) {
                const fallback = (this.fullDockCatalog || []).find(ship => String(ship.shipId) === String(shipId));
                this.modelLoadSession = {};
                this.voiceSession = this.modelLoadSession;
                this.stopStaticViewerPlayback();
                this.clearModelForStaticView();
                this.currentStaticSkin = { voices: [] };
                this.currentCharFolder = null;
                this.currentViewerShipId = String(shipId);
                this.currentUnifiedSkinId = '';
                this.voiceIndex = {};
                this.localVoiceMode = false;
                this.localVoiceMetadata = null;
                this.currentSubtitles = {};
                this.currentStates = null;
                this.paramOverrides = {};
                document.querySelector('.Canvas').style.visibility = 'hidden';
                const painting = document.getElementById('staticViewerPainting');
                const notice = document.getElementById('staticViewerNotice');
                painting.removeAttribute('src');
                painting.alt = '';
                painting.hidden = true;
                notice.textContent = fallback
                    ? 'The full-size JP skin illustration is unavailable locally.'
                    : 'No full-size JP skin illustration is available for this entry.';
                notice.hidden = false;
                document.body.classList.add('static-viewer-mode');
                this.populateShipSkinSelect(shipId);
                this.buildQuotesGrid();
                this.updateStaticViewerTitle(this.fullDockNames?.[shipId] || fallback?.displayName || shipId);
                this.hideDock();
            },

        updateStaticViewerTitle(name) {
                const button = document.getElementById('openCharModalBtn');
                if (button) button.textContent = name;
            },

        hideDock() {
                const dock = document.getElementById('dockView');
                const back = document.getElementById('dockBackBtn');
                if (dock && !dock.hidden) {
                    this.dockState?.saveScroll();
                    this.dockScrollTop = dock.scrollTop;
                    dock.hidden = true;
                }
                if (back) back.hidden = false;
                this.updateQaControls();
            },

        showDock() {
                this.viewerGeneration += 1;
                this.modeIntentRevision += 1;
                this.stopCurrentAudio();
                this.clearQuotePlayback();
                // Invalidate pending model/voice loads and release the active scene while Dock is visible.
                this.modelLoadSession = {};
                this.voiceSession = this.modelLoadSession;
                this.clearModelForStaticView();
                this.currentStaticSkin = null;
                this.toggleQaReportForm(false);
                document.body.classList.remove('static-viewer-mode');
                document.getElementById('staticViewerPainting').hidden = true;
                document.getElementById('staticViewerNotice').hidden = true;
                const dock = document.getElementById('dockView');
                const back = document.getElementById('dockBackBtn');
                if (dock) {
                    this.refreshDockPreferences?.();
                    dock.hidden = false;
                    if (this.dockState) this.dockState.restoreScroll();
                    else dock.scrollTop = this.dockScrollTop ?? 0;
                }
                if (back) back.hidden = true;
                this.updateRarityBadge(null);
                this.updateQaControls();
                // Keep the existing grid and scroll position across Viewer navigation.
                if (!document.getElementById('dockGrid')?.childElementCount) this.buildDockCatalog();
            },

        updateRarityBadge(shipId) {
                const badge = document.getElementById('shipRarityBadge');
                if (!badge) return;
                const rarity = this.dockShipMeta?.[String(shipId)]?.rarity;
                const labels = { 6: 'UR', 5: 'SSR', 4: 'SR', 3: 'R', 2: 'N' };
                const label = labels[Number(rarity)];
                badge.textContent = label || '';
                badge.hidden = !label;
            }
    });
}
