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
