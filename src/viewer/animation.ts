// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
import { charData, smoothDamp, applyParaRangeFocus, selectBG } from './foundation.js';

export function installAnimationMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
        async loadCharacter(value) {
                const generation = ++this.viewerGeneration;
                this.stopSpinePainting();
                this.app?.start?.();
                const loadSession = this.modelLoadSession = { generation };
                this.stopCurrentAudio();
                this.clearQuotePlayback();
                this.currentCharFolder = value;
                this.voiceSession = loadSession;
                const catalogEntry = this.dockCatalog.find(item => item.folder === value);
                if (catalogEntry) {
                    this.currentViewerShipId = String(catalogEntry.shipId);
                    this.currentUnifiedSkinId = String(catalogEntry.skinId);
                    this.populateShipSkinSelect(catalogEntry.shipId);
                }
                this.currentStaticSkin = null;
                this.currentStaticShipId = null;
                document.getElementById('quotesGrid').replaceChildren();
                document.getElementById('viewerQuoteStatus').hidden = true;
                document.body.classList.remove('static-viewer-mode');
                document.getElementById('staticViewerPainting').hidden = true;
                document.getElementById('staticViewerNotice').hidden = true;
                document.querySelector('.Canvas').style.visibility = 'visible';
                if (window.NagamiBridge && window.NagamiBridge.ready) {
                    await window.NagamiBridge.ready;
                }
                if (loadSession !== this.modelLoadSession) return;
                this.stopCurrentAudio();
                this.clearQuotePlayback();
                const voiceSession = this.voiceSession = loadSession;
                this.voiceIndex = {};
                this.localVoiceMode = value === 'nabulesi_3';
                this.localVoiceMetadata = null;
                if (this.localVoiceMode) {
                    try {
                        const voiceResponse = await fetch(`./assets/${value}/voices.json`);
                        if (voiceResponse.ok) {
                            const metadata = await voiceResponse.json();
                            if (metadata?.language === 'ja-JP' && Array.isArray(metadata.cues)) {
                                this.localVoiceMetadata = metadata;
                            }
                        }
                    } catch (_) {}
                } else {
                    const context = {
                        shipId: String(catalogEntry?.shipId || this.currentViewerShipId || ''),
                        skinId: String(catalogEntry?.skinId || this.currentUnifiedSkinId || ''),
                        mode: 'dynamic',
                    };
                    const index = await this.loadActionVoiceIndex(value, context);
                    if (voiceSession === this.voiceSession) this.voiceIndex = index;
                }
                if (voiceSession !== this.voiceSession) return;
                this.buildLocalVoiceGrid();
                localStorage.setItem('selectedCharacter', value);
                this.updateRarityBadge(catalogEntry?.shipId);

                const labelEl = document.querySelector('.selectCharacter input[value="' + value + '"]');
                const openBtn = document.getElementById('openCharModalBtn');
                if (labelEl) {
                    labelEl.checked = true;
                    const entry = Object.entries(charData).find(([, folder]) => folder === value);
                    if (openBtn && entry) openBtn.textContent = entry[0];
                }

                const exts = ['png', 'jpg', 'jpeg', 'webp'];
                const tryLoadBg = (idx) => {
                    if (idx >= exts.length) return;
                    const fileName = value + "." + exts[idx];
                    const img = new Image();
                    img.onload = () => {
                        if (voiceSession !== this.voiceSession) return;
                        selectBG(fileName);
                        localStorage.setItem('selectedBg', fileName);
                    };
                    img.onerror = () => tryLoadBg(idx + 1);
                    img.src = "./assets/bg/" + fileName;
                };
                tryLoadBg(0);

                this.currentSubtitles = {};
                fetch("./assets/" + value + "/subtitles.json")
                    .then(res => res.ok ? res.json() : {})
                    .then(data => { if (voiceSession === this.voiceSession) this.currentSubtitles = data; })
                    .catch(() => {});

                this.currentStates = null;
                this.paramOverrides = {};
                try {
                    const stRes = await fetch("./assets/" + value + "/states.json");
                    if (stRes.ok) {
                        const states = await stRes.json();
                        if (voiceSession === this.voiceSession) this.currentStates = states;
                    }
                } catch (e) {
                    if (voiceSession === this.voiceSession) this.currentStates = null;
                }
                if (voiceSession !== this.voiceSession) return;

                if (this._nagamiTicker) {
                    this.app.ticker.remove(this._nagamiTicker);
                    this._nagamiTicker = null;
                }
                if (this.nagamiController) {
                    this.nagamiController.destroy();
                    this.nagamiController = null;
                }

                if (this.model) {
                    this.app.stage.removeChild(this.model);
                    // Texture ownership can already be released by a superseded async load.
                    try { this.model.destroy({ children: true, texture: false, baseTexture: false }); } catch (_) {}
                    this.model = null;
                }

                const modelUrl = "./assets/" + value + "/" + value + ".model3.json";
                try {
                    const model = await PIXI.live2d.Live2DModel.from(modelUrl, {
                        autoHitTest: false,
                        autoFocus: false,
                        autoUpdate: false,
                        useHighPrecisionMask: true
                    });
                    if (voiceSession !== this.voiceSession) {
                        try { model.destroy({ children: true, texture: false, baseTexture: false }); } catch (_) {}
                        return;
                    }
                    model.autoUpdate = false;
                    this.model = model;

                    const cm = model.internalModel.renderer && model.internalModel.renderer._clippingManager;
                    const flags = model.internalModel.coreModel._model.drawables.constantFlags;
                    if (cm && Array.isArray(cm._clippingContextListForDraw)) {
                        cm._clippingContextListForDraw.forEach((ctx, idx) => {
                            if (ctx && (flags[idx] & 8) !== 0) {
                                if ('_isInvertedMask' in ctx) ctx._isInvertedMask = true;
                                if ('isInvertedMask' in ctx) ctx.isInvertedMask = true;
                            }
                        });
                    }

                    const core = model.internalModel.coreModel;
                    if (core && !core.getDrawableInvertedMaskBit) {
                        core.getDrawableInvertedMaskBit = function (index) {
                            return (this._model.drawables.constantFlags[index] & 8) !== 0;
                        };
                    }

                    const defs = model.internalModel.motionManager.definitions || {};
                    const idleKey = Object.keys(defs).find(k => k.toLowerCase() === 'idle');
                    if (idleKey) {
                        model.internalModel.motionManager.groups.idle = idleKey;
                    }

                model.internalModel.on('beforeModelUpdate', () => {
                    const c = model.internalModel.coreModel;
                    if (!c) return;

                    const lookCb = document.getElementById('lookAtPointerCheckbox');
                    const lookEnabled = !lookCb || lookCb.checked;
                    const dt = Math.min(0.05, (this.app.ticker.deltaMS || 16.6) / 1000);
                    const targetX = lookEnabled ? this.focusTarget.x : 0;
                    const targetY = lookEnabled ? this.focusTarget.y : 0;

                    const dx = smoothDamp(this.focusCurrent.x, targetX, this.focusVelocity.x, 0.15, dt);
                    const dy = smoothDamp(this.focusCurrent.y, targetY, this.focusVelocity.y, 0.15, dt);
                    this.focusCurrent.x = dx.value;
                    this.focusVelocity.x = dx.velocity;
                    this.focusCurrent.y = dy.value;
                    this.focusVelocity.y = dy.velocity;

                    if (lookEnabled || Math.abs(dx.value) > 0.001 || Math.abs(dy.value) > 0.001) {
                        const paraRange = this.currentStates && this.currentStates.paraRange;
                        for (const [paramId, val] of applyParaRangeFocus(dx.value, dy.value, paraRange)) {
                            c.setParameterValueById(paramId, val);
                        }
                    }

                    if (!this.paramOverrides) return;
                    for (let paramId in this.paramOverrides) {
                        if (paramId && paramId !== "empty") {
                            c.setParameterValueById(paramId, this.paramOverrides[paramId]);
                        }
                    }
                });

                    this.app.stage.addChild(model);
                    this.applyModelTransform();
                    this.populateAnimationsList(model);
                    this.buildQuotesGrid();

                    if (window.NagamiCore && window.NagamiCore.Controller) {
                        if (this._nagamiTicker) {
                            this.app.ticker.remove(this._nagamiTicker);
                            this._nagamiTicker = null;
                        }

                        const animatorData = await window.NagamiCore.parseAnimator(fetch, modelUrl);
                        if (voiceSession !== this.voiceSession) return;
                        const touchParts = (this.currentStates?.drags || []).map(d => d.part).filter(Boolean);
                        const allTouch = Array.from(new Set(["TouchSpecial", "TouchHead", "TouchBody", ...touchParts]));

                        this.nagamiController = new window.NagamiCore.Controller({
                            model: model,
                            live2d: PIXI.live2d,
                            config: {
                                defaultScale: 50,
                                designHeight: 1080,
                                dragRateMultipliers: { x: 0.2, y: 0.2, damping: 0.3 }
                            },
                            assistant: {
                                idleAction: "idle",
                                touchParts: allTouch
                            },
                            entry: this.currentStates || {},
                            interactions: !(document.getElementById('disableInteractions')?.checked),
                            censored: false,
                            animator: animatorData,
                            onActionChange: (action) => {
                                if (voiceSession !== this.voiceSession) return;
                                const name = typeof action === 'string' ? action.toLowerCase() : '';
                                this.lastPlayedMotion = name;
                                this.controllerActionChangeVersion += 1;
                                this.playActionVoice(name);
                            },
                            onIdleChange: () => {}
                        });

                        this.nagamiController.setFocusEnabled(!!document.getElementById('lookAtPointerCheckbox')?.checked);
                        this.nagamiController.beginWarmup();
        this.nagamiController.endWarmup();
                        await this.nagamiController.trigger("idle", { force: true });
                        if (voiceSession !== this.voiceSession) return;
                        setTimeout(() => { if (voiceSession === this.voiceSession) this.startAnimation("login"); }, 250);

                this._nagamiTicker = () => {
                    if (!this.nagamiController) return;
                    this.nagamiController.update(this.app.ticker.deltaMS, window.innerHeight);

                    const lookCb = document.getElementById('lookAtPointerCheckbox');
                    const lookEnabled = !lookCb || lookCb.checked;
                    const core = model.internalModel && model.internalModel.coreModel;
                    if (lookEnabled && core) {
                        const paraRange = this.currentStates && this.currentStates.paraRange;
                        for (const [paramId, val] of applyParaRangeFocus(this.focusCurrent.x, this.focusCurrent.y, paraRange)) {
                            core.setParameterValueById(paramId, val);
                        }
                        core.update();
                    }

                    this.updateHitboxOverlay();
                };
                this.app.ticker.add(this._nagamiTicker);
                    }
                } catch (err) {
                    // Returning to Dock can dispose the controller during the initial idle trigger.
                    if (loadSession !== this.modelLoadSession) return;
                    console.error("Fehler beim Laden des Live2D-Modells:", err);
                }
            },

        async loadActionVoiceIndex(folder, context) {
                const resourcePath = `assets/${folder}/voice-index.json`;
                try {
                    const response = await fetch('./' + resourcePath, { cache: 'no-store' });
                    if (!response.ok) {
                        this.recordResourceRuntimeError?.({ action: 'voice-index', resourcePath, stage: 'metadata-load', errorCode: `http-${response.status}` }, context);
                        return {};
                    }
                    const index = await response.json();
                    if (!index || typeof index !== 'object' || Array.isArray(index)) {
                        this.recordResourceRuntimeError?.({ action: 'voice-index', resourcePath, stage: 'metadata-parse', errorCode: 'invalid-index' }, context);
                        return {};
                    }
                    return index;
                } catch (error) {
                    this.recordResourceRuntimeError?.({ action: 'voice-index', resourcePath, stage: 'metadata-load', errorCode: error?.name || 'request-failed' }, context);
                    return {};
                }
            },

        populateAnimationsList(model) {
                if (!this.selectAnimation) return;
                this.selectAnimation.innerHTML = '';

                const definitions = model.internalModel.motionManager.definitions || {};
                const rawGroups = Object.keys(definitions).filter(g => g.toLowerCase() !== 'effect');

                const idleList = [];
                const mainLines = [];
                const touchList = [];
                const eventList = [];
                const dragList = [];

                const EVENT_LABELS = {
                    mission: "Mission",
                    mission_complete: "Mission Complete",
                    complete: "Expedition Complete",
                    expedition: "Expedition Complete",
                    login: "Login",
                    home: "Return to Port",
                    mail: "Mail",
                    wedding: "Pledge",
                    get: "Receive",
                    unlock: "Receive",
                    detail: "View Details",
                    mvp: "Victory",
                    lose: "Defeat",
                    upgrade: "Enhancing Complete",
                    battle: "Flagship Fight",
                    skill: "Skills",
                    hp_warning: "Low HP",
                    gift: "Present"
                };

                const TOUCH_LABELS = {
                    touch_body: "Touch",
                    touch_head: "Head Pat",
                    touch_special: "Special Touch"
                };

                const naturalSort = (a, b) => a.group.localeCompare(b.group, undefined, { numeric: true, sensitivity: 'base' });

                rawGroups.forEach(group => {
                    const low = group.toLowerCase();
                    // _ex-Varianten ausblenden, da diese automatisch über den Oath-Mode-Schalter gesteuert werden
                    if (low.endsWith('_ex')) return;

                    if (/^idle\d*$/.test(low)) {
                        const num = low.replace('idle', '');
                        const label = num === '' ? 'Default' : `Idle Pose ${num}`;
                        idleList.push({ group, label });
                    } else if (/^main_\d+$/.test(low)) {
                        const num = low.replace('main_', '');
                        mainLines.push({ group, label: `Main Line ${num}` });
                    } else if (TOUCH_LABELS[low]) {
                        touchList.push({ group, label: TOUCH_LABELS[low] });
                    } else if (low.startsWith('touch_drag')) {
                        const num = low.replace('touch_drag', '');
                        dragList.push({ group, label: `Drag ${num || '0'}` });
                    } else if (low.startsWith('touch_idle')) {
                        const num = low.replace('touch_idle', '');
                        dragList.push({ group, label: `Drag Idle ${num === '' ? '0' : num}` });
                    } else if (low.startsWith('touch_')) {
                        const clean = group.replace(/^touch_/i, '').replace(/_/g, ' ');
                        touchList.push({ group, label: clean.charAt(0).toUpperCase() + clean.slice(1) });
                    } else {
                        const label = EVENT_LABELS[low] || (group.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
                        eventList.push({ group, label });
                    }
                });

                idleList.sort(naturalSort);
                mainLines.sort(naturalSort);
                dragList.sort(naturalSort);

                // 1. IDLE POSE (Pill-Container)
                if (idleList.length > 0) {
                    const sec = document.createElement('div');
                    sec.className = 'anim-section';
                    sec.innerHTML = `<div class="anim-sec-title">Idle Pose</div>`;
                    const pillBox = document.createElement('div');
                    pillBox.className = 'idle-pill-box';

                    const curIdle = (model.internalModel.motionManager.groups.idle || 'idle').toLowerCase();

                    idleList.forEach(item => {
                        const btn = document.createElement('button');
                        btn.className = 'idle-pill';
                        btn.dataset.idleGroup = item.group.toLowerCase();
                        if (item.group.toLowerCase() === curIdle) btn.classList.add('active');
                        btn.textContent = item.label;
                        btn.addEventListener('click', () => {
                            pillBox.querySelectorAll('.idle-pill').forEach(p => p.classList.remove('active'));
                            btn.classList.add('active');
                            this.startAnimation(item.group);
                        });
                        pillBox.appendChild(btn);
                    });
                    sec.appendChild(pillBox);
                    this.selectAnimation.appendChild(sec);
                }

                // Helfer für die 2-Spalten-Kategorien
                const renderGridSection = (title, items) => {
                    if (!items.length) return;
                    const sec = document.createElement('div');
                    sec.className = 'anim-section';
                    sec.innerHTML = `<div class="anim-sec-title">${title}</div>`;
                    const grid = document.createElement('div');
                    grid.className = 'anim-grid-2';

                    items.forEach(item => {
                        const btn = document.createElement('button');
                        btn.className = 'anim-btn';
                        btn.textContent = item.label;
                        btn.addEventListener('click', () => {
                            this.selectAnimation.querySelectorAll('.anim-btn').forEach(b => b.classList.remove('active-motion'));
                            btn.classList.add('active-motion');
                            this.startAnimation(item.group);
                        });
                        grid.appendChild(btn);
                    });
                    sec.appendChild(grid);
                    this.selectAnimation.appendChild(sec);
                };

                renderGridSection('Main Lines', mainLines);
                renderGridSection('Touch', touchList);
                renderGridSection('Events', eventList);
                renderGridSection('Drag Poses', dragList);
            },

        applyStateRule(rule) {
                if (!this.model || !rule) return;
                const mm = this.model.internalModel.motionManager;
                const allGroups = Object.keys(mm.definitions || {});

                if (typeof rule.idle === 'number') {
                    const targetName = (rule.idle === 0) ? 'idle' : ('idle' + rule.idle);
                    const matched = allGroups.find(g => g.toLowerCase() === targetName);
                    if (matched) {
                        mm.groups.idle = matched;
                    }
                }

                if (rule.trigger && rule.trigger.action) {
                    this.startAnimation(rule.trigger.action);
                }
            },

        async startAnimation(motionGroup) {
                if (!this.model) return;

                const oathCb = document.getElementById('oathModeCheckbox');
                const isOath = oathCb && oathCb.checked;

                const mm = this.model.internalModel.motionManager;
                const definitions = mm.definitions || {};
                const allGroups = Object.keys(definitions);

                let targetGroupName = motionGroup;
                if (isOath) {
                    const exCandidate = allGroups.find(g => g.toLowerCase() === (motionGroup + "_ex").toLowerCase());
                    if (exCandidate) {
                        targetGroupName = exCandidate;
                    }
                }

                const exactGroup = allGroups.find(g => g.toLowerCase() === targetGroupName.toLowerCase()) || targetGroupName;
                const lowGroup = exactGroup.toLowerCase();
                this.lastPlayedMotion = lowGroup;
                const voiceSession = this.voiceSession;
                const actionChangeVersion = this.controllerActionChangeVersion;

                if (this.nagamiController) {
                    if (/^idle\d*$/.test(lowGroup)) {
                document.querySelectorAll('.idle-pill').forEach(p => {
                    p.classList.toggle('active', p.dataset.idleGroup === lowGroup);
                });

                        await this.nagamiController.setIdleVariant(exactGroup);
                    } else {
                        const poseIdx = this.nagamiController.poseForAction(exactGroup);
                        if (poseIdx !== null) {
                            this.nagamiController.changeIdleIndex(poseIdx === 0 ? "idle" : `idle${poseIdx}`);
                        }
                        await this.nagamiController.trigger(exactGroup, { force: true });
                    }
                } else {
                    if (lowGroup.startsWith('idle')) {
                        mm.groups.idle = exactGroup;
                    }
                    this.model.motion(exactGroup, 0, 3);
                }

                if (voiceSession !== this.voiceSession) return;
                // Controller callbacks own playback. Fall back when trigger emits no event.
                if (this.controllerActionChangeVersion === actionChangeVersion) {
                    const activeCard = document.querySelector(`.quote-card[data-motion="${motionGroup.toLowerCase()}"]`);
                    this.playActionVoice(lowGroup, activeCard);
                }

                let text = null;
                if (this.currentSubtitles) {
                    if (isOath && this.currentSubtitles[motionGroup + "_ex"]) {
                        text = this.currentSubtitles[motionGroup + "_ex"];
                    } else {
                        text = this.currentSubtitles[motionGroup] || (motionGroup === "get" ? this.currentSubtitles["unlock"] : null);
                    }
                }

                this.renderSubtitle(text);
            },

        renderSubtitle(text) {
                this.subtitleText = text || '';
                if (this.subtitleTimeout) clearTimeout(this.subtitleTimeout);
                const enabled = document.getElementById('showSubtitlesCheckbox')?.checked !== false;
                const visible = enabled && !!text;
                let subBox = document.getElementById("l2d-subtitle");
                if (!subBox && !visible) return;
                if (!subBox) {
                    subBox = document.createElement("div");
                    subBox.id = "l2d-subtitle";
                    subBox.innerHTML = `<span class="sub-text"></span><div class="sub-wave">${'<span></span>'.repeat(18)}</div>`;
                    document.body.appendChild(subBox);
                }


                const textEl = subBox.querySelector(".sub-text");
                if (textEl) textEl.textContent = visible ? text : '';
                subBox.style.opacity = visible ? '1' : '0';
                if (text && !this.currentAudio) this.subtitleTimeout = setTimeout(() => this.renderSubtitle(''), 5500);
            }
    });
}
