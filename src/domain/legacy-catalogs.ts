import {
    CatalogDiagnostic,
    CatalogValidationError,
    Provenance,
    ResourceAvailability,
    ResourceVariant,
    Ship,
    ShipId,
    Skin,
    SkinId,
    SourceSkinIdentity,
    immutable,
    shipId,
    skinId,
} from "./contracts.js";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, path: string, diagnostics: CatalogDiagnostic[]): string | undefined {
    if (typeof value !== "string" || value.length === 0) {
        diagnostics.push({ path, code: "required-string", message: "expected a non-empty string" });
        return undefined;
    }
    return value;
}

function optionalString(value: unknown, path: string, diagnostics: CatalogDiagnostic[]): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "string") {
        diagnostics.push({ path, code: "optional-string", message: "expected a string when present" });
        return undefined;
    }
    return value;
}

function optionalBoolean(value: unknown, path: string, diagnostics: CatalogDiagnostic[]): boolean | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "boolean") {
        diagnostics.push({ path, code: "optional-boolean", message: "expected a boolean when present" });
        return undefined;
    }
    return value;
}

function optionalProvenance(sourceSystem: string, sourceRecordId?: string, sourceRevision?: string): readonly Provenance[] {
    return immutable([{
        sourceSystem,
        ...(sourceRecordId ? { sourceRecordId } : {}),
        ...(sourceRevision ? { sourceRevision } : {}),
        verificationStatus: "unverified" as const,
    }]);
}

function makeResource(
    type: string,
    role: string,
    availability: ResourceAvailability,
    location: string | undefined,
    sourceIds: Record<string, string>,
    provenance: readonly Provenance[],
    capabilities: string[] = [],
    locale?: string,
): ResourceVariant {
    return immutable({
        type,
        role,
        availability,
        ...(location ? { location } : {}),
        ...(locale ? { locale } : {}),
        capabilities,
        sourceIds,
        provenance,
    });
}

function availabilityFromLegacyFlag(flag: boolean | undefined, location: string | undefined): ResourceAvailability {
    if (flag === false) return "missing";
    if (flag === true && location) return "available";
    if (flag === true) return "partial";
    return "unknown";
}

function freezeSkin(
    ship: ShipId,
    skin: SkinId,
    name: string | undefined,
    resources: ResourceVariant[],
    provenance: readonly Provenance[],
    sourceIdentities: readonly SourceSkinIdentity[] = [],
): Skin {
    return immutable({
        shipId: ship,
        skinId: skin,
        ...(name !== undefined ? { name } : {}),
        sourceIdentities,
        resources,
        provenance,
    });
}

function finish<T>(diagnostics: CatalogDiagnostic[], value: T): T {
    if (diagnostics.length) throw new CatalogValidationError(immutable(diagnostics));
    return immutable(value);
}

