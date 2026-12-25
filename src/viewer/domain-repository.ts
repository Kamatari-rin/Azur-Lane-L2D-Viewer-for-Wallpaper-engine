import {
    adaptDockCatalog,
    adaptSpineCatalog,
    adaptStaticSkinCatalog,
    createShipSkinRepository,
    shipId,
    skinId,
    type PresentationAlias,
    type ShipSkinRepository,
    type SkinRef,
} from '../domain/index.js';
import { CONFIRMED_DUALFORM_PAIRS } from './foundation.js';
import type { LegacySkinMetadata, LegacyVoiceLine, RuntimeRepositoryState, SkinProjection } from './runtime-types.js';

export type RuntimeRepositoryResult = RuntimeRepositoryState;

export interface LegacyDockDisplayRow extends LegacySkinMetadata {
    readonly shipId: string;
    readonly skinId: string;
    readonly displayName?: string;
    readonly folder?: string;
    readonly prefab?: string;
    readonly mode?: string;
}

export interface RepositoryDockRow extends LegacyDockDisplayRow {
    readonly displayName: string;
    readonly folder: string;
}

function usableStaticCatalog(input: unknown): unknown {
    if (!input || typeof input !== 'object' || !Array.isArray((input as { ships?: unknown }).ships)) return input;
    const source = input as { ships: readonly Record<string, unknown>[]; [key: string]: unknown };
    const ships = source.ships.filter(ship => ship && typeof ship.shipId === 'string' && Array.isArray(ship.skins))
        .map(ship => ({
            ...ship,
            skins: (ship.skins as readonly unknown[]).filter((skin): skin is Record<string, unknown> =>
                Boolean(skin) && typeof skin === 'object' && typeof (skin as Record<string, unknown>).skinId === 'string'),
        }));
    return { ...source, ships };
}

function usableDockCatalog(input: unknown): unknown {
    if (!Array.isArray(input)) return input;
    return input.filter(row => row && typeof row.shipId === 'string' && row.shipId &&
        typeof row.skinId === 'string' && row.skinId && typeof row.displayName === 'string' &&
        typeof row.folder === 'string' && row.folder);
}

function usableSpineCatalog(input: unknown): unknown {
    if (!input || typeof input !== 'object' || !Array.isArray((input as { models?: unknown }).models)) return input;
    const source = input as { models: readonly Record<string, unknown>[]; [key: string]: unknown };
    const models = source.models.filter(model => model && typeof model.prefab === 'string' &&
        typeof model.folder === 'string' && Array.isArray(model.layers) && Array.isArray(model.jpSkins))
        .map(model => ({
            ...model,
            layers: (model.layers as readonly unknown[]).filter((layer): layer is Record<string, unknown> =>
                Boolean(layer) && typeof layer === 'object' && typeof (layer as Record<string, unknown>).skeleton === 'string' &&
                Array.isArray((layer as Record<string, unknown>).atlases) &&
                ((layer as Record<string, unknown>).atlases as readonly unknown[]).every(atlas => typeof atlas === 'string')),
            jpSkins: (model.jpSkins as readonly unknown[]).filter((skin): skin is Record<string, unknown> =>
                Boolean(skin) && typeof skin === 'object' && typeof (skin as Record<string, unknown>).shipId === 'string' &&
                typeof (skin as Record<string, unknown>).skinId === 'string'),
        }));
    return { ...source, models };
}

export function createRuntimeRepository(staticCatalog: unknown, dockCatalog: unknown, spineCatalog: unknown): RuntimeRepositoryResult {
    const inputDiagnostics: string[] = [];
    let staticShips: Awaited<ReturnType<typeof adaptStaticSkinCatalog>> = [];
    let dockSkins: Awaited<ReturnType<typeof adaptDockCatalog>> = [];
    let spineMappings: Awaited<ReturnType<typeof adaptSpineCatalog>> = [];

    try {
        staticShips = adaptStaticSkinCatalog(usableStaticCatalog(staticCatalog));
    } catch (error) {
        inputDiagnostics.push(`Static catalog: ${String(error)}`);
    }
    try {
        dockSkins = adaptDockCatalog(usableDockCatalog(dockCatalog));
    } catch (error) {
        inputDiagnostics.push(`Dock catalog: ${String(error)}`);
    }
    try {
        spineMappings = adaptSpineCatalog(usableSpineCatalog(spineCatalog));
    } catch (error) {
        inputDiagnostics.push(`Spine catalog: ${String(error)}`);
    }

    const identities = new Set<string>();
    for (const ship of staticShips) {
        for (const skin of ship.skins) identities.add(JSON.stringify([skin.shipId, skin.skinId]));
    }
    for (const skin of [...dockSkins, ...spineMappings]) {
        identities.add(JSON.stringify([skin.shipId, skin.skinId]));
    }

    const aliases: PresentationAlias[] = [];
    for (const [rawShipId, pair] of Object.entries(CONFIRMED_DUALFORM_PAIRS)) {
        const canonical: SkinRef = { shipId: shipId(rawShipId), skinId: skinId(pair.cubismSkinId) };
        const source: SkinRef = { shipId: shipId(rawShipId), skinId: skinId(pair.spineSkinId) };
        if (!identities.has(JSON.stringify([canonical.shipId, canonical.skinId])) ||
            !identities.has(JSON.stringify([source.shipId, source.skinId]))) continue;
        aliases.push({
            id: `dualform:${rawShipId}:${pair.cubismSkinId}:${pair.spineSkinId}`,
            canonical,
            sourceRefs: [canonical, source],
        });
    }

    return {
        repository: createShipSkinRepository({ staticShips, dockSkins, spineMappings, aliases }),
        inputDiagnostics,
    };
}

