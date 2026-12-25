import type { ShipSkinRepository, Skin, SkinRef } from '../domain/index.js';

export interface LegacyVoiceLine {
    readonly key: string;
    readonly cue?: string;
    readonly audioPath?: string;
    readonly text?: string;
    readonly available?: boolean;
    readonly own?: boolean;
}

export interface LegacySkinMetadata {
    readonly voices?: readonly LegacyVoiceLine[];
}

export interface SkinProjection {
    readonly name?: string;
    readonly painting: string | null;
    readonly imagePath: string | null;
    readonly imageAvailable: boolean;
    readonly dockPortraitPath: string | null;
    readonly dockPortraitAvailable: boolean;
    readonly animationPrefab: string | null;
    readonly folder: string | null;
    readonly prefab: string | null;
    readonly mode: string | null;
    readonly voices: readonly LegacyVoiceLine[];
}

export interface RuntimeRepositoryState {
    readonly repository: ShipSkinRepository;
    readonly inputDiagnostics: readonly string[];
}

export interface RuntimeCatalogProjection {
    readonly shipId: string;
    readonly skinId: string;
    readonly sourceSkinIds: readonly string[];
    readonly displayName: string;
    readonly mode: string;
    readonly folder: string | null;
    readonly prefab: string | null;
    readonly painting: string | null;
    readonly imagePath: string | null;
    readonly imageAvailable: boolean;
    readonly dockPortraitPath: string | null;
    readonly dockPortraitAvailable: boolean;
    readonly staticAvailable: boolean;
    readonly dynamicAvailable: boolean;
    readonly isDefault: boolean;
    readonly voices: readonly LegacyVoiceLine[];
    readonly dualForm?: boolean;
    readonly cubismSkinId?: string;
    readonly spineSkinId?: string;
    readonly spineFolder?: string;
    readonly spinePrefab?: string;
    readonly dualFormMode?: string;
    readonly modes?: readonly string[];
}

export interface RepositoryCatalogInput {
    readonly staticCatalog: unknown;
    readonly dockCatalog: unknown;
    readonly spineCatalog: unknown;
}

export function skinKey(ref: SkinRef): string {
    return `${String(ref.shipId)}\u0000${String(ref.skinId)}`;
}

export function resourceSkin(repository: ShipSkinRepository, ref: SkinRef): Skin | undefined {
    return repository.getSkin(ref);
}
