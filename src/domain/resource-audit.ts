import type { ShipSkinRepository, Skin, SkinRef } from "./index.js";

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

function issue(skin: Skin, type: string, role: string, status: AuditStatus, check: ResourceFileCheck, resource?: Skin["resources"][number]): ResourceAuditIssue {
    const fileStatus = resource?.location ? check(resource.location, type) : status;
    const resolved = fileStatus === "present" ? "present" : fileStatus;
    const isOptional = role === "optional";
    return {
        code: `${type}-${resolved}`,
        severity: isOptional || resolved === "unknown" ? "warning" : resolved === "present" ? "warning" : "error",
        status: resolved,
        shipId: skin.shipId,
        skinId: skin.skinId,
        resourceType: type,
        role,
        message: resolved === "present" ? "Resource file is present" : `${type} resource is ${resolved}`,
        sourceIds: resource?.sourceIds || {},
        sourceIdentities: skin.sourceIdentities,
        provenance: resource?.provenance || skin.provenance,
        ...(resource?.location ? { location: resource.location } : {}),
    };
}

function checkResource(skin: Skin, type: string, role: string, check: ResourceFileCheck, valid?: (path: string) => boolean): ResourceAuditIssue | undefined {
    const matches = skin.resources.filter(resource => resource.role === role || (type === "static-painting" && resource.role === "painting"));
    const resource = matches.find(item => item.availability === "available") || matches[0];
    if (!resource) return issue(skin, type, role, "missing", check);
    if (resource.availability === "invalid" || (resource.location && valid && !valid(resource.location))) return issue(skin, type, role, "invalid", check, resource);
    if (resource.availability === "missing") return issue(skin, type, role, "unavailable", check, resource);
    if (resource.availability === "unknown" || resource.availability === "partial") return issue(skin, type, role, "unknown", check, resource);
    return issue(skin, type, role, "present", check, resource);
}

export function auditSkinResources(repository: ShipSkinRepository, checkFile: ResourceFileCheck, isValidPath: (path: string) => boolean): ResourceAuditResult {
    const issues: ResourceAuditIssue[] = [];
    const skins = repository.ships.flatMap(ship => ship.skins);
    for (const skin of skins) {
        for (const [type, role, matcher] of [
            ["dock-portrait", "dock-portrait", (path: string) => /^assets\/(?:static-skins\/dock-icons\/[^/]+|dock-full\/portraits\/[^/]+|[^/]+\/icon)\.(?:png|webp|jpg|jpeg)$/i.test(path)],
            ["static-painting", "painting", (path: string) => /^assets\/(?:static-skins\/images\/[^/]+|[^/]+\/[^/]+)\.(?:png|webp|jpg|jpeg)$/i.test(path)],
        ] as const) {
            const finding = checkResource(skin, type, role, checkFile, matcher);
            if (finding && finding.status !== "present") issues.push(finding);
        }
        const voices = skin.resources.filter(resource => resource.role === "voice-line" && resource.locale === "ja-JP");
        const effectiveVoices = voices.length ? voices : skin.sourceIdentities.flatMap(ref =>
            repository.getSkin(ref)?.resources.filter(resource => resource.role === "voice-line" && resource.locale === "ja-JP") || []);
        if (!effectiveVoices.length) {
            issues.push(issue(skin, "jp-voice", "effective-voice", "unknown", checkFile));
        } else {
            const resource = effectiveVoices.find(item => item.availability === "available") || effectiveVoices[0];
            const finding = resource.availability === "available"
                ? issue(skin, "jp-voice", "effective-voice", "present", checkFile, resource)
                : issue(skin, "jp-voice", "effective-voice", resource.availability === "invalid" ? "invalid" : resource.availability === "missing" ? "unavailable" : "unknown", checkFile, resource);
            if (finding.status !== "present") issues.push(finding);
        }
    }
    issues.sort((a, b) => a.shipId.localeCompare(b.shipId) || a.skinId.localeCompare(b.skinId) || a.resourceType.localeCompare(b.resourceType) || a.code.localeCompare(b.code));
    return Object.freeze({ policyVersion: RESOURCE_POLICY_VERSION, skinsAudited: skins.length, issues: Object.freeze(issues) });
}
