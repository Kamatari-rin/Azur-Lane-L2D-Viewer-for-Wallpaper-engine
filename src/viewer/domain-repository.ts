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

export function createRuntimeRepository(staticCatalog: unknown, dockCatalog: unknown, spineCatalog: unknown): RuntimeRepositoryResult {
    const inputDiagnostics: string[] = [];
    let staticShips = [];
    let dockSkins = [];
    let spineMappings = [];

    try {
        staticShips = adaptStaticSkinCatalog(staticCatalog);
    } catch (error) {
        inputDiagnostics.push(`Static catalog: ${String(error)}`);
    }
    try {
        dockSkins = adaptDockCatalog(dockCatalog);
    } catch (error) {
        inputDiagnostics.push(`Dock catalog: ${String(error)}`);
    }
    try {
        spineMappings = adaptSpineCatalog(spineCatalog);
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

export function projectSkinResources(skin): Record<string, unknown> {
    const resources = skin.resources;
    const painting = resources.find(resource => resource.role === 'painting');
    const portrait = resources.find(resource => resource.role === 'dock-portrait');
    const cubism = resources.find(resource => resource.type === 'cubism' || resource.role === 'model');
    const installed = resources.find(resource => resource.role === 'installed-skin');
    const spine = resources.find(resource => resource.type === 'spine');
    const voiceResources = resources.filter(resource => resource.role === 'voice-line');
    const packageResource = spine || installed;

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
            key: resource.sourceIds.voiceKey,
            cue: resource.sourceIds.cue,
            audioPath: resource.location,
            available: resource.availability === 'available',
        })),
    };
}
