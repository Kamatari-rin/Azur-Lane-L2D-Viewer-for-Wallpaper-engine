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

export interface RuntimeRepositoryResult {
    repository: ShipSkinRepository;
    inputDiagnostics: readonly string[];
}

function usableStaticCatalog(input: unknown): unknown {
    if (!input || typeof input !== 'object' || !Array.isArray((input as any).ships)) return input;
    const source = input as any;
    const ships = source.ships.filter(ship => ship && typeof ship.shipId === 'string' && Array.isArray(ship.skins))
        .map(ship => ({
            ...ship,
            skins: ship.skins.filter(skin => skin && typeof skin.skinId === 'string'),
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
    if (!input || typeof input !== 'object' || !Array.isArray((input as any).models)) return input;
    const source = input as any;
    const models = source.models.filter(model => model && typeof model.prefab === 'string' &&
        typeof model.folder === 'string' && Array.isArray(model.layers) && Array.isArray(model.jpSkins))
        .map(model => ({
            ...model,
            layers: model.layers.filter(layer => layer && typeof layer.skeleton === 'string' &&
                Array.isArray(layer.atlases) && layer.atlases.every(atlas => typeof atlas === 'string')),
            jpSkins: model.jpSkins.filter(skin => skin && typeof skin.shipId === 'string' && typeof skin.skinId === 'string'),
        }));
    return { ...source, models };
}

export function createRuntimeRepository(staticCatalog: unknown, dockCatalog: unknown, spineCatalog: unknown): RuntimeRepositoryResult {
    const inputDiagnostics: string[] = [];
    let staticShips = [];
    let dockSkins = [];
    let spineMappings = [];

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

export function projectSkinResources(skin, legacySkin?): Record<string, unknown> {
    const resources = skin.resources;
    const painting = resources.find(resource => resource.role === 'painting');
    const portrait = resources.find(resource => resource.role === 'dock-portrait');
    const cubism = resources.find(resource => resource.type === 'cubism' || resource.role === 'model');
    const installed = resources.find(resource => resource.role === 'installed-skin');
    const spine = resources.find(resource => resource.type === 'spine');
    const voiceResources = resources.filter(resource => resource.role === 'voice-line');
    const packageResource = spine || installed;

    const legacyVoices = new Map((legacySkin?.voices || []).map(voice => [String(voice.key), voice]));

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
