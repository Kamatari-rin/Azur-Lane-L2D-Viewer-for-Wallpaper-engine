import { createDockSearch } from '../domain/dock-search.js';
import type { ShipSkinRepository } from '../domain/index.js';
import metadata from './dock-search-data.json' with { type: 'json' };

const snapshot: Record<string, { en: string; skins: string[] }> = metadata;

interface SpineModel {
    jpSkins?: { shipId: string; legacyJP?: { skinId: string } }[];
}

export function bindDockSearch(grid: HTMLElement, repository: ShipSkinRepository,
    names: Record<string, string>, models: readonly SpineModel[]) {
    const input = document.getElementById('dockSearch') as HTMLInputElement | null;
    const clear = document.getElementById('dockSearchClear') as HTMLButtonElement | null;
    const count = document.getElementById('dockMatchCount');
    const empty = document.getElementById('dockNoResults');
    if (!input || !clear || !count || !empty) return;

    const aliases = new Map<string, string[]>();
    for (const model of models) {
        for (const row of model.jpSkins ?? []) {
            const id = row.legacyJP?.skinId;
            if (id) aliases.set(row.shipId, [...(aliases.get(row.shipId) ?? []), id]);
        }
    }

    // Index rendered identities only. dock-catalog-full.skinId can be a ship
    // template ID, so use the repository's raw skins before presentation merging.
    const cards = Array.from(grid.children) as HTMLElement[];
    const search = createDockSearch(cards.map(card => {
        const shipId = card.dataset.shipId!;
        const ship = repository.getShip(shipId);
        const extra = snapshot[shipId];
        return {
            shipId,
            names: [names[shipId] || card.querySelector('.dock-card-name')?.textContent || ship?.name, extra?.en],
            skinIds: [
                ...(ship?.skins.map(skin => skin.skinId) ?? []),
                ...(extra?.skins ?? []),
                ...(aliases.get(shipId) ?? []),
            ],
        };
    }));

    const apply = () => {
        const matches = new Set(search(input.value));
        for (const card of cards) {
            const hidden = !matches.has(card.dataset.shipId!);
            if (card.hidden !== hidden) card.hidden = hidden;
        }
        count.textContent = matches.size + ' / ' + cards.length;
        empty.hidden = matches.size !== 0;
        clear.disabled = !input.value;
    };

    input.disabled = false;
    input.oninput = apply;
    clear.onclick = () => {
        input.value = '';
        apply();
        input.focus();
    };
    apply();
}
