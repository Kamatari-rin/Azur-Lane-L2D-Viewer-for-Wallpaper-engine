// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
import { preferences } from './preferences.js';
import { installCatalogMethods } from './catalog.js';
import { installQaMethods } from './qa.js';
import { installModesMethods } from './modes.js';
import { installSelectorMethods } from './selector.js';
import { installAudioMethods } from './audio.js';
import { installInteractionMethods } from './interaction.js';
import { installAnimationMethods } from './animation.js';
import { charData } from './foundation.js';
import { RuntimeResourceDiagnostics } from './resource-diagnostics.js';
import { TransformEditor } from './transform-editor.js';
import { composeSkinTransform, DEFAULT_TRANSFORM, skinTransformKey } from './skin-transform.js';

export class Viewer {
    constructor() {
            this.canvas = document.querySelector(".Canvas");
            this.selectCharacter = document.querySelector(".selectCharacter");
            this.selectAnimation = document.querySelector(".selectAnimation");
            this.currentSubtitles = {};
            this.currentCharFolder = "";
            this.dockCatalog = [];
            this.resourceRuntimeDiagnostics = new RuntimeResourceDiagnostics();
            this.dockNames = {};
            this.dockDecorations = null;
            this.fullDockDecorations = {};
            this.dockShipMeta = {};
            this.localVoiceMode = false;
            this.localVoiceMetadata = null;
            this.controllerActionChangeVersion = 0;
            this.voiceIndex = {};
            this.currentAudio = null;
            this.model = null;
            this.spinePainting = null;
            this.spinePaintingEnabled = false;
            this.viewerGeneration = 0;
            this.modeIntentRevision = 0;
            this.qaModeEnabled = preferences.getItem('qaModeEnabled') === 'true';
            this.qaShipIndex = 0;
            this.voiceVolume = parseFloat(preferences.getItem('voiceVolume') ?? 0.7);
            this.focusTarget = { x: 0, y: 0 };
            this.focusCurrent = { x: 0, y: 0 };
            this.focusVelocity = { x: 0, y: 0 };

            this.transformEditor = new TransformEditor(active => {
                if (active) {
                    this.focusTarget = { x: 0, y: 0 };
                    this.nagamiController?.setPointerDown(false);
                    this.nagamiController?.cancelDragPointer();
                }
                this.nagamiController?.setFocusEnabled(!active && !!document.getElementById('lookAtPointerCheckbox')?.checked);
            });

            this.initUI();
            this.buildCharacterList();
            this.buildDockCatalog();
            this.buildQuotesGrid();

            this.app = new PIXI.Application({
                backgroundColor: 0x11151c,
                backgroundAlpha: 0,
                resizeTo: window,
                antialias: true,
                stencil: true,
                premultipliedAlpha: false
            });
            this.app.stop();
            this.canvas.innerHTML = "";
            this.canvas.appendChild(this.app.view);
            window.app = this.app;

            window.onresize = () => {
                this.app.renderer.resize(window.innerWidth, window.innerHeight);
                this.applyModelTransform();
            };

            this.bindCanvasInteractions();
            const dockBack = document.getElementById('dockBackBtn');
            if (dockBack) dockBack.addEventListener('click', () => this.showDock());
            if (typeof charData !== 'undefined') {
                const charValues = Object.values(charData);
                const savedChar = preferences.getItem('selectedCharacter');
                // Dock is the initial screen. A model loads only after a ship is selected.
            }
        }

    saveDockState() {
            this.dockState?.saveScroll();
        }

    resourceRuntimeContext() {
            return this.currentStaticSkin
                ? { shipId: String(this.currentStaticShipId || ''), skinId: String(this.currentStaticSkin.skinId || ''), mode: 'static' }
                : { shipId: String(this.currentViewerShipId || ''), skinId: String(this.currentUnifiedSkinId || ''), mode: this.localVoiceMode ? 'local-voice' : 'dynamic' };
        }

    recordResourceRuntimeError(event, context = this.resourceRuntimeContext()) {
            this.resourceRuntimeDiagnostics ||= new RuntimeResourceDiagnostics();
            this.resourceRuntimeDiagnostics.record(context, event);
        }

