const fs = require('node:fs');
const path = require('node:path');

function compareText(left, right) {
    return left < right ? -1 : left > right ? 1 : 0;
}

function safeRelativePath(value) {
    return typeof value === 'string' && value.startsWith('assets/') && !value.split('/').includes('..') && !path.isAbsolute(value);
}

function inspectFile(root, relativePath) {
    if (!safeRelativePath(relativePath)) return { status: 'invalid-path' };
    const fullPath = path.resolve(root, relativePath);
    if (!fullPath.startsWith(`${path.resolve(root)}${path.sep}`)) return { status: 'invalid-path' };
    try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile() || stat.size === 0) return { status: 'invalid-file' };
        return { status: 'present', size: stat.size };
    } catch (error) {
        return error.code === 'ENOENT' ? { status: 'missing' } : { status: 'unreadable', errorCode: error.code || 'filesystem-error' };
    }
}

function staticVoiceRoutes(repository, staticShip, skin, domainSkin, assetsRoot) {
    if (!staticShip || !skin) return { status: 'unknown', actions: [], reason: 'static-catalog-skin-unavailable' };
    const base = staticShip.skins.find(item => item.isDefault === true);
    const baseByKey = new Map((base?.voices || []).map(voice => [voice.key, { ...voice, sourceSkinId: String(base.skinId), inherited: true }]));
    const effective = new Map(baseByKey);
    for (const voice of skin.voices || []) {
        const baseVoice = baseByKey.get(voice.key);
        const isSpecific = skin !== base && (voice.own === true || (voice.own !== false && baseVoice?.cue && voice.cue && voice.cue !== baseVoice.cue));
        effective.set(voice.key, { ...voice, sourceSkinId: isSpecific || !baseVoice ? String(skin.skinId) : String(base.skinId), inherited: Boolean(baseVoice && skin !== base && !isSpecific) });
    }
    const actions = Array.from(effective.entries()).sort(([left], [right]) => compareText(left, right)).map(([action, voice]) => {
        const file = typeof voice.audioPath === 'string' ? inspectFile(assetsRoot, voice.audioPath) : { status: 'no-path' };
        const verified = voice.available === true && file.status === 'present';
        return {
            action,
            cue: voice.cue || null,
            sourceSkinId: voice.sourceSkinId,
            inherited: voice.inherited,
            availableDeclared: voice.available === true ? 'available' : voice.available === false ? 'unavailable' : 'unknown',
            path: voice.audioPath || null,
            fileStatus: file.status,
            verified,
        };
    });
    const sourceSkinIds = Array.from(new Set(actions.map(item => item.sourceSkinId))).sort();
    const sourceProvenance = sourceSkinIds.map(sourceSkinId => {
        const sourceSkin = repository.getSkin({ shipId: String(staticShip.shipId), skinId: sourceSkinId });
        const provenance = sourceSkin?.resources.filter(resource => resource.role === 'voice-line').flatMap(resource => resource.provenance) || [];
        const unique = new Map(provenance.map(item => [JSON.stringify(item), item]));
        return { sourceSkinId, provenance: Array.from(unique.values()) };
    });
    return { status: actions.some(item => item.verified) ? 'verified' : actions.length ? 'unverified' : 'no-voice-data', sourceProvenance, actions };
}

function inspectVoiceIndex(root, folder) {
    if (!folder) return { status: 'no-package', path: null, actions: [] };
    const relativePath = `assets/${folder}/voice-index.json`;
    const file = inspectFile(root, relativePath);
    if (file.status === 'missing') return { status: 'missing', path: relativePath, actions: [] };
    if (file.status !== 'present') return { status: 'unreadable', path: relativePath, actions: [], reason: file.status };
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(path.resolve(root, relativePath), 'utf8')); }
    catch { return { status: 'invalid-json', path: relativePath, actions: [] }; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { status: 'invalid-shape', path: relativePath, actions: [] };
    const actions = Object.entries(parsed).sort(([left], [right]) => compareText(left, right)).map(([action, cue]) => {
        const validAction = /^[a-z0-9_-]+$/i.test(action);
        const validCue = typeof cue === 'string' && /^[a-z0-9_-]+$/i.test(cue);
        if (!validAction || !validCue) return { action, cue: typeof cue === 'string' ? cue : null, status: 'invalid-mapping', path: null };
        const audioPath = `assets/${folder}/sounds/${cue}.ogg`;
        const audio = inspectFile(root, audioPath);
        return { action, cue, status: audio.status === 'present' ? 'verified' : `ogg-${audio.status}`, path: audioPath };
    });
    return { status: 'valid', path: relativePath, actions };
}

