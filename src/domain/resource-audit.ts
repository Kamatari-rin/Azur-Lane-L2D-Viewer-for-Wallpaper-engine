import type { ShipSkinRepository, Skin } from "./index.js";

export const RESOURCE_POLICY_VERSION = 1;
export const RESOURCE_REQUIREMENTS = Object.freeze({
    dockPortrait: "required",
    staticPainting: "required",
    effectiveJpVoice: "required",
    cubism: "optional",
    spine: "optional",
    extraAnimations: "optional",
    expressions: "optional",
});

export type AuditSeverity = "error" | "warning";
export type AuditStatus = "missing" | "unknown" | "invalid" | "unavailable" | "present";

export interface ResourceAuditIssue {
    readonly code: string;
    readonly severity: AuditSeverity;
    readonly status: AuditStatus;
    readonly shipId: string;
    readonly skinId: string;
    readonly resourceType: string;
    readonly role: string;
    readonly message: string;
    readonly sourceIds: Readonly<Record<string, string>>;
    readonly sourceIdentities: Skin["sourceIdentities"];
    readonly provenance: Skin["provenance"];
    readonly location?: string;
}

export interface ResourceAuditResult {
    readonly policyVersion: number;
    readonly skinsAudited: number;
    readonly issues: readonly ResourceAuditIssue[];
}

export type ResourceFileCheck = (path: string, resourceType: string) => "present" | "missing" | "invalid" | "unknown";

interface CandidateResult {
    readonly status: AuditStatus;
    readonly resource?: Skin["resources"][number];
}

function evaluateCandidate(
    resource: Skin["resources"][number],
    type: string,
    check: ResourceFileCheck,
    isValidPath: (path: string) => boolean,
): CandidateResult {
    if (resource.availability === "invalid") return { status: "invalid", resource };
    if (resource.location) {
        if (!isValidPath(resource.location)) return { status: "invalid", resource };
        return { status: check(resource.location, type), resource };
    }
    if (resource.availability === "missing") return { status: "unavailable", resource };
    return { status: "unknown", resource };
}

function makeIssue(skin: Skin, type: string, role: string, candidate: CandidateResult): ResourceAuditIssue {
    const { status, resource } = candidate;
    return {
        code: `${type}-${status}`,
        severity: status === "unknown" ? "warning" : "error",
        status,
        shipId: skin.shipId,
        skinId: skin.skinId,
        resourceType: type,
        role,
        message: status === "unknown" ? `${type} availability is not verified` : `${type} resource is ${status}`,
        sourceIds: resource?.sourceIds || {},
        sourceIdentities: skin.sourceIdentities,
        provenance: resource?.provenance || skin.provenance,
        ...(resource?.location ? { location: resource.location } : {}),
    };
}

function evaluateCandidates(
    skin: Skin,
    type: string,
    role: string,
    resources: readonly Skin["resources"][number][],
    check: ResourceFileCheck,
    isValidPath: (path: string) => boolean,
    emptyStatus: AuditStatus = "missing",
): ResourceAuditIssue | undefined {
    if (resources.length === 0) return makeIssue(skin, type, role, { status: emptyStatus });
    const results = resources.map(resource => evaluateCandidate(resource, type, check, isValidPath));
    if (results.some(result => result.status === "present")) return undefined;
    const statusOrder: AuditStatus[] = ["unknown", "missing", "invalid", "unavailable"];
    const selected = statusOrder.find(status => results.some(result => result.status === status)) || "unknown";
    const candidate = results.find(result => result.status === selected)!;
    return makeIssue(skin, type, role, candidate);
}

function compareText(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}

export function auditSkinResources(repository: ShipSkinRepository, checkFile: ResourceFileCheck, isValidPath: (path: string) => boolean): ResourceAuditResult {
    const issues: ResourceAuditIssue[] = [];
    const skins = repository.ships.flatMap(ship => ship.skins);
    for (const skin of skins) {
        const portrait = evaluateCandidates(skin, "dock-portrait", "dock-portrait",
            skin.resources.filter(resource => resource.role === "dock-portrait"), checkFile, isValidPath);
        if (portrait) issues.push(portrait);

        const painting = evaluateCandidates(skin, "static-painting", "painting",
            skin.resources.filter(resource => resource.role === "painting"), checkFile, isValidPath);
        if (painting) issues.push(painting);

        const ownVoices = skin.resources.filter(resource => resource.role === "voice-line" && resource.locale === "ja-JP");
        const inheritedVoices = ownVoices.length ? [] : skin.sourceIdentities.flatMap(ref =>
            repository.getSkin(ref)?.resources.filter(resource => resource.role === "voice-line" && resource.locale === "ja-JP") || []);
        const voice = evaluateCandidates(skin, "jp-voice", "effective-voice", ownVoices.length ? ownVoices : inheritedVoices, checkFile, isValidPath, "unknown");
        if (voice) issues.push(voice);
    }
    issues.sort((left, right) => compareText(left.shipId, right.shipId) || compareText(left.skinId, right.skinId) || compareText(left.resourceType, right.resourceType) || compareText(left.code, right.code));
    return Object.freeze({ policyVersion: RESOURCE_POLICY_VERSION, skinsAudited: skins.length, issues: Object.freeze(issues) });
}