    exportResourceDiagnostics() {
            const payload = { schemaVersion: 1, exportedAt: new Date().toISOString(), source: 'viewer-runtime', resourceRuntimeErrors: this.resourceRuntimeDiagnostics.export() };
            const link = document.createElement('a');
            link.href = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(payload, null, 2))}`;
            link.download = 'viewer-resource-diagnostics.json';
            link.click();
        }

    transformKey(shipId, skinId, representation) {
            return this.domainRepository && shipId && skinId
                ? skinTransformKey(this.domainRepository, { shipId: String(shipId), skinId: String(skinId) }, representation)
                : null;
        }

    attachStaticTransform(shipId, skinId) {
            if (!this.transformEditor) return;
            const painting = document.getElementById('staticViewerPainting');
            const key = !painting.hidden && painting.hasAttribute('src') && this.transformKey(shipId, skinId, 'static');
            painting.style.transform = '';
            this.transformEditor.attach(key ? { key, render: () => {
                const { x, y, scale } = this.transformEditor.value;
                painting.style.transform = (x || y || scale !== 1)
                    ? `translate(${x * 100}vw, ${y * 100}vh) scale(${1.08 * scale})`
                    : '';
            } } : undefined);
        }

    attachLiveTransform(shipId, skinId) {
            const key = this.transformKey(shipId, skinId, 'live2d');
            this.liveTransformKey = key;
            this.transformEditor?.attach(key ? {
                key,
                render: () => this.applyModelTransform(),
                center: () => {
                    const base = this.baseModelTransform();
                    return { x: 0.5 - base.x / window.innerWidth, y: 0.5 - base.y / window.innerHeight };
                },
            } : undefined);
            if (!key || !this.transformEditor) this.applyModelTransform();
        }

    baseModelTransform() {
            const width = window.innerWidth;
            const height = window.innerHeight;
            const charKey = this.currentCharFolder || "default";

            const designHeight = 1080;
            const screenRatio = height / designHeight;

            const core = this.model.internalModel && this.model.internalModel.coreModel;
            const ppu = (this.model.internalModel && this.model.internalModel.pixelsPerUnit)
                || (core && core._model && core._model.canvasinfo && core._model.canvasinfo.PixelsPerUnit)
                || 100;

            const entry = this.currentStates || {};
            const rawOffset = Array.isArray(entry.offset) ? entry.offset :[0, 0];
            const rawScale = (typeof entry.scale === 'number' && entry.scale > 0) ? entry.scale : 50;
            const newMainOffset = Array.isArray(entry.newMainOffset) ? entry.newMainOffset : [0, -10];
            const newMainScale = (typeof entry.newMainScale === 'number') ? entry.newMainScale : 1;

            const l = newMainScale * 1.5;
            const officialScale = (rawScale * l / Math.max(ppu, 1)) * screenRatio;

            const hX = newMainOffset[0] + l * (Number(rawOffset[0]) || 0);
            const hY = newMainOffset[1] + l * (Number(rawOffset[1]) || 0);
            const officialPosX = (width / 2) + (hX * screenRatio);
            const officialPosY = (height / 2) - (hY * screenRatio);

            const savedPct = parseFloat(preferences.getItem('modelSizePct_' + charKey));
            const pct = (Number.isFinite(savedPct) && savedPct > 0) ? savedPct : 100;
            const finalScale = officialScale * (pct / 100);

            const manualOffsetX = parseFloat(preferences.getItem('modelOffsetX_' + charKey));
            const manualOffsetY = parseFloat(preferences.getItem('modelOffsetY_' + charKey));
            return {
                x: officialPosX + (Number.isFinite(manualOffsetX) ? manualOffsetX : 0),
                y: officialPosY + (Number.isFinite(manualOffsetY) ? manualOffsetY : 0),
                scale: finalScale,
                pct,
            };
        }

    applyModelTransform() {
            if (!this.model) return;
            const base = this.baseModelTransform();
            const adjustment = this.transformEditor?.valueFor(this.liveTransformKey) ?? DEFAULT_TRANSFORM;
            const { x, y, scale } = composeSkinTransform(base, adjustment, window.innerWidth, window.innerHeight);
            const sizeSlider = document.getElementById('modelSizeSlider');
            const sizeVal = document.getElementById('modelSizeVal');
            if (sizeSlider) sizeSlider.value = Math.round(base.pct);
            if (sizeVal) sizeVal.textContent = Math.round(base.pct);

            this.model.anchor.set(0.5, 0.5);
            this.model.scale.set(scale, scale);
            this.model.position.set(x, y);
        }

    resetView() {
            const charKey = this.currentCharFolder || "default";
            preferences.removeItem('modelSizePct_' + charKey);
            preferences.removeItem('modelOffsetX_' + charKey);
            preferences.removeItem('modelOffsetY_' + charKey);
            this.applyModelTransform();
        }

    async resetPose() {
            if (!this.model) return;
            this.paramOverrides = {};

            this.stopCurrentAudio();
            this.clearQuotePlayback();
            const subBox = document.getElementById("l2d-subtitle");
            if (subBox) subBox.style.opacity = "0";

            if (this.nagamiController) {
                await this.nagamiController.resetInteractions();
                return;
            }

            const defs = this.model.internalModel.motionManager.definitions || {};
            const baseIdle = Object.keys(defs).find(k => k.toLowerCase() === 'idle') || 'idle';
            this.model.internalModel.motionManager.groups.idle = baseIdle;
            this.startAnimation(baseIdle);
        }

    initUI() {
            const spineAnimationCheckbox = document.getElementById('spineAnimationCheckbox');
            if (spineAnimationCheckbox) {
                spineAnimationCheckbox.addEventListener('change', () => {
                    this.setSpineAnimationEnabled(spineAnimationCheckbox.checked);
                });
            }
            document.getElementById('dualFormModeSelect')?.addEventListener('change', event => {
                this.selectDualFormMode(event.target.value);
            });

            const qaCheckbox = document.getElementById('qaModeCheckbox');
            if (qaCheckbox) {
                qaCheckbox.checked = this.qaModeEnabled;
                qaCheckbox.addEventListener('change', () => this.setQaMode(qaCheckbox.checked));
            }
            document.getElementById('qaPreviousButton')?.addEventListener('click', () => this.qaNavigate(-1));
            document.getElementById('qaNextButton')?.addEventListener('click', () => this.qaNavigate(1));
            document.getElementById('qaReportButton')?.addEventListener('click', () => this.toggleQaReportForm(true));
            document.getElementById('qaCancelReportButton')?.addEventListener('click', () => this.toggleQaReportForm(false));
            document.getElementById('qaSaveReportButton')?.addEventListener('click', () => this.saveQaReport());
            document.getElementById('qaExportReportsButton')?.addEventListener('click', () => this.exportQaReports());
            document.getElementById('exportResourceDiagnosticsButton')?.addEventListener('click', () => this.exportResourceDiagnostics());
            document.getElementById('qaCopyShipId')?.addEventListener('click', () => this.copyQaValue('shipId'));
            document.getElementById('qaCopySkinId')?.addEventListener('click', () => this.copyQaValue('skinId'));
            document.getElementById('qaCopyReference')?.addEventListener('click', () => this.copyQaValue('reference'));
            document.addEventListener('keydown', event => this.handleQaKeydown(event));
            this.updateQaControls();
            const lookCb = document.getElementById('lookAtPointerCheckbox');
            if (lookCb) {
                lookCb.addEventListener('change', () => {
                    if (!lookCb.checked) {
                        this.focusTarget = { x: 0, y: 0 };
                    }
                    if (this.nagamiController) {
                        this.nagamiController.setFocusEnabled(lookCb.checked && !this.transformEditor.active);
                    }
                });
            }
            this.initSkinRail();
            const toggleBtn = document.getElementById('toggleSidebarBtn');
            const sidebar = document.getElementById('sidebar');
            if (toggleBtn && sidebar && !this.sidebarToggleInitialized) {
                this.sidebarToggleInitialized = true;
                toggleBtn.addEventListener('click', () => {
                    sidebar.classList.toggle('collapsed');
                });
            }

            document.querySelectorAll('.tab-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
                    btn.classList.add('active');
                    const targetPane = document.getElementById(btn.dataset.tab);
                    if (targetPane) targetPane.classList.add('active');
                });
            });

            const charModal = document.getElementById('charModal');
            const openBtn = document.getElementById('openCharModalBtn');
            const closeBtn = document.getElementById('closeCharModalBtn');
            const searchInput = document.getElementById('charSearchInput');

            if (openBtn && charModal) {
                openBtn.addEventListener('click', () => {
                    this.filterCharacterListForCurrentShip();
                    charModal.classList.add('open');
                    if (searchInput) {
                        searchInput.value = '';
                        searchInput.dispatchEvent(new Event('input'));
                    }
                });
            }
            if (closeBtn && charModal) {
                closeBtn.addEventListener('click', () => charModal.classList.remove('open'));
            }
            if (charModal) {
                charModal.addEventListener('click', (e) => {
                    if (e.target === charModal) charModal.classList.remove('open');
                });
            }

            const alphaBar = document.getElementById('alphaFilterBar');
            if (alphaBar) {
                const letters = ['ALL', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', '#'];
                alphaBar.innerHTML = '';
                letters.forEach(char => {
                    const btn = document.createElement('button');
                    btn.textContent = char;
                    btn.setAttribute('aria-pressed', String(char === 'ALL'));
                    btn.addEventListener('click', () => {
                        Array.from(alphaBar.children).forEach(b => {
                            b.setAttribute('aria-pressed', String(b === btn));
                        });

                        document.querySelectorAll('.selectCharacter .skin-card-wrap').forEach(cardWrap => {
                            const firstChar = (cardWrap.dataset.ship || '').trim().charAt(0).toUpperCase();
                            if (char === 'ALL') {
                                cardWrap.style.display = 'flex';
                            } else if (char === '#') {
                                cardWrap.style.display = !/[A-Z]/.test(firstChar) ? 'flex' : 'none';
                            } else {
                                cardWrap.style.display = (firstChar === char) ? 'flex' : 'none';
                            }
                        });
                    });
                    alphaBar.appendChild(btn);
                });
            }
            const volSlider = document.getElementById('voiceVolumeSlider');
            const volVal = document.getElementById('voiceVolumeVal');
            if (volSlider && volVal) {
                const initVol = Math.round(this.voiceVolume * 100);
                volSlider.value = initVol;
                volVal.textContent = initVol;
                volSlider.addEventListener('input', (e) => {
                    const val = e.target.value;
                    volVal.textContent = val;
                    this.voiceVolume = val / 100;
                    preferences.setItem('voiceVolume', this.voiceVolume);
                    if (this.currentAudio) this.currentAudio.volume = this.voiceVolume;
                });
            }

            const sizeSlider = document.getElementById('modelSizeSlider');
            const sizeVal = document.getElementById('modelSizeVal');
            if (sizeSlider && sizeVal) {
                sizeSlider.addEventListener('input', (e) => {
                    const pct = Math.max(20, parseFloat(e.target.value));
                    sizeVal.textContent = Math.round(pct);
                    const charKey = this.currentCharFolder || "default";
                    preferences.setItem('modelSizePct_' + charKey, pct);
                    this.applyModelTransform();
                });
            }

            const bgImg = document.getElementById('backgroundImage');
            const bgSlider = document.getElementById('backgroundSizeSlider');
            const bgVal = document.getElementById('bgSizeVal');
            const initBgSize = parseFloat(preferences.getItem('backgroundSize') ?? 100);

            if (bgImg) {
                bgImg.style.width = initBgSize + "%";
                bgImg.style.height = initBgSize + "%";
            }
            if (bgSlider && bgVal) {
                bgSlider.value = initBgSize;
                bgVal.textContent = initBgSize;
                bgSlider.addEventListener('input', (e) => {
                    const val = e.target.value;
                    bgVal.textContent = val;
                    if (bgImg) {
                        bgImg.style.width = val + "%";
                        bgImg.style.height = val + "%";
                    }
                    preferences.setItem('backgroundSize', val);
                });
            }

            const bgPos = document.getElementById('backgroundImagePosition');
            if (bgPos) {
                bgPos.style.left = parseFloat(preferences.getItem('backgroundX') || 0) + "px";
                bgPos.style.top = parseFloat(preferences.getItem('backgroundY') || 0) + "px";
            }

            setInterval(() => {
                const chatterCb = document.getElementById('idleChatterCheckbox');
                if (chatterCb && chatterCb.checked && this.model && !this.transformEditor.active) {
                    const chatterPool = ["main_1", "main_2", "main_3", "touch_body", "touch_head"];
                    const pick = chatterPool[Math.floor(Math.random() * chatterPool.length)];
                    this.startAnimation(pick);
                }
            }, 15000);
            document.querySelectorAll('.slider-row input[type="range"]').forEach(slider => {
                const updateFromMouse = (clientX) => {
                    const rect = slider.getBoundingClientRect();
                    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
                    const min = parseFloat(slider.min || 0);
                    const max = parseFloat(slider.max || 100);
                    const step = parseFloat(slider.step || 1);
                    let val = min + ratio * (max - min);
                    val = Math.round(val / step) * step;
                    slider.value = val;
                    slider.dispatchEvent(new Event('input', { bubbles: true }));
                };

                slider.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    updateFromMouse(e.clientX);
                    const onMove = (ev) => updateFromMouse(ev.clientX);
                    const onUp = () => {
                        window.removeEventListener('mousemove', onMove);
                        window.removeEventListener('mouseup', onUp);
                    };
                    window.addEventListener('mousemove', onMove);
                    window.addEventListener('mouseup', onUp);
                });
            });

            const charList = document.querySelector('.selectCharacter');
            const scrollTrack = document.getElementById('customCharScrollTrack');
            const scrollThumb = document.getElementById('customCharScrollThumb');

            if (charList && scrollTrack && scrollThumb) {
                const syncThumb = () => {
                    const maxScroll = charList.scrollHeight - charList.clientHeight;
                    if (maxScroll <= 0) {
                        scrollThumb.style.display = 'none';
                        return;
                    }
                    scrollThumb.style.display = 'block';
                    const ratio = charList.scrollTop / maxScroll;
                    const maxTop = scrollTrack.clientHeight - scrollThumb.clientHeight;
                    scrollThumb.style.top = (ratio * maxTop) + 'px';
                };

                charList.addEventListener('scroll', syncThumb);
                if (openBtn) openBtn.addEventListener('click', () => setTimeout(syncThumb, 50));
                if (alphaBar) alphaBar.addEventListener('click', () => setTimeout(syncThumb, 50));

                const moveToClientY = (clientY) => {
                    const rect = scrollTrack.getBoundingClientRect();
                    const thumbH = scrollThumb.clientHeight;
                    const maxTop = rect.height - thumbH;
                    if (maxTop <= 0) return;
                    const pos = Math.min(maxTop, Math.max(0, clientY - rect.top - (thumbH / 2)));
                    const ratio = pos / maxTop;
                    const maxScroll = charList.scrollHeight - charList.clientHeight;
                    charList.scrollTop = ratio * maxScroll;
                };

                scrollTrack.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    moveToClientY(e.clientY);
                    const onMove = (ev) => moveToClientY(ev.clientY);
                    const onUp = () => {
                        window.removeEventListener('mousemove', onMove);
                        window.removeEventListener('mouseup', onUp);
                    };
                    window.addEventListener('mousemove', onMove);
                    window.addEventListener('mouseup', onUp);
                });
            }

            const resetViewBtn = document.getElementById('resetViewBtn');
            if (resetViewBtn) {
                resetViewBtn.addEventListener('click', () => this.resetView());
            }

            const resetPoseBtn = document.getElementById('resetPoseBtn');
            if (resetPoseBtn) {
                resetPoseBtn.addEventListener('click', () => this.resetPose());
            }

            const hitboxCb = document.getElementById('showHitboxesCheckbox');
            if (hitboxCb) {
                hitboxCb.addEventListener('change', () => {
                    const overlay = document.getElementById('l2d-hitbox-overlay');
                    if (overlay && !hitboxCb.checked) {
                        overlay.innerHTML = '';
                    }
                });
            }

            const oathCb = document.getElementById('oathModeCheckbox');
            if (oathCb) {
                oathCb.checked = preferences.getItem('oathMode') === 'true';
                oathCb.addEventListener('change', () => {
                    preferences.setItem('oathMode', oathCb.checked);
                });
            }
            const subCb = document.getElementById('showSubtitlesCheckbox');
            if (subCb) {
                const savedSub = preferences.getItem('showSubtitles');
                subCb.checked = savedSub === null ? true : (savedSub === 'true');
                subCb.addEventListener('change', () => {
                    preferences.setItem('showSubtitles', subCb.checked);
                    this.renderSubtitle(this.subtitleText);
                });
            }
        }
}

installCatalogMethods(Viewer);
    installQaMethods(Viewer);
installModesMethods(Viewer);
installSelectorMethods(Viewer);
installAudioMethods(Viewer);
installInteractionMethods(Viewer);
installAnimationMethods(Viewer);