export function adaptStaticSkinCatalog(input: unknown): readonly Ship[] {
    const diagnostics: CatalogDiagnostic[] = [];
    if (!isObject(input)) throw new CatalogValidationError([{ path: "$", code: "object", message: "expected a catalog object" }]);
    if (!Array.isArray(input.ships)) throw new CatalogValidationError([{ path: "ships", code: "array", message: "expected an array" }]);
    if (input.schemaVersion !== undefined && (!Number.isInteger(input.schemaVersion) || (input.schemaVersion as number) < 1)) {
        diagnostics.push({ path: "schemaVersion", code: "positive-integer", message: "expected a positive integer when present" });
    }
    if (input.source !== undefined && !isObject(input.source)) diagnostics.push({ path: "source", code: "object", message: "expected an object when present" });

    const seenShips = new Set<string>();
    const ships: Ship[] = [];
    input.ships.forEach((rawShip, shipIndex) => {
        const path = `ships[${shipIndex}]`;
        if (!isObject(rawShip)) {
            diagnostics.push({ path, code: "object", message: "expected a ship object" });
            return;
        }
        const rawShipId = requiredString(rawShip.shipId, `${path}.shipId`, diagnostics);
        const name = optionalString(rawShip.name, `${path}.name`, diagnostics);
        if (!Array.isArray(rawShip.skins)) diagnostics.push({ path: `${path}.skins`, code: "array", message: "expected an array" });
        if (!rawShipId || !Array.isArray(rawShip.skins)) return;
        if (seenShips.has(rawShipId)) diagnostics.push({ path: `${path}.shipId`, code: "duplicate-ship", message: `duplicate shipId ${rawShipId}` });
        seenShips.add(rawShipId);
        const id = shipId(rawShipId);
        const seenSkins = new Set<string>();
        const skins: Skin[] = [];

        rawShip.skins.forEach((rawSkin, skinIndex) => {
            const skinPath = `${path}.skins[${skinIndex}]`;
            if (!isObject(rawSkin)) {
                diagnostics.push({ path: skinPath, code: "object", message: "expected a skin object" });
                return;
            }
            const rawSkinId = requiredString(rawSkin.skinId, `${skinPath}.skinId`, diagnostics);
            const skinName = optionalString(rawSkin.name, `${skinPath}.name`, diagnostics);
            const sourceSkinIds: string[] = [];
            if (rawSkin.sourceSkinIds !== undefined) {
                if (!Array.isArray(rawSkin.sourceSkinIds)) {
                    diagnostics.push({ path: `${skinPath}.sourceSkinIds`, code: "array", message: "expected an array when present" });
                } else {
                    rawSkin.sourceSkinIds.forEach((sourceId, sourceIndex) => {
                        const value = requiredString(sourceId, `${skinPath}.sourceSkinIds[${sourceIndex}]`, diagnostics);
                        if (value) sourceSkinIds.push(value);
                    });
                }
            }
            if (!rawSkinId) return;
            if (seenSkins.has(rawSkinId)) diagnostics.push({ path: `${skinPath}.skinId`, code: "duplicate-skin", message: `duplicate skin identity (${rawShipId}, ${rawSkinId})` });
            seenSkins.add(rawSkinId);
            const provenance = optionalProvenance("static-skin-catalog", `${rawShipId}/${rawSkinId}`, typeof input.source === "object" && input.source !== null && typeof (input.source as JsonObject).revision === "string" ? (input.source as JsonObject).revision as string : undefined);
            const resources: ResourceVariant[] = [];
            const painting = optionalString(rawSkin.painting, `${skinPath}.painting`, diagnostics);
            const animationPrefab = optionalString(rawSkin.animationPrefab, `${skinPath}.animationPrefab`, diagnostics);
            const kind = optionalString(rawSkin.kind, `${skinPath}.kind`, diagnostics);
            const imagePath = optionalString(rawSkin.imagePath, `${skinPath}.imagePath`, diagnostics);
            const imageAvailable = optionalBoolean(rawSkin.imageAvailable, `${skinPath}.imageAvailable`, diagnostics);
            if (painting !== undefined || imagePath !== undefined || imageAvailable !== undefined) {
                resources.push(makeResource("image", "painting", availabilityFromLegacyFlag(imageAvailable, imagePath), imagePath, painting ? { painting } : {}, provenance, ["static-display"]));
            }
            if (animationPrefab !== undefined) {
                resources.push(makeResource(kind === "live2d" ? "cubism" : "animation", "model", "unknown", undefined, { animationPrefab }, provenance, ["animated"]));
            }
            const portraitPath = optionalString(rawSkin.dockPortraitPath, `${skinPath}.dockPortraitPath`, diagnostics);
            const portraitAvailable = optionalBoolean(rawSkin.dockPortraitAvailable, `${skinPath}.dockPortraitAvailable`, diagnostics);
            if (portraitPath !== undefined || portraitAvailable !== undefined || painting !== undefined) {
                resources.push(makeResource("image", "dock-portrait", availabilityFromLegacyFlag(portraitAvailable, portraitPath), portraitPath, painting ? { painting } : {}, provenance, ["dock-thumbnail"]));
            }
            if (rawSkin.voices !== undefined && !Array.isArray(rawSkin.voices)) diagnostics.push({ path: `${skinPath}.voices`, code: "array", message: "expected an array when present" });
            if (Array.isArray(rawSkin.voices)) {
                rawSkin.voices.forEach((rawVoice, voiceIndex) => {
                    const voicePath = `${skinPath}.voices[${voiceIndex}]`;
                    if (!isObject(rawVoice)) {
                        diagnostics.push({ path: voicePath, code: "object", message: "expected a voice object" });
                        return;
                    }
                    const key = requiredString(rawVoice.key, `${voicePath}.key`, diagnostics);
                    const cue = optionalString(rawVoice.cue, `${voicePath}.cue`, diagnostics);
                    const audioPath = optionalString(rawVoice.audioPath, `${voicePath}.audioPath`, diagnostics);
                    const available = optionalBoolean(rawVoice.available, `${voicePath}.available`, diagnostics);
                    if (key) resources.push(makeResource("audio", "voice-line", availabilityFromLegacyFlag(available, audioPath), audioPath, { voiceKey: key, ...(cue ? { cue } : {}) }, provenance, ["audio-playback"], "ja-JP"));
                });
            }
            const sourceIdentities = sourceSkinIds.map(sourceId => immutable({
                shipId: id,
                skinId: skinId(sourceId),
                sourceSystem: "static-skin-catalog",
            }));
            skins.push(freezeSkin(id, skinId(rawSkinId), skinName, resources, provenance, sourceIdentities));
        });
        ships.push(immutable({ id, ...(name !== undefined ? { name } : {}), skins, provenance: optionalProvenance("static-skin-catalog", rawShipId) }));
    });
    return finish(diagnostics, ships);
}

