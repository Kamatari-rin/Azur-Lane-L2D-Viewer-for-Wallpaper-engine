import {
    CatalogDiagnostic,
    ResourceAvailability,
    ResourceVariant,
    Ship,
    Skin,
    SkinRef,
    SourceSkinIdentity,
    immutable,
    skinRefKey,
} from "./contracts.js";
import { SpineSkinMapping } from "./legacy-catalogs.js";

export interface PresentationAlias {
    readonly id: string;
    readonly canonical: SkinRef;
    readonly sourceRefs: readonly SkinRef[];
}

export interface RepositoryInput {
    readonly staticShips?: readonly Ship[];
    readonly dockSkins?: readonly Skin[];
    readonly spineMappings?: readonly SpineSkinMapping[];
    readonly aliases?: readonly PresentationAlias[];
}

export interface ResourceFilter {
    readonly type?: string;
    readonly role?: string;
    readonly availability?: ResourceAvailability;
    readonly capability?: string;
    readonly sourceId?: { readonly namespace: string; readonly value: string };
}

export interface PresentationResolution {
    readonly presentationId: string;
    readonly canonical: SkinRef;
    readonly sourceRefs: readonly SkinRef[];
}

export interface ShipSkinRepository {
    readonly ships: readonly Ship[];
    readonly diagnostics: readonly CatalogDiagnostic[];
    getShip(id: string): Ship | undefined;
    getSkin(ref: SkinRef): Skin | undefined;
    listSkins(shipId: string): readonly Skin[];
    getResources(ref: SkinRef, filter?: ResourceFilter): readonly ResourceVariant[];
    resolvePresentation(ref: SkinRef): PresentationResolution | undefined;
}

const sourceOrder = ["static-skin-catalog", "dock-catalog", "spine-catalog"];

function sourceRank(skin: Skin): number {
    const source = skin.provenance[0]?.sourceSystem;
    const rank = sourceOrder.indexOf(source || "");
    return rank < 0 ? sourceOrder.length : rank;
}

function compareText(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}

function compareSkin(left: Skin, right: Skin): number {
    return compareText(left.shipId, right.shipId) || compareText(left.skinId, right.skinId);
}

function canonicalValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonicalValue);
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        return Object.fromEntries(Object.keys(record).sort(compareText).map(key => [key, canonicalValue(record[key])]));
    }
    return value;
}

function canonicalJson(value: unknown): string {
    return JSON.stringify(canonicalValue(value));
}

function cloneJsonTree<T>(value: T): T {
    if (Array.isArray(value)) return value.map(item => cloneJsonTree(item)) as T;
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, cloneJsonTree(item)])) as T;
    }
    return value;
}

function cloneProvenance(records: readonly Skin["provenance"][number][]): Skin["provenance"] {
    return records
        .map(record => cloneJsonTree(record))
        .sort((left, right) => compareText(canonicalJson(left), canonicalJson(right)));
}

function cloneResource(resource: ResourceVariant): ResourceVariant {
    return {
        type: resource.type,
        role: resource.role,
        availability: resource.availability,
        ...(resource.location !== undefined ? { location: resource.location } : {}),
        ...(resource.locale !== undefined ? { locale: resource.locale } : {}),
        capabilities: [...resource.capabilities].sort(compareText),
        sourceIds: Object.fromEntries(Object.entries(resource.sourceIds).sort(([left], [right]) => compareText(left, right))),
        provenance: cloneProvenance(resource.provenance),
    };
}

function cloneSkin(skin: Skin): Skin {
    return {
        shipId: skin.shipId,
        skinId: skin.skinId,
        ...(skin.name !== undefined ? { name: skin.name } : {}),
        sourceIdentities: skin.sourceIdentities.map(identity => cloneJsonTree(identity)),
        resources: skin.resources.map(cloneResource),
        provenance: cloneProvenance(skin.provenance),
    };
}

