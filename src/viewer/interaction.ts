import { charData, smoothDamp, applyParaRangeFocus, selectBG } from './foundation.js';

export function installInteractionMethods(ViewerClass) {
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
                    try {
                        const response = await fetch(`./assets/${value}/voice-index.json`, { cache: 'no-store' });
                        const index = response.ok ? await response.json() : {};
                        if (voiceSession === this.voiceSession) this.voiceIndex = index;
                    } catch (_) {}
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
                    console.error("Fehler beim Laden des Live2D-Modells:", err);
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

        updateHitboxOverlay() {
                const cb = document.getElementById('showHitboxesCheckbox');
                let overlay = document.getElementById('l2d-hitbox-overlay');
        
                if (!cb || !cb.checked || !this.model) {
                    if (overlay) overlay.innerHTML = '';
                    return;
                }
        
                if (!overlay) {
                    overlay = document.createElement('div');
                    overlay.id = 'l2d-hitbox-overlay';
                    Object.assign(overlay.style, {
                        position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '900', overflow: 'hidden'
                    });
                    document.body.appendChild(overlay);
                }
        
                const internal = this.model.internalModel;
                const core = internal && internal.coreModel;
                if (!core || !core._model) return;
        
                const ids = core._model.drawables.ids;
                const local = internal.localTransform;
                const world = this.model.transform.worldTransform;
                const dragsList = (this.currentStates && Array.isArray(this.currentStates.drags)) ? this.currentStates.drags : [];
                const curIdle = (internal.motionManager.groups.idle || "idle").toLowerCase();
                const curIdleNum = (curIdle === 'idle') ? 0 : (parseInt(curIdle.replace('idle', ''), 10) || 0);
        
                let html = '';
                for (let i = 0; i < ids.length; i++) {
                    const id = ids[i];
                    if (!id.toLowerCase().startsWith('touch')) continue;
        
                    const b = internal.getDrawableBounds(i);
                    if (!b || !Number.isFinite(b.x) || b.width < 4 || b.height < 4) continue;
        
                    const matchingRules = dragsList.filter(d => d.part && d.part.toLowerCase() === id.toLowerCase());
                    if (matchingRules.length > 0) {
                        const isAllowedHere = matchingRules.some(r =>
                            !r.reactCondition || !Array.isArray(r.reactCondition.idleOn) || r.reactCondition.idleOn.includes(curIdleNum)
                        );
                        if (!isAllowedHere) continue;
                    }
        
                    const toScreen = (px, py) => {
                        const lx = local.a * px + local.c * py + local.tx;
                        const ly = local.b * px + local.d * py + local.ty;
                        return {
                            x: world.a * lx + world.c * ly + world.tx,
                            y: world.b * lx + world.d * ly + world.ty
                        };
                    };
        
                    const p1 = toScreen(b.x, b.y);
                    const p2 = toScreen(b.x + b.width, b.y + b.height);
                    const left = Math.min(p1.x, p2.x);
                    const top = Math.min(p1.y, p2.y);
                    const w = Math.abs(p2.x - p1.x);
                    const h = Math.abs(p2.y - p1.y);
        
                    if (left + w < 0 || top + h < 0 || left > window.innerWidth || top > window.innerHeight) continue;
        
                    const isDrag = id.toLowerCase().startsWith('touchdrag');
                    const color = isDrag ? '#38bdf8' : '#fbbf24';
                    const bg = isDrag ? 'rgba(56, 189, 248, 0.14)' : 'rgba(251, 191, 36, 0.14)';
        
                    html += `<div style="position:absolute;left:${Math.round(left)}px;top:${Math.round(top)}px;width:${Math.round(w)}px;height:${Math.round(h)}px;border:2px solid ${color};background:${bg};border-radius:4px;box-sizing:border-box;">
                        <span style="position:absolute;top:2px;left:2px;background:${color};color:#0b131e;font-size:10px;font-weight:700;padding:1px 5px;border-radius:3px;white-space:nowrap;">${id}</span>
                    </div>`;
                }
                overlay.innerHTML = html;
            },

        getHitAreasAt(clientX, clientY) {
                if (!this.model) return [];
                const nativeHits = this.model.hitTest(clientX, clientY) || [];
                if (nativeHits.length > 0) return nativeHits;
        
                const core = this.model.internalModel && this.model.internalModel.coreModel;
                if (!core || !core._model) return [];
        
                const localPt = this.model.toLocal(new PIXI.Point(clientX, clientY));
                const ids = core._model.drawables.ids;
                const found = [];
        
                for (let i = 0; i < ids.length; i++) {
                    const id = ids[i];
                    if (!id.toLowerCase().startsWith('touch')) continue;
        
                    const bounds = this.model.internalModel.getDrawableBounds(i);
                    if (bounds && bounds.width > 0.01 && bounds.height > 0.01) {
                        if (localPt.x >= bounds.x && localPt.x <= bounds.x + bounds.width &&
                            localPt.y >= bounds.y && localPt.y <= bounds.y + bounds.height) {
                            found.push(id);
                        }
                    }
                }
                return found;
            },

        findMatchingRule(areaName) {
                const dragsList = (this.currentStates && Array.isArray(this.currentStates.drags)) ? this.currentStates.drags : [];
                const curIdleStr = (this.model.internalModel.motionManager.groups.idle || "idle").toLowerCase();
                const curIdleNum = (curIdleStr === 'idle') ? 0 : (parseInt(curIdleStr.replace('idle', ''), 10) || 0);
        
                const candidates = dragsList.filter(d => d.part && d.part.toLowerCase() === areaName.toLowerCase());
                const exact = candidates.find(d => d.reactCondition && Array.isArray(d.reactCondition.idleOn) && d.reactCondition.idleOn.includes(curIdleNum));
                if (exact) return exact;
        
                return candidates.find(d => !d.reactCondition || !d.reactCondition.idleOn) || candidates[0] || null;
            },

        bindCanvasInteractions() {
                let dragStart = null;
                let hasMoved = false;
                let activeDragPart = null;
        
                const getCanvasCoords = (clientX, clientY) => {
                    if (!this.app || !this.app.view) return { x: clientX, y: clientY };
                    const rect = this.app.view.getBoundingClientRect();
                    return {
                        x: (clientX - rect.left) * (this.app.screen.width / Math.max(rect.width, 1)),
                        y: (clientY - rect.top) * (this.app.screen.height / Math.max(rect.height, 1))
                    };
                };
        
                document.addEventListener('mousedown', (e) => {
                    if (e.button !== 0) return;
                    if (e.target.closest('#sidebar, #skinRail, #dockBackBtn, #charModal, #selector, #toggleSidebarBtn')) return;
        
                    dragStart = { x: e.clientX, y: e.clientY };
                    hasMoved = false;
                    activeDragPart = null;
        
                    const disableCb = document.getElementById('disableInteractions');
                    const modelCb = document.getElementById('modelPositionCheckbox');
                    const bgCb = document.getElementById('backgroundPositionCheckbox');
        
                    const canInteract = this.model && (!disableCb || !disableCb.checked) && (!modelCb || !modelCb.checked) && (!bgCb || !bgCb.checked);
        
                    if (canInteract && this.nagamiController) {
                        const pt = getCanvasCoords(e.clientX, e.clientY);
                        this.nagamiController.setPointerDown(true);
                        activeDragPart = this.nagamiController.pressDragPart(pt.x, pt.y);
                    }
        
                    const mousemove = (ev) => {
                        if (dragStart && Math.hypot(ev.clientX - dragStart.x, ev.clientY - dragStart.y) > 6) {
                            hasMoved = true;
                        }
        
                        if (canInteract && this.nagamiController) {
                            const pt = getCanvasCoords(ev.clientX, ev.clientY);
                            this.nagamiController.setPointer(pt.x, pt.y);
                            if (activeDragPart) {
                                this.nagamiController.moveDragPointer(pt.x, pt.y);
                                return;
                            }
                        }
        
                        if (this.model && modelCb && modelCb.checked) {
                            const charKey = this.currentCharFolder || "default";
                            const curX = parseFloat(localStorage.getItem('modelOffsetX_' + charKey) || 0) + ev.movementX;
                            const curY = parseFloat(localStorage.getItem('modelOffsetY_' + charKey) || 0) + ev.movementY;
                            localStorage.setItem('modelOffsetX_' + charKey, curX);
                            localStorage.setItem('modelOffsetY_' + charKey, curY);
                            this.applyModelTransform();
                        }
        
                        if (bgCb && bgCb.checked) {
                            const style = document.getElementById('backgroundImagePosition').style;
                            const x = parseInt(style.left || 0) + ev.movementX;
                            const y = parseInt(style.top || 0) + ev.movementY;
                            style.left = x + "px";
                            style.top = y + "px";
                            localStorage.setItem('backgroundX', x);
                            localStorage.setItem('backgroundY', y);
                        }
                    };
        
                    const mouseup = (ev) => {
                        window.removeEventListener('mousemove', mousemove);
                        window.removeEventListener('mouseup', mouseup);
        
                        if (canInteract && this.nagamiController) {
                            const pt = getCanvasCoords(ev.clientX, ev.clientY);
                            this.nagamiController.setPointerDown(false);
        
                            if (activeDragPart) {
                                this.nagamiController.releaseDragPointer(pt.x, pt.y);
                                activeDragPart = null;
                                dragStart = null;
                                return;
                            }
        
                            if (!hasMoved && !this.nagamiController.ignoreReact) {
                                const hitTouch = this.nagamiController.hitTouchPart(pt.x, pt.y);
                                if (hitTouch) {
                                    const low = hitTouch.toLowerCase();
                                    if (low === 'touchhead') {
                                        this.startAnimation('touch_head');
                                    } else if (low === 'touchspecial') {
                                        this.startAnimation('touch_special');
                                    } else if (low === 'touchbody') {
                                        const bodyMotions = ["touch_body", "main_1", "main_2", "main_3"];
                                        this.startAnimation(bodyMotions[Math.floor(Math.random() * bodyMotions.length)]);
                                    } else {
                                        this.startAnimation(hitTouch);
                                    }
                                }
                            }
                        }
        
                        activeDragPart = null;
                        dragStart = null;
                    };
        
                    window.addEventListener('mousemove', mousemove);
                    window.addEventListener('mouseup', mouseup);
                });
        
                window.addEventListener('mousemove', (event) => {
                    this.lastPointerPos = { x: event.clientX, y: event.clientY };
                    this.focusTarget.x = Math.max(-1, Math.min(1, (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1));
                    this.focusTarget.y = Math.max(-1, Math.min(1, -((event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1)));
                    if (this.nagamiController) {
                        const pt = getCanvasCoords(event.clientX, event.clientY);
                        this.nagamiController.setPointer(pt.x, pt.y);
                    }
                });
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
