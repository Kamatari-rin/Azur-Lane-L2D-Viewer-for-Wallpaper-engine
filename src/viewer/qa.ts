// @ts-nocheck Legacy DOM and renderer adapter. Typed boundaries are enforced in runtime-types.ts and domain-repository.ts.
export function installQaMethods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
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
            }
    });
}