function auditVoiceRouting(repository, staticCatalog, dockCatalog, assetsRoot) {
    const staticByShip = new Map((staticCatalog?.ships || []).map(ship => [String(ship.shipId), ship]));
    const dockByKey = new Map((dockCatalog || []).map(row => [`${row.shipId}\u0000${row.skinId}`, row]));
    const skins = [];
    for (const ship of repository.ships) {
        for (const skin of ship.skins) {
            const key = `${ship.id}\u0000${skin.skinId}`;
            const staticShip = staticByShip.get(String(ship.id));
            const staticSkin = staticShip?.skins.find(row => String(row.skinId) === String(skin.skinId));
            const dock = dockByKey.get(key);
            const packageFolder = dock?.folder || null;
            const packageIndex = inspectVoiceIndex(assetsRoot, packageFolder);
            const staticFallback = staticVoiceRoutes(repository, staticShip, staticSkin, skin, assetsRoot);
            const staticByAction = new Map(staticFallback.actions.map(item => [item.action, item]));
            const indexActions = packageIndex.actions.map(item => {
                const fallback = staticByAction.get(item.action);
                const fallbackVerified = Boolean(fallback?.verified);
                const missingMapping = item.status === 'invalid-mapping';
                const missingIndexedAudio = /^ogg-/.test(item.status);
                return {
                    ...item,
                    staticFallback: fallback ? { available: fallback.verified, path: fallback.path, sourceSkinId: fallback.sourceSkinId, inherited: fallback.inherited, fileStatus: fallback.fileStatus } : null,
                    alr095FallbackHelps: missingMapping && fallbackVerified,
                    alr095FallbackCannotHelp: missingIndexedAudio,
                    indexedOggFailureHasStaticCandidate: missingIndexedAudio && fallbackVerified,
                    indexedOggFailureUncovered: missingIndexedAudio && !fallbackVerified,
                };
            });
            const verifiedIndexCount = indexActions.filter(item => item.status === 'verified').length;
            const brokenIndexActions = indexActions.filter(item => item.status !== 'verified');
            const fallbackVerifiedCount = staticFallback.actions.filter(item => item.verified).length;
            const inheritedFallbackCount = staticFallback.actions.filter(item => item.verified && item.inherited).length;
            let classification;
            if (packageIndex.status === 'valid' && brokenIndexActions.length) classification = fallbackVerifiedCount ? 'index-route-failures-fallback-available' : 'index-route-failures-uncovered';
            else if (packageIndex.status === 'valid' && verifiedIndexCount) classification = 'package-index-verified';
            else if (fallbackVerifiedCount) classification = inheritedFallbackCount ? 'static-fallback-inherited-verified' : 'static-fallback-verified';
            else if (staticFallback.status === 'no-voice-data') classification = 'no-confirmed-voice-source';
            else if (packageIndex.status === 'missing') classification = 'index-missing-static-unverified';
            else classification = `voice-source-unverified-${packageIndex.status}`;
            skins.push({
                shipId: String(ship.id), skinId: String(skin.skinId), name: staticSkin?.name || skin.name || null,
                sourceIdentities: skin.sourceIdentities,
                package: {
                    folder: packageFolder,
                    provenance: skin.resources.filter(resource => resource.role === 'installed-skin').flatMap(resource => resource.provenance),
                    index: { status: packageIndex.status, path: packageIndex.path }, actions: indexActions,
                },
                staticFallback: { status: staticFallback.status, actions: staticFallback.actions },
                classification,
            });
        }
    }
    skins.sort((left, right) => compareText(left.shipId, right.shipId) || compareText(left.skinId, right.skinId));
    const groups = {};
    const counts = { skins: skins.length, packageIndexesValid: 0, packageIndexesMissing: 0, packageIndexesInvalid: 0, indexedActions: 0, indexedActionsVerified: 0, indexedOggMissingOrInvalid: 0, invalidIndexMappings: 0, staticFallbackSkinsVerified: 0, staticFallbackActionsVerified: 0, inheritedFallbackActionsVerified: 0, alr095FallbackRoutesAvailable: 0, alr095FallbackCannotHelpAfterIndexedOggFailure: 0, indexedOggFailuresWithStaticCandidate: 0, indexedOggFailuresUncovered: 0, noConfirmedVoiceSources: 0, unknownVoiceSources: 0 };
    for (const skin of skins) {
        groups[skin.classification] ||= [];
        groups[skin.classification].push({ shipId: skin.shipId, skinId: skin.skinId, name: skin.name });
        if (skin.package.index.status === 'valid') counts.packageIndexesValid++;
        else if (skin.package.index.status === 'missing') counts.packageIndexesMissing++;
        else if (!['no-package'].includes(skin.package.index.status)) counts.packageIndexesInvalid++;
        counts.indexedActions += skin.package.actions.length;
        counts.indexedActionsVerified += skin.package.actions.filter(item => item.status === 'verified').length;
        counts.indexedOggMissingOrInvalid += skin.package.actions.filter(item => /^ogg-/.test(item.status)).length;
        counts.invalidIndexMappings += skin.package.actions.filter(item => item.status === 'invalid-mapping').length;
        const fallbacks = skin.staticFallback.actions.filter(item => item.verified);
        if (fallbacks.length) counts.staticFallbackSkinsVerified++;
        counts.staticFallbackActionsVerified += fallbacks.length;
        counts.inheritedFallbackActionsVerified += fallbacks.filter(item => item.inherited).length;
        counts.alr095FallbackRoutesAvailable += !['valid', 'no-package'].includes(skin.package.index.status) ? fallbacks.length : 0;
        counts.alr095FallbackCannotHelpAfterIndexedOggFailure += skin.package.actions.filter(item => item.alr095FallbackCannotHelp).length;
        counts.indexedOggFailuresWithStaticCandidate += skin.package.actions.filter(item => item.indexedOggFailureHasStaticCandidate).length;
        counts.indexedOggFailuresUncovered += skin.package.actions.filter(item => item.indexedOggFailureUncovered).length;
        if (skin.classification === 'no-confirmed-voice-source') counts.noConfirmedVoiceSources++;
        if (/unverified/.test(skin.classification)) counts.unknownVoiceSources++;
    }
    return { schemaVersion: 1, auditVersion: 1, scope: { skinsAudited: skins.length, catalogSource: 'ShipSkinRepository', filesystemRoot: 'assets/', complete: true, note: 'Complete for known repository Skin identities and present local catalogs. Filesystem checks confirm non-empty file presence only, not codec decode or audible playback.' }, counts, groups, skins };
}