function cloneShip(ship: Ship): Ship {
    return {
        id: ship.id,
        ...(ship.name !== undefined ? { name: ship.name } : {}),
        skins: ship.skins.map(cloneSkin),
        provenance: cloneProvenance(ship.provenance),
    };
}

function resourceSortKey(resource: ResourceVariant): string {
    return canonicalJson(resource);
}

function dedupeSourceIdentities(records: readonly SourceSkinIdentity[]): readonly SourceSkinIdentity[] {
    const unique = new Map<string, SourceSkinIdentity>();
    for (const record of records) {
        const key = JSON.stringify([record.shipId, record.skinId, record.sourceSystem, record.role || ""]);
        if (!unique.has(key)) unique.set(key, record);
    }
    return Array.from(unique.values()).sort((left, right) =>
        compareText(left.shipId, right.shipId) ||
        compareText(left.skinId, right.skinId) ||
        compareText(left.sourceSystem, right.sourceSystem) ||
        compareText(left.role || "", right.role || ""));
}

function freezeRef(ref: SkinRef): SkinRef {
    return immutable({ shipId: ref.shipId, skinId: ref.skinId });
}

function aliasKey(ref: SkinRef): string | undefined {
    if (!ref || typeof ref.shipId !== "string" || !ref.shipId || typeof ref.skinId !== "string" || !ref.skinId) return undefined;
    return skinRefKey(ref);
}

