import type { DockFacet, DockSort } from '../domain/dock-search.js';

export const dockSearchLimit = 256;
export type DockAnchor = { shipId: string; offset: number };
export type DockOptions = Map<DockFacet, Set<string>>;

const sorts: readonly DockSort[] = ['default', 'rarity', 'jp', 'en', 'id', 'faction', 'hull', 'count'];

export function readDockState(raw: string | null, options: DockOptions) {
    let saved;
    try { saved = JSON.parse(raw ?? 'null'); } catch { /* Invalid browser storage. */ }
    if (!saved || saved.version !== 1) saved = {};
    const filters = new Map<DockFacet, Set<string>>();
    const unavailable = new Map<string, Set<string>>();
    if (saved.filters && typeof saved.filters === 'object' && !Array.isArray(saved.filters)) {
        for (const [key, values] of Object.entries(saved.filters).slice(0, 32)) {
            if (!key || key.length > 64 || !Array.isArray(values)) continue;
            const allowed = options.get(key as DockFacet);
            for (const value of values.slice(0, 128)) {
                if (typeof value !== 'string' || !value || value.length > 64) continue;
                if (allowed?.has(value)) {
                    const facet = key as DockFacet;
                    if (!filters.has(facet)) filters.set(facet, new Set());
                    filters.get(facet)!.add(value);
                } else {
                    if (!unavailable.has(key)) unavailable.set(key, new Set());
                    unavailable.get(key)!.add(value);
                }
            }
        }
    }
    const knownSort = sorts.includes(saved.sort);
    const anchor = saved.anchor;
    return {
        text: typeof saved.text === 'string' ? saved.text.replace(/\0/g, '').slice(0, dockSearchLimit) : '',
        filters, unavailable,
        sort: (knownSort ? saved.sort : 'default') as DockSort,
        descending: knownSort && saved.descending === true,
        panelOpen: saved.panelOpen === true,
        anchor: anchor && typeof anchor.shipId === 'string' && /^[0-9]{1,32}$/.test(anchor.shipId) &&
            Number.isInteger(anchor.offset) && Math.abs(anchor.offset) <= 100000 ? anchor as DockAnchor : null,
    };
}
