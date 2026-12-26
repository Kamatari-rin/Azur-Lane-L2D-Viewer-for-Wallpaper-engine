export interface DockSearchShip {
    readonly shipId: string;
    readonly names: readonly (string | undefined)[];
    readonly skinIds: readonly string[];
}

export function normalizeDockText(text: string): string {
    return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
}

// Only the supplied Dock identities are eligible. Multiple owners of the same
// numeric key remain distinct and retain their original presentation order.
export function createDockSearch(ships: readonly DockSearchShip[]) {
    const rows = ships.map(({ shipId, names, skinIds }) => ({
        shipId,
        names: [...new Set(names.map(name => normalizeDockText(name ?? '')).filter(Boolean))],
        skinIds: new Set(skinIds),
    }));
    return (query: string): string[] => {
        const term = normalizeDockText(query);
        const numeric = /^\d+$/.test(term);
        return rows.filter(row => !term || (numeric
            ? row.shipId === term || row.skinIds.has(term)
            : row.names.some(name => name.includes(term))
        )).map(row => row.shipId);
    };
}

export type DockFacet = 'rarity' | 'category' | 'faction' | 'hull' | 'favorite' | 'preferred' | 'types' | 'local';
export type DockSort = 'default' | 'rarity' | 'jp' | 'en' | 'id' | 'faction' | 'hull' | 'count';
export interface DockRow extends DockSearchShip {
    jp?: string;
    en?: string;
    rarity?: number;
    faction?: number;
    hull?: number;
    category?: string;
    types: readonly string[];
    local: readonly string[];
    favorite: boolean;
    preferred: boolean;
    count: number;
}
export interface DockQuery {
    text: string;
    filters: Map<DockFacet, Set<string>>;
    sort: DockSort;
    descending: boolean;
}

export const rarityOptions = ['N', 'R', 'SR', 'SSR', 'UR', 'PR', 'DR', 'Unknown'];

function rarityLabel({ category, rarity }: DockRow): string {
    if (category === 'Research') return rarity === 5 ? 'PR' : rarity === 6 ? 'DR' : 'Unknown';
    return ({ 2: 'N', 3: 'R', 4: 'SR', 5: 'SSR', 6: 'UR' } as Record<number, string>)[rarity ?? 0] ?? 'Unknown';
}

export function facetValues(row: DockRow, key: DockFacet): readonly string[] {
    if (key === 'rarity') return [rarityLabel(row)];
    const value = row[key];
    if (typeof value === 'boolean') return [value ? 'Yes' : 'No'];
    if (Array.isArray(value)) return value.length ? value : ['Unknown'];
    return [String(value ?? 'Unknown')];
}

export function createDockQuery(rows: DockRow[]) {
    const search = createDockSearch(rows);
    const jp = new Intl.Collator('ja', { numeric: true });
    const en = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const indexed = rows.map((row, position) => ({ row, position }));
    let previous: DockSort = 'default';
    let reversed = false;
    let ordered = indexed;
    return (query: DockQuery) => {
        const { sort, descending } = query;
        if (previous !== sort || reversed !== descending) {
            previous = sort;
            reversed = descending;
            const direction = descending ? -1 : 1;
            ordered = indexed.slice().sort((a, b) => {
                if (sort === 'default') return direction * (a.position - b.position);
                const x = sort === 'id' ? Number(a.row.shipId) : a.row[sort];
                const y = sort === 'id' ? Number(b.row.shipId) : b.row[sort];
                // Unknown values stay at the end in both directions.
                if (x == null || y == null) return Number(x == null) - Number(y == null);
                const delta = typeof x === 'number' && typeof y === 'number'
                    ? x - y : (sort === 'jp' ? jp : en).compare(String(x), String(y));
                return direction * delta || a.position - b.position;
            });
        }
        const matches = new Set(search(query.text));
        for (const { row } of ordered) {
            if (!matches.has(row.shipId)) continue;
            for (const [facet, choices] of query.filters) {
                if (choices.size && !facetValues(row, facet).some(value => choices.has(value))) {
                    matches.delete(row.shipId);
                    break;
                }
            }
        }
        return { ordered, matches };
    };
}