export function createShipSkinRepository(input: RepositoryInput): ShipSkinRepository {
    const diagnostics: CatalogDiagnostic[] = [];
    const candidates: Skin[] = [];
    const sourceShips = (input.staticShips || []).map(cloneShip);

    for (const ship of sourceShips) {
        for (const skin of ship.skins) candidates.push(skin);
    }
    candidates.push(...(input.dockSkins || []).map(cloneSkin), ...(input.spineMappings || []).map(cloneSkin));
    candidates.sort((left, right) =>
        compareSkin(left, right) ||
        sourceRank(left) - sourceRank(right) ||
        compareText(canonicalJson(left), canonicalJson(right)));

    const grouped = new Map<string, Skin[]>();
    for (const skin of candidates) {
        const key = skinRefKey(skin);
        const rows = grouped.get(key) || [];
        rows.push(skin);
        grouped.set(key, rows);
    }

    const mergedSkins: Skin[] = [];
    for (const rows of grouped.values()) {
        const orderedRows = [...rows].sort((left, right) =>
            sourceRank(left) - sourceRank(right) ||
            compareText(left.name || "", right.name || "") ||
            compareText(canonicalJson(left), canonicalJson(right)));
        const identity = orderedRows[0];
        const namedRows = orderedRows.filter(row => row.name !== undefined && row.name.trim().length > 0);
        const preferredName = namedRows[0]?.name;
        const distinctNames = Array.from(new Set(namedRows.map(row => row.name)));
        if (distinctNames.length > 1) {
            diagnostics.push({
                path: `skin(${identity.shipId},${identity.skinId}).name`,
                code: "metadata-conflict",
                message: `conflicting names ${distinctNames.map(name => JSON.stringify(name)).join(", ")}; selected ${JSON.stringify(preferredName)} by source precedence`,
            });
        }

        const resources = orderedRows.flatMap(row => row.resources);
        const claims = new Map<string, Set<string>>();
        for (const resource of resources) {
            for (const [namespace, value] of Object.entries(resource.sourceIds)) {
                const claimKey = `${resource.type}\u0000${resource.role}\u0000${namespace}`;
                const values = claims.get(claimKey) || new Set<string>();
                values.add(value);
                claims.set(claimKey, values);
            }
        }
        for (const [claim, values] of claims) {
            if (values.size > 1) {
                const [type, role, namespace] = claim.split("\u0000");
                diagnostics.push({
                    path: `skin(${identity.shipId},${identity.skinId}).resources.${role}.${namespace}`,
                    code: "resource-claim-conflict",
                    message: `conflicting ${type} resource identifiers retained: ${Array.from(values).sort(compareText).join(", ")}`,
                });
            }
        }

        const stableResources = resources
            .map((resource, index) => ({ resource, index, key: resourceSortKey(resource) }))
            .sort((left, right) => compareText(left.key, right.key) || left.index - right.index)
            .map(item => item.resource);
        const resourceCounts = new Map<string, number>();
        for (const resource of stableResources) {
            const key = resourceSortKey(resource);
            resourceCounts.set(key, (resourceCounts.get(key) || 0) + 1);
        }
        for (const [key, count] of resourceCounts) {
            if (count > 1) {
                diagnostics.push({
                    path: `skin(${identity.shipId},${identity.skinId}).resources`,
                    code: "duplicate-resource-mapping",
                    message: `retained ${count} identical resource mappings with signature ${key}`,
                });
            }
        }
        const sourceIdentities = dedupeSourceIdentities(orderedRows.flatMap(row => row.sourceIdentities));
        const provenance = immutable(orderedRows.flatMap(row => row.provenance));
        mergedSkins.push(immutable({
            shipId: identity.shipId,
            skinId: identity.skinId,
            ...(preferredName !== undefined ? { name: preferredName } : {}),
            sourceIdentities,
            resources: stableResources,
            provenance,
        }));
    }
    mergedSkins.sort(compareSkin);

    const shipsById = new Map<string, Ship>();
    const skinsByKey = new Map<string, Skin>();
    const skinsByShip = new Map<string, Skin[]>();
    for (const skin of mergedSkins) {
        skinsByKey.set(skinRefKey(skin), skin);
        const rows = skinsByShip.get(skin.shipId) || [];
        rows.push(skin);
        skinsByShip.set(skin.shipId, rows);
    }

    for (const sourceShip of [...sourceShips].sort((left, right) =>
        compareText(left.id, right.id) || compareText(canonicalJson(left), canonicalJson(right)))) {
        const existing = shipsById.get(sourceShip.id);
        if (existing && existing.name !== sourceShip.name && sourceShip.name !== undefined) {
            diagnostics.push({ path: `ship(${sourceShip.id}).name`, code: "metadata-conflict", message: "conflicting ship names; selected static catalog value" });
        }
        const skins = skinsByShip.get(sourceShip.id) || [];
        const mergedShip = immutable({
            id: sourceShip.id,
            ...(sourceShip.name !== undefined ? { name: sourceShip.name } : existing?.name ? { name: existing.name } : {}),
            skins,
            provenance: immutable([...(existing?.provenance || []), ...sourceShip.provenance]),
        });
        shipsById.set(sourceShip.id, mergedShip);
    }
    for (const skin of mergedSkins) {
        if (shipsById.has(skin.shipId)) continue;
        shipsById.set(skin.shipId, immutable({ id: skin.shipId, skins: skinsByShip.get(skin.shipId) || [], provenance: [] }));
    }

    const aliases = new Map<string, PresentationResolution>();
    const aliasEntries = [...(input.aliases || [])].map(alias => ({
        alias,
        id: alias && typeof alias.id === "string" ? alias.id : "",
    }))
        .sort((left, right) => compareText(left.id, right.id));
    const aliasIdCounts = new Map<string, number>();
    for (const entry of aliasEntries) {
        if (entry.id) aliasIdCounts.set(entry.id, (aliasIdCounts.get(entry.id) || 0) + 1);
    }
    const aliasCandidates = new Map<string, Array<{ resolution: PresentationResolution; path: string }>>();
    for (let index = 0; index < aliasEntries.length; index++) {
        const { alias, id } = aliasEntries[index];
        const path = `aliases[${index}]`;
        if (!alias || typeof alias !== "object") {
            diagnostics.push({ path, code: "invalid-alias", message: "expected an alias object" });
            continue;
        }
        if (!id || !alias.canonical || !Array.isArray(alias.sourceRefs) || alias.sourceRefs.length === 0) {
            diagnostics.push({ path, code: "invalid-alias", message: "alias requires a non-empty id, canonical identity, and at least one source identity" });
            continue;
        }
        if ((aliasIdCounts.get(id) || 0) > 1) {
            diagnostics.push({ path, code: "duplicate-alias-id", message: `presentation ID ${id} is declared more than once` });
            continue;
        }
        const canonicalKey = aliasKey(alias.canonical);
        const sourceKeys = alias.sourceRefs.map(aliasKey);
        if (!canonicalKey || sourceKeys.some(key => !key)) {
            diagnostics.push({ path, code: "invalid-alias", message: "alias contains an invalid shipId or skinId" });
            continue;
        }
        const allKeys = Array.from(new Set([canonicalKey, ...(sourceKeys as string[])])).sort(compareText);
        const missing = allKeys.filter(key => !skinsByKey.has(key));
        if (missing.length) {
            diagnostics.push({ path, code: "unresolved-alias", message: `alias references unknown skin identities: ${missing.join(", ")}` });
            continue;
        }
        const canonical = freezeRef(alias.canonical);
        const sourceRefs = immutable(allKeys.map(key => freezeRef(skinsByKey.get(key)!)));
        const resolution = immutable({ presentationId: id, canonical, sourceRefs });
        for (const key of allKeys) {
            const entries = aliasCandidates.get(key) || [];
            entries.push({ resolution, path });
            aliasCandidates.set(key, entries);
        }
    }
    const collidedAliasIds = new Set<string>();
    for (const [key, entries] of aliasCandidates) {
        const ids = Array.from(new Set(entries.map(entry => entry.resolution.presentationId)));
        if (ids.length > 1) {
            diagnostics.push({ path: entries.map(entry => entry.path).sort(compareText).join(","), code: "alias-collision", message: `skin identity ${key} belongs to conflicting presentation IDs: ${ids.sort(compareText).join(", ")}` });
            for (const id of ids) collidedAliasIds.add(id);
        }
    }
    for (const [key, entries] of aliasCandidates) {
        const ids = Array.from(new Set(entries.map(entry => entry.resolution.presentationId)));
        if (ids.length > 1 || ids.some(id => collidedAliasIds.has(id))) continue;
        if (ids.length === 1) {
            aliases.set(key, entries[0].resolution);
        }
    }

    const orderedShips = immutable(Array.from(shipsById.values()).sort((left, right) => compareText(left.id, right.id)));
    const orderedDiagnostics = immutable(diagnostics.sort((left, right) => compareText(left.path, right.path) || compareText(left.code, right.code) || compareText(left.message, right.message)));

    return Object.freeze({
        ships: orderedShips,
        diagnostics: orderedDiagnostics,
        getShip(id: string): Ship | undefined {
            return shipsById.get(id);
        },
        getSkin(ref: SkinRef): Skin | undefined {
            return skinsByKey.get(skinRefKey(ref));
        },
        listSkins(id: string): readonly Skin[] {
            return skinsByShip.get(id) || immutable([] as Skin[]);
        },
        getResources(ref: SkinRef, filter: ResourceFilter = {}): readonly ResourceVariant[] {
            const resources = skinsByKey.get(skinRefKey(ref))?.resources || [];
            return immutable(resources.filter(resource => {
                if (filter.type !== undefined && resource.type !== filter.type) return false;
                if (filter.role !== undefined && resource.role !== filter.role) return false;
                if (filter.availability !== undefined && resource.availability !== filter.availability) return false;
                if (filter.capability !== undefined && !resource.capabilities.includes(filter.capability)) return false;
                if (filter.sourceId && resource.sourceIds[filter.sourceId.namespace] !== filter.sourceId.value) return false;
                return true;
            }));
        },
        resolvePresentation(ref: SkinRef): PresentationResolution | undefined {
            return aliases.get(skinRefKey(ref));
        },
    });
}
