import { preferences } from './preferences.js';
import { createDockQuery, facetValues, rarityOptions, type DockFacet, type DockQuery, type DockRow, type DockSort } from '../domain/dock-search.js';
import type { ShipSkinRepository } from '../domain/index.js';
import metadata from './dock-search-data.json' with { type: 'json' };
import facets from './dock-facets.json' with { type: 'json' };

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
    names: Record<string, string>, models: readonly SpineModel[], packages: Package[], audit: Record<string, boolean>) {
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
    const state: DockQuery = { text: '', filters: new Map(), sort: 'default', descending: false };
    let lastOrder: DockSort = 'default';
    let lastDirection = false;
    const apply = () => {
        state.text = input.value;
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
        const values = key === 'rarity' ? rarityOptions : key === 'favorite' || key === 'preferred'
            ? ['Yes', 'No'] : [...new Set(rows.flatMap(row => facetValues(row, key)))].sort((a, b) =>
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
    toggle.onclick = () => {
        panel.hidden = !panel.hidden;
        toggle.setAttribute('aria-expanded', String(!panel.hidden));
    };
    sort.onchange = () => { state.sort = sort.value as DockSort; apply(); };
    direction.onclick = () => { state.descending = !state.descending; updateControls(); };
    document.getElementById('dockReset')!.onclick = () => {
        input.value = '';
        state.filters.clear();
        state.sort = 'default';
        sort.value = state.sort;
        state.descending = false;
        updateControls();
    };
    input.disabled = false;
    input.oninput = apply;
    clear.onclick = () => {
        input.value = '';
        apply();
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
    return refresh;
}
