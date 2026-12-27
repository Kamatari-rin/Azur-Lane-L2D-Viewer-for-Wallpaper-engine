import { preferences } from './preferences.js';
import { createDockQuery, facetValues, rarityOptions, type DockFacet, type DockQuery, type DockRow, type DockSort } from '../domain/dock-search.js';
import type { ShipSkinRepository } from '../domain/index.js';
import metadata from './dock-search-data.json' with { type: 'json' };
import facets from './dock-facets.json' with { type: 'json' };
import { dockSearchLimit, readDockState, type DockAnchor, type DockOptions } from './dock-state.js';

const snapshot: Record<string, { en: string; skins: string[] }> = metadata;
const handbook: Record<string, {
    rarity?: number; faction?: number; hull?: number; category: string; types: string[]; pair?: string[];
}> = facets;

interface SpineModel {
    jpSkins?: { shipId: string; legacyJP?: { skinId: string } }[];
}
interface Package { shipId: string; skinId: string; folder: string; mode?: string }
const groups: Record<DockFacet, string> = {
    rarity: 'Rarity', category: 'Ship type', faction: 'Faction', hull: 'Ship class',
    types: 'Known skins', local: 'Local models', favorite: 'Favorites', preferred: 'Preferred skin',
};
const labels: Partial<Record<DockFacet, Record<string, string>>> = {
    faction: {
        1: 'Eagle Union', 2: 'Royal Navy', 3: 'Sakura Empire', 4: 'Iron Blood', 5: 'Dragon Empery',
        6: 'Sardegna Empire', 7: 'Northern Parliament', 8: 'Iris Libre', 9: 'Vichya Dominion',
        11: 'Tulipa', 12: 'Liga de Pedrería', 96: 'Tempesta', 97: 'META', 98: 'Bulin',
        101: 'Neptune', 103: 'Utawarerumono', 104: 'Kizuna AI', 105: 'hololive', 106: 'Venus Vacation',
        107: 'The Idolmaster', 108: 'SSSS', 109: 'Atelier Ryza', 110: 'Senran Kagura', 111: 'To LOVE-Ru',
        112: 'BLACK★ROCK SHOOTER', 113: 'Atelier Yumia', 114: 'DanMachi', 115: 'Date A Live',
        117: 'NieR:Automata', 118: '2.5 Dimensional Seduction',
    },
    hull: {
        1: 'Destroyer', 2: 'Light cruiser', 3: 'Heavy cruiser', 4: 'Battlecruiser', 5: 'Battleship',
        6: 'Light carrier', 7: 'Aircraft carrier', 8: 'Submarine', 10: 'Aviation battleship',
        12: 'Repair', 13: 'Monitor', 17: 'Aviation submarine', 18: 'Large cruiser', 19: 'Munition ship',
        22: 'Sailing frigate (submarine)', 23: 'Sailing frigate (vanguard)', 24: 'Sailing frigate (main)',
    },
};

function favorites(): Set<string> {
    try {
        const folders = JSON.parse(preferences.getItem('favoriteSkins') || '[]');
        if (Array.isArray(folders)) return new Set(folders);
    } catch { /* Leave invalid user data untouched. */ }
    return new Set();
}

export async function readLocalModels(packages: Package[], models: readonly { folder: string; layers?: unknown }[]): Promise<Record<string, boolean>> {
    if (!document.getElementById('dockFilters')) return {};
    try {
        const response = await fetch('./reports/dock-local-models.json', { cache: 'no-store' });
        if (!response.ok) return {};
        const report = await response.json();
        const age = Date.now() - report.generatedAt;
        if (report.version !== 1 || !Number.isSafeInteger(report.generatedAt) ||
            age < 0 || age > 30 * 86400000) return {};
        const layers = new Map(models.map(model => [model.folder, model.layers]));
        const expected = packages.map(({ shipId, skinId, folder, mode }) =>
            [shipId, skinId, folder, mode, layers.get(folder)]);
        if (JSON.stringify(report.bindings) !== JSON.stringify(expected)) return {};
        if (packages.every(pkg => typeof report.results?.[pkg.folder] === 'boolean')) return report.results;
    } catch { /* No local file audit yet. */ }
    return {};
}

