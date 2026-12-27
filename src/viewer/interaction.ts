// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
import { preferences } from './preferences.js';
export function installInteractionMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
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
                    html += `<div class="hitbox${isDrag ? ' hitbox-drag' : ''}" style="left:${Math.round(left)}px;top:${Math.round(top)}px;width:${Math.round(w)}px;height:${Math.round(h)}px">
                        <span>${id}</span>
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
                    if (this.transformEditor?.active ||
                        e.target.closest('#sidebar, #skinRail, #dockBackBtn, #charModal, #selector, #toggleSidebarBtn, #modelTransformSurface')) return;

                    dragStart = { x: e.clientX, y: e.clientY };
                    hasMoved = false;
                    activeDragPart = null;

                    const disableCb = document.getElementById('disableInteractions');
                    const modelCb = document.getElementById('modelPositionCheckbox');
                    const bgCb = document.getElementById('backgroundPositionCheckbox');

                    const canInteract = this.model && (!disableCb || !disableCb.checked) && (!modelCb || !modelCb.checked) && (!bgCb || !bgCb.checked);
                    const model = this.model;

                    if (canInteract && this.nagamiController) {
                        const pt = getCanvasCoords(e.clientX, e.clientY);
                        this.nagamiController.setPointerDown(true);
                        activeDragPart = this.nagamiController.pressDragPart(pt.x, pt.y);
                    }

                    const mousemove = (ev) => {
                        if (this.transformEditor?.active || this.model !== model) return;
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
                            const curX = parseFloat(preferences.getItem('modelOffsetX_' + charKey) || 0) + ev.movementX;
                            const curY = parseFloat(preferences.getItem('modelOffsetY_' + charKey) || 0) + ev.movementY;
                            preferences.setItem('modelOffsetX_' + charKey, curX);
                            preferences.setItem('modelOffsetY_' + charKey, curY);
                            this.applyModelTransform();
                        }

                        if (bgCb && bgCb.checked) {
                            const style = document.getElementById('backgroundImagePosition').style;
                            const x = parseInt(style.left || 0) + ev.movementX;
                            const y = parseInt(style.top || 0) + ev.movementY;
                            style.left = x + "px";
                            style.top = y + "px";
                            preferences.setItem('backgroundX', x);
                            preferences.setItem('backgroundY', y);
                        }
                    };

                    const mouseup = (ev) => {
                        window.removeEventListener('mousemove', mousemove);
                        window.removeEventListener('mouseup', mouseup);

                        if (canInteract && this.model === model && this.nagamiController) {
                            const pt = getCanvasCoords(ev.clientX, ev.clientY);
                            this.nagamiController.setPointerDown(false);

                            if (activeDragPart && !this.transformEditor?.active) {
                                this.nagamiController.releaseDragPointer(pt.x, pt.y);
                                activeDragPart = null;
                                dragStart = null;
                                return;
                            }

                            if (!hasMoved && !this.transformEditor?.active && !this.nagamiController.ignoreReact) {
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
                    if (this.transformEditor?.active) return;
                    this.lastPointerPos = { x: event.clientX, y: event.clientY };
                    this.focusTarget.x = Math.max(-1, Math.min(1, (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1));
                    this.focusTarget.y = Math.max(-1, Math.min(1, -((event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1)));
                    if (this.nagamiController) {
                        const pt = getCanvasCoords(event.clientX, event.clientY);
                        this.nagamiController.setPointer(pt.x, pt.y);
                    }
                });
            }
    });
}