export function adaptDockCatalog(input: unknown): readonly Skin[] {
    const diagnostics: CatalogDiagnostic[] = [];
    if (!Array.isArray(input)) throw new CatalogValidationError([{ path: "$", code: "array", message: "expected a Dock catalog array" }]);
    const seen = new Set<string>();
    const skins: Skin[] = [];
    input.forEach((row, index) => {
        const path = `[${index}]`;
        if (!isObject(row)) {
            diagnostics.push({ path, code: "object", message: "expected a Dock row object" });
            return;
        }
        const ship = requiredString(row.shipId, `${path}.shipId`, diagnostics);
        const skin = requiredString(row.skinId, `${path}.skinId`, diagnostics);
        const displayName = requiredString(row.displayName, `${path}.displayName`, diagnostics);
        const folder = requiredString(row.folder, `${path}.folder`, diagnostics);
        const prefab = optionalString(row.prefab, `${path}.prefab`, diagnostics);
        const mode = optionalString(row.mode, `${path}.mode`, diagnostics);
        if (!ship || !skin || !displayName || !folder) return;
        const key = `${ship}\u0000${skin}`;
        if (seen.has(key)) diagnostics.push({ path, code: "duplicate-skin", message: `duplicate skin identity (${ship}, ${skin})` });
        seen.add(key);
        const provenance = optionalProvenance("dock-catalog", `${ship}/${skin}`);
        const packageResource = makeResource(mode === "spine" ? "spine" : "package", "installed-skin", "unknown", folder, {
            folder,
            ...(prefab ? { prefab } : {}),
            ...(mode ? { mode } : {}),
        }, provenance, ["local-package"]);
        skins.push(freezeSkin(shipId(ship), skinId(skin), displayName, [packageResource], provenance));
    });
    return finish(diagnostics, skins);
}

export interface SpineSkinMapping extends Skin {
    readonly prefab: string;
    readonly sourcePrefab?: string;
}

export function adaptSpineCatalog(input: unknown): readonly SpineSkinMapping[] {
    const diagnostics: CatalogDiagnostic[] = [];
    if (!isObject(input) || !Array.isArray(input.models)) throw new CatalogValidationError([{ path: "$", code: "models-array", message: "expected an object with a models array" }]);
    if (input.schemaVersion !== undefined && (!Number.isInteger(input.schemaVersion) || (input.schemaVersion as number) < 1)) {
        diagnostics.push({ path: "schemaVersion", code: "positive-integer", message: "expected a positive integer when present" });
    }
    const mappings: SpineSkinMapping[] = [];
    input.models.forEach((rawModel, modelIndex) => {
        const modelPath = `models[${modelIndex}]`;
        if (!isObject(rawModel)) {
            diagnostics.push({ path: modelPath, code: "object", message: "expected a Spine model object" });
            return;
        }
        const prefab = requiredString(rawModel.prefab, `${modelPath}.prefab`, diagnostics);
        const folder = requiredString(rawModel.folder, `${modelPath}.folder`, diagnostics);
        if (!Array.isArray(rawModel.layers) || rawModel.layers.length === 0) {
            diagnostics.push({ path: `${modelPath}.layers`, code: "layers-array", message: "expected a non-empty layers array" });
        } else {
            rawModel.layers.forEach((layer, layerIndex) => {
                const layerPath = `${modelPath}.layers[${layerIndex}]`;
                if (!isObject(layer)) {
                    diagnostics.push({ path: layerPath, code: "object", message: "expected a Spine layer object" });
                    return;
                }
                requiredString(layer.skeleton, `${layerPath}.skeleton`, diagnostics);
                if (!Array.isArray(layer.atlases) || layer.atlases.length === 0) {
                    diagnostics.push({ path: `${layerPath}.atlases`, code: "atlases-array", message: "expected a non-empty atlas path array" });
                } else {
                    layer.atlases.forEach((atlas, atlasIndex) => requiredString(atlas, `${layerPath}.atlases[${atlasIndex}]`, diagnostics));
                }
            });
        }
        if (!Array.isArray(rawModel.jpSkins)) diagnostics.push({ path: `${modelPath}.jpSkins`, code: "array", message: "expected an array" });
        if (!prefab || !folder || !Array.isArray(rawModel.jpSkins) || !Array.isArray(rawModel.layers)) return;
        rawModel.jpSkins.forEach((rawMapping, mappingIndex) => {
            const path = `${modelPath}.jpSkins[${mappingIndex}]`;
            if (!isObject(rawMapping)) {
                diagnostics.push({ path, code: "object", message: "expected a JP skin mapping object" });
                return;
            }
            const ship = requiredString(rawMapping.shipId, `${path}.shipId`, diagnostics);
            const skin = requiredString(rawMapping.skinId, `${path}.skinId`, diagnostics);
            const sourcePrefab = optionalString(rawMapping.prefab, `${path}.prefab`, diagnostics);
            const name = optionalString(rawMapping.nameJP, `${path}.nameJP`, diagnostics);
            const painting = optionalString(rawMapping.painting, `${path}.painting`, diagnostics);
            if (!ship || !skin) return;
            const provenance = optionalProvenance("spine-catalog", `${ship}/${skin}`);
            const resources = [makeResource("spine", "animated-painting", "unknown", folder, { prefab, folder, ...(sourcePrefab ? { sourcePrefab } : {}), ...(painting ? { painting } : {}) }, provenance, ["animated", "spine-rendering"] )];
            mappings.push(immutable({
                ...freezeSkin(shipId(ship), skinId(skin), name, resources, provenance),
                prefab,
                ...(sourcePrefab ? { sourcePrefab } : {}),
            }));
        });
    });
    return finish(diagnostics, mappings);
}