export function bindDockSearch(grid: HTMLElement, repository: ShipSkinRepository,
    names: Record<string, string>, models: readonly SpineModel[], packages: Package[], audit: Record<string, boolean>,
    resetDensity: () => void, shipAliases: ReadonlyMap<string, string>) {
    const input = document.getElementById('dockSearch') as HTMLInputElement | null;
    if (!input) return;
    const clear = document.getElementById('dockSearchClear') as HTMLButtonElement;
    const count = document.getElementById('dockMatchCount')!;
    const empty = document.getElementById('dockNoResults')!;
    const toggle = document.getElementById('dockFiltersToggle')!;
    const panel = document.getElementById('dockFilters')!;
    const chips = document.getElementById('dockChips')!;
    const sort = document.getElementById('dockSort') as HTMLSelectElement;
    const direction = document.getElementById('dockDirection')!;
    const resetFilters = document.getElementById('dockResetFilters') as HTMLButtonElement;
    const resetDock = document.getElementById('dockReset') as HTMLButtonElement;
    const dock = document.getElementById('dockView')!;
    const aliases = new Map<string, string[]>();
    for (const model of models) {
        for (const row of model.jpSkins ?? []) {
            const id = row.legacyJP?.skinId;
            if (id) aliases.set(row.shipId, [...(aliases.get(row.shipId) ?? []), id]);
        }
    }
    const installed = new Map<string, Package[]>();
    for (const row of packages) installed.set(row.shipId, [...(installed.get(row.shipId) ?? []), row]);

    // Index rendered identities only. Full Dock's skinId may be a ship template ID.
    const cards = new Map(Array.from(grid.children, el => {
        const card = el as HTMLElement;
        return [card.dataset.shipId!, card] as const;
    }));
    const rows: DockRow[] = Array.from(cards, ([shipId, card]) => {
        const ship = repository.getShip(shipId);
        const extra = snapshot[shipId];
        const facts = handbook[shipId];
        const jp = names[shipId] || card.querySelector('.dock-card-name')?.textContent || ship?.name;
        const skinIds = new Set([...(ship?.skins.map(skin => String(skin.skinId)) ?? []), ...(extra?.skins ?? [])]);
        const local = new Set<string>();
        const types = new Set(facts?.types);
        const verified = new Set<string>();
        for (const pkg of installed.get(shipId) ?? []) {
            const type = pkg.mode === 'spine' ? 'Dynamic' : 'Live2D';
            types.add(type);
            if (audit[pkg.folder] === true) {
                verified.add(pkg.skinId);
                local.add(type);
            } else if (audit[pkg.folder] !== false) local.add('Unknown');
        }
        if (facts?.pair?.every(id => verified.has(id))) local.add('DualForm');
        if (!local.size) local.add('None');
        return {
            ...facts, shipId, jp, en: extra?.en || undefined, names: [jp, extra?.en],
            skinIds: [...skinIds, ...(aliases.get(shipId) ?? [])],
            count: skinIds.size - (facts?.pair?.every(id => skinIds.has(id)) ? 1 : 0),
            types: [...types], local: [...local], favorite: false, preferred: false,
        };
    });
    const query = createDockQuery(rows);
    const optionsByFacet: DockOptions = new Map((Object.keys(groups) as DockFacet[]).map(key => [
        key, new Set(key === 'rarity' ? rarityOptions : key === 'favorite' || key === 'preferred'
            ? ['Yes', 'No'] : rows.flatMap(row => facetValues(row, key))),
    ]));
    const restored = readDockState(preferences.getItem('dockState'), optionsByFacet);
    const state: DockQuery = restored;
    const unavailable = restored.unavailable;
    let anchor = restored.anchor;
    let pendingInput = false;
    let inputTimer: ReturnType<typeof setTimeout>;
    let scrollTimer: ReturnType<typeof setTimeout>;
    let lastScrollTop = dock.scrollTop;
    const listeners = new AbortController();
    const signal = listeners.signal;
    const notice = document.createElement('small');
    notice.setAttribute('role', 'status');
    notice.textContent = 'Some saved filters are unavailable. They will apply when their options return.';

    function persist() {
        clearTimeout(inputTimer);
        pendingInput = false;
        const selected = new Map([...unavailable].map(([key, values]) => [key, [...values]]));
        for (const [key, values] of state.filters) selected.set(key, [...(selected.get(key) ?? []), ...values]);
        preferences.setItem('dockState', JSON.stringify({
            version: 1, text: state.text, filters: Object.fromEntries(selected), sort: state.sort,
            descending: state.descending, panelOpen: !panel.hidden, anchor,
        }));
    }

    function saveScroll() {
        clearTimeout(scrollTimer);
        if (dock.hidden || !dock.clientHeight || dock.scrollTop === lastScrollTop) return;
        lastScrollTop = dock.scrollTop;
        anchor = null;
        if (dock.scrollTop > 0) {
            const top = dock.getBoundingClientRect().top + dock.clientTop;
            const bottom = top + dock.clientHeight;
            for (const element of grid.children) {
                const card = element as HTMLElement;
                if (card.hidden) continue;
                const rect = card.getBoundingClientRect();
                if (rect.bottom > top && rect.top < bottom) {
                    anchor = { shipId: card.dataset.shipId!, offset: Math.round(rect.top - top) };
                    break;
                }
            }
        }
        persist();
    }

    function restoreScroll() {
        clearTimeout(scrollTimer);
        if (dock.hidden || !dock.clientHeight) return;
        const card = anchor && (cards.get(anchor.shipId) ?? cards.get(shipAliases.get(anchor.shipId) ?? ''));
        if (anchor && card && !card.hidden) {
            const top = dock.getBoundingClientRect().top + dock.clientTop;
            const rect = card.getBoundingClientRect();
            const offset = Math.max(1 - rect.height, Math.min(anchor.offset, dock.clientHeight - 1));
            dock.scrollTop += rect.top - top - offset;
        } else dock.scrollTop = 0;
        lastScrollTop = dock.scrollTop;
    }

    function startAtTop() {
        anchor = null;
        restoreScroll();
    }

    function flushDock() {
        saveScroll();
        if (pendingInput) persist();
    }

    function setPanel(open: boolean) {
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
    }

    let lastOrder: DockSort = 'default';
    let lastDirection = false;
    const apply = () => {
        const { ordered, matches } = query(state);
        if (lastOrder !== state.sort || lastDirection !== state.descending) {
            // Move existing nodes only on sort changes. Keep keyboard and visual order in sync.
            const fragment = document.createDocumentFragment();
            for (const { row } of ordered) fragment.append(cards.get(row.shipId)!);
            grid.append(fragment);
            lastOrder = state.sort;
            lastDirection = state.descending;
        }
        for (const [id, card] of cards) {
            const hidden = !matches.has(id);
            if (card.hidden !== hidden) card.hidden = hidden;
        }
        count.textContent = matches.size + ' / ' + cards.size;
        empty.hidden = matches.size !== 0;
        clear.disabled = !input.value;
    };

    const buttons = new Map<HTMLButtonElement, [DockFacet, string]>();
    function updateControls() {
        chips.replaceChildren();
        for (const [button, [key, value]] of buttons) {
            const active = state.filters.get(key)?.has(value) ?? false;
            button.setAttribute('aria-pressed', String(active));
            if (!active) continue;
            const chip = document.createElement('button');
            chip.textContent = groups[key] + ' · ' + button.textContent + ' ×';
            chip.onclick = () => button.click();
            chips.append(chip);
        }
        toggle.textContent = 'Filters (' + chips.childElementCount + ')';
        direction.textContent = state.descending ? '↓' : '↑';
        direction.setAttribute('aria-pressed', String(state.descending));
        resetFilters.disabled = !state.filters.size && !unavailable.size;
        notice.hidden = !unavailable.size;
        apply();
    }

    panel.replaceChildren();
    for (const key of Object.keys(groups) as DockFacet[]) {
        const line = document.createElement('div');
        line.className = 'dock-options';
        line.setAttribute('role', 'group');
        line.setAttribute('aria-label', groups[key]);
        const header = document.createElement('strong');
        header.textContent = groups[key];
        const options = document.createElement('div');
        const values = [...optionsByFacet.get(key)!];
        if (!['rarity', 'favorite', 'preferred'].includes(key)) values.sort((a, b) =>
            a.localeCompare(b, 'en', { numeric: true }));
        for (const value of values) {
            const button = document.createElement('button');
            button.dataset.facet = key;
            button.dataset.value = value;
            button.textContent = labels[key]?.[value] ?? value;
            buttons.set(button, [key, value]);
            button.onclick = () => {
                const choices = state.filters.get(key) ?? new Set<string>();
                if (!choices.delete(value)) choices.add(value);
                if (choices.size) state.filters.set(key, choices);
                else state.filters.delete(key);
                updateControls();
                startAtTop();
                persist();
            };
            options.append(button);
        }
        if (key === 'local' && values.includes('Unknown')) {
            const notice = document.createElement('small');
            notice.textContent = 'Local models unverified. Refresh with node tools/dock-local-models.cjs';
            options.append(notice);
        }
        line.append(header, options);
        panel.append(line);
    }
    panel.append(notice);
    const queryChanged = () => {
        apply();
        startAtTop();
        persist();
    };
    toggle.onclick = () => {
        saveScroll();
        setPanel(Boolean(panel.hidden));
        restoreScroll();
        persist();
    };
    sort.onchange = () => { state.sort = sort.value as DockSort; queryChanged(); };
    direction.onclick = () => {
        state.descending = !state.descending;
        updateControls();
        startAtTop();
        persist();
    };
    const clearFilters = () => {
        state.filters.clear();
        unavailable.clear();
    };
    resetFilters.onclick = () => {
        clearFilters();
        updateControls();
        startAtTop();
        persist();
    };
    resetDock.onclick = () => {
        clearTimeout(inputTimer);
        pendingInput = false;
        state.text = input.value = '';
        clearFilters();
        state.sort = 'default';
        sort.value = state.sort;
        state.descending = false;
        setPanel(false);
        resetDensity();
        updateControls();
        startAtTop();
        preferences.removeItem('dockState');
    };
    input.maxLength = dockSearchLimit;
    input.value = state.text;
    sort.value = state.sort;
    setPanel(restored.panelOpen);
    resetDock.disabled = false;
    input.disabled = false;
    input.oninput = () => {
        state.text = input.value = input.value.replace(/\0/g, '').slice(0, dockSearchLimit);
        apply();
        startAtTop();
        pendingInput = true;
        clearTimeout(inputTimer);
        inputTimer = setTimeout(persist, 250);
    };
    clear.onclick = () => {
        state.text = input.value = '';
        queryChanged();
        input.focus();
    };
    const refresh = (initial = false) => {
        const saved = favorites();
        for (const row of rows) {
            row.favorite = installed.get(row.shipId)?.some(pkg => saved.has(pkg.folder)) ?? false;
            row.preferred = ['viewerDefaultSkin_', 'dockPortrait_'].some(prefix =>
                row.skinIds.includes(preferences.getItem(prefix + row.shipId) ?? ''));
        }
        if (!initial && (state.filters.has('favorite') || state.filters.has('preferred'))) apply();
    };
    refresh(true);
    updateControls();
    restoreScroll();
    dock.addEventListener('scroll', () => {
        clearTimeout(scrollTimer);
        if (dock.scrollTop !== lastScrollTop) scrollTimer = setTimeout(saveScroll, 250);
    }, { signal, passive: true });
    window.addEventListener('pagehide', flushDock, { capture: true, signal });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushDock();
    }, { capture: true, signal });
    return {
        refresh, restoreScroll, saveScroll: flushDock,
        dispose() { flushDock(); clearTimeout(scrollTimer); listeners.abort(); },
    };
}