function writeReports(report, root) {
    const reportDirectory = path.join(root, 'reports');
    fs.mkdirSync(reportDirectory, { recursive: true });
    const jsonPath = path.join(reportDirectory, 'voice-routing-audit.json');
    const markdownPath = path.join(reportDirectory, 'voice-routing-audit.md');
    fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    const groupLines = Object.entries(report.groups).sort(([left], [right]) => left.localeCompare(right)).flatMap(([group, entries]) => [
        `## ${group} (${entries.length})`, '',
        ...entries.map(item => `- Ship ${item.shipId} / Skin ${item.skinId}${item.name ? ` — ${item.name}` : ''}`), '',
    ]);
    const detailLines = report.skins.flatMap(skin => [
        `### Ship ${skin.shipId} / Skin ${skin.skinId}${skin.name ? ` — ${skin.name}` : ''}`,
        `Classification: ${skin.classification}. Package index: ${skin.package.index.status}${skin.package.index.path ? ` (${skin.package.index.path})` : ''}. Verified index actions: ${skin.package.actions.filter(item => item.status === 'verified').length}/${skin.package.actions.length}. Verified Static fallback actions: ${skin.staticFallback.actions.filter(item => item.verified).length}.`,
        ...(skin.package.actions.filter(item => item.status !== 'verified').map(item => `- ${item.action}: ${item.status}, cue ${item.cue || 'invalid'}, package path ${item.path || 'none'}, Static fallback ${item.staticFallback?.available ? `verified at ${item.staticFallback.path}` : 'unverified or absent'}.`)),
        ...(skin.package.index.status !== 'valid' ? skin.staticFallback.actions.filter(item => item.verified).map(item => `- Static fallback ${item.action}: ${item.path}, source Skin ${item.sourceSkinId}${item.inherited ? ' (inherited)' : ''}.`) : []),
        '',
    ]);
    const lines = [
        '# Local voice routing audit', '',
        `Skins audited: ${report.counts.skins}. Repository scope: ${report.scope.complete ? 'complete for known identities and present input catalogs' : 'incomplete'}.`,
        'Filesystem presence does not establish successful codec decoding or audible playback.', '', '## Summary', '',
        ...Object.entries(report.counts).map(([name, value]) => `- ${name}: ${value}`), '',
        ...groupLines, '## Per-Skin route details', '', ...detailLines,
    ];
    fs.writeFileSync(markdownPath, `${lines.join('\n')}\n`);
    return { jsonPath, markdownPath };
}

function main() {
    const root = path.resolve(__dirname, '..');
    const { adaptStaticSkinCatalog, adaptDockCatalog, adaptSpineCatalog, createShipSkinRepository } = require('../dist/domain/index.js');
    const staticCatalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/static-skin-catalog.json'), 'utf8'));
    const dockCatalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/dock-catalog.json'), 'utf8'));
    const spinePath = path.join(root, 'assets/spine-catalog.json');
    const spineCatalog = fs.existsSync(spinePath) ? JSON.parse(fs.readFileSync(spinePath, 'utf8')) : { models: [] };
    const repository = createShipSkinRepository({
        staticShips: adaptStaticSkinCatalog(staticCatalog),
        dockSkins: adaptDockCatalog(dockCatalog),
        spineMappings: adaptSpineCatalog(spineCatalog),
    });
    const report = auditVoiceRouting(repository, staticCatalog, dockCatalog, root);
    const outputs = writeReports(report, root);
    console.log(JSON.stringify({ json: path.relative(root, outputs.jsonPath), markdown: path.relative(root, outputs.markdownPath), counts: report.counts }, null, 2));
}

if (require.main === module) main();
module.exports = { auditVoiceRouting, inspectFile, inspectVoiceIndex, staticVoiceRoutes, writeReports };
