export type ShipId = string & { readonly __shipId: unique symbol };
export type SkinId = string & { readonly __skinId: unique symbol };

export interface SkinRef {
    readonly shipId: ShipId;
    readonly skinId: SkinId;
}

export type ResourceAvailability = "available" | "partial" | "missing" | "invalid" | "unknown";

export interface Provenance {
    readonly sourceSystem: string;
    readonly sourceUri?: string;
    readonly sourceRevision?: string;
    readonly sourceRecordId?: string;
    readonly observedAt?: string;
    readonly importer?: string;
    readonly verificationStatus?: "verified" | "inferred" | "unverified";
}

export interface ResourceVariant {
    readonly type: string;
    readonly role: string;
    readonly availability: ResourceAvailability;
    readonly location?: string;
    readonly locale?: string;
    readonly capabilities: readonly string[];
    readonly sourceIds: Readonly<Record<string, string>>;
    readonly provenance: readonly Provenance[];
}

export interface SourceSkinIdentity extends SkinRef {
    readonly sourceSystem: string;
    readonly role?: string;
}

export interface Skin extends SkinRef {
    readonly name?: string;
    readonly sourceIdentities: readonly SourceSkinIdentity[];
    readonly resources: readonly ResourceVariant[];
    readonly provenance: readonly Provenance[];
}

export interface Ship {
    readonly id: ShipId;
    readonly name?: string;
    readonly skins: readonly Skin[];
    readonly provenance: readonly Provenance[];
}

export interface CatalogDiagnostic {
    readonly path: string;
    readonly code: string;
    readonly message: string;
}

export class CatalogValidationError extends Error {
    constructor(readonly diagnostics: readonly CatalogDiagnostic[]) {
        super(diagnostics.map(item => `${item.path}: ${item.message}`).join("\n"));
        this.name = "CatalogValidationError";
    }
}

export function shipId(value: string): ShipId {
    if (!value) throw new TypeError("shipId must not be empty");
    return value as ShipId;
}

export function skinId(value: string): SkinId {
    if (!value) throw new TypeError("skinId must not be empty");
    return value as SkinId;
}

export function skinRefKey(ref: SkinRef): string {
    return JSON.stringify([ref.shipId, ref.skinId]);
}

export function immutable<T>(value: T): T {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const child of Object.values(value)) immutable(child);
    }
    return value;
}