export function projectSkinResources(skin: import('../domain/index.js').Skin, legacySkin?: LegacySkinMetadata): SkinProjection {
    const resources = skin.resources;
    const painting = resources.find(resource => resource.role === 'painting');
    const portrait = resources.find(resource => resource.role === 'dock-portrait');
    const cubism = resources.find(resource => resource.type === 'cubism' || resource.role === 'model');
    const installed = resources.find(resource => resource.role === 'installed-skin');
    const spine = resources.find(resource => resource.type === 'spine');
    const voiceResources = resources.filter(resource => resource.role === 'voice-line');
    // Installed Dock packages carry the active Cubism/Spine folder selected by
    // the runtime. Spine catalog resources remain available separately for
    // painting metadata and animation lookup.
    const packageResource = installed || spine;

    const legacyVoices = new Map<string, LegacyVoiceLine>((legacySkin?.voices || []).map(voice => [voice.key, voice]));

    return {
        name: skin.name,
        painting: painting?.sourceIds.painting || spine?.sourceIds.painting || null,
        imagePath: painting?.location || null,
        imageAvailable: painting?.availability === 'available',
        dockPortraitPath: portrait?.location || null,
        dockPortraitAvailable: portrait?.availability === 'available',
        animationPrefab: cubism?.sourceIds.animationPrefab || null,
        folder: packageResource?.location || null,
        prefab: packageResource?.sourceIds.prefab || null,
        mode: packageResource?.sourceIds.mode || (spine ? 'spine' : null),
        voices: voiceResources.map(resource => ({
            ...(legacyVoices.get(String(resource.sourceIds.voiceKey)) || {}),
            key: resource.sourceIds.voiceKey,
            cue: resource.sourceIds.cue,
            audioPath: resource.location,
            available: resource.availability === 'available',
        })),
    };
}

export function repositoryDockGroups(
    repository: ShipSkinRepository,
    displayRows: readonly LegacyDockDisplayRow[],
): ReadonlyMap<string, readonly RepositoryDockRow[]> {
    const displayByKey = new Map(displayRows.map(row => [`${row.shipId}\u0000${row.skinId}`, row]));
    const groups = new Map<string, RepositoryDockRow[]>();

    const orderedRefs = displayRows.map(row => ({ shipId: row.shipId, skinId: row.skinId }));
    for (const ship of repository.ships) {
        for (const skin of ship.skins) {
            if (!displayByKey.has(`${ship.id}\u0000${skin.skinId}`)) {
                orderedRefs.push({ shipId: String(ship.id), skinId: String(skin.skinId) });
            }
        }
    }
    const seen = new Set<string>();
    for (const ref of orderedRefs) {
            const key = `${ref.shipId}\u0000${ref.skinId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const skin = repository.getSkin({ shipId: ref.shipId as never, skinId: ref.skinId as never });
            if (!skin) continue;
            const packageResource = skin.resources.find(resource => resource.role === 'installed-skin');
            const display = displayByKey.get(key);
            if (!packageResource?.location && !display?.folder) continue;
            const projection = projectSkinResources(skin, display);
            const row: RepositoryDockRow = {
                ...display,
                shipId: String(skin.shipId),
                skinId: String(skin.skinId),
                displayName: display?.displayName || skin.name || `${repository.getShip(String(skin.shipId))?.name || skin.shipId} - ${skin.skinId}`,
                folder: projection.folder || packageResource?.location || display?.folder || '',
                prefab: projection.prefab || display?.prefab,
                mode: projection.mode || display?.mode,
            };
            const group = groups.get(row.shipId) || [];
            group.push(row);
            groups.set(row.shipId, group);
    }
    return groups;
}
