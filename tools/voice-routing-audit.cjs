const fs = require('node:fs');
const path = require('node:path');

function compareText(left, right) {
    return left < right ? -1 : left > right ? 1 : 0;
}

function safeRelativePath(value) {
    return typeof value === 'string' && value.startsWith('assets/') && !value.split('/').includes('..') && !path.isAbsolute(value);
}

function safePackageFolder(folder) {
    return typeof folder === 'string' && /^[a-z0-9_-]+$/i.test(folder);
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
    if (!staticShip || !skin) return { status: 'unknown', actions: [], sourceProvenance: [], reason: 'static-catalog-skin-unavailable' };
    const base = staticShip.skins.find(item => item.isDefault === true);
    const baseByKey = new Map((base?.voices || []).map(voice => [voice.key, { ...voice, sourceSkinId: String(base.skinId), inherited: false }]));
    const effective = new Map(baseByKey);
    if (base && skin !== base) {
        for (const [key, voice] of baseByKey) effective.set(key, { ...voice, inherited: true });
    }
    for (const voice of skin.voices || []) {
        const baseVoice = baseByKey.get(voice.key);
        const isSpecific = skin !== base && (voice.own === true || (voice.own !== false && baseVoice?.cue && voice.cue && voice.cue !== baseVoice.cue));
        effective.set(voice.key, { ...voice, sourceSkinId: isSpecific || !baseVoice ? String(skin.skinId) : String(base.skinId), inherited: Boolean(baseVoice && skin !== base && !isSpecific) });
    }
    const actions = Array.from(effective.entries()).sort(([left], [right]) => compareText(left, right)).map(([action, voice]) => {
        const file = typeof voice.audioPath === 'string' ? inspectFile(assetsRoot, voice.audioPath) : { status: 'no-path' };
        const filePresent = file.status === 'present';
        const runtimeEligible = voice.available === true && filePresent;
        const declaration = voice.available === true ? 'available' : voice.available === false ? 'unavailable' : 'unknown';
        return {
            action,
            cue: voice.cue || null,
            sourceSkinId: voice.sourceSkinId,
            inherited: voice.inherited,
            availableDeclared: declaration,
            path: voice.audioPath || null,
            fileStatus: file.status,
            filePresent,
            runtimeEligible,
        };
    });
    const sourceSkinIds = Array.from(new Set(actions.map(item => item.sourceSkinId))).sort();
    const sourceProvenance = sourceSkinIds.map(sourceSkinId => {
        const sourceSkin = repository.getSkin({ shipId: String(staticShip.shipId), skinId: sourceSkinId });
        const provenance = sourceSkin?.resources.filter(resource => resource.role === 'voice-line').flatMap(resource => resource.provenance) || [];
        const unique = new Map(provenance.map(item => [JSON.stringify(item), item]));
        return { sourceSkinId, provenance: Array.from(unique.values()) };
    });
    const status = actions.some(item => item.runtimeEligible) ? 'runtime-eligible' : actions.some(item => item.filePresent)
        ? 'file-present-not-runtime-eligible' : actions.length ? 'unverified' : 'no-voice-data';
    return { status, sourceProvenance, actions };
}

function inspectVoiceIndex(root, folder) {
    if (!folder) return { status: 'no-package', path: null, actions: [] };
    if (/^spine-painting\/[a-z0-9_-]+$/i.test(folder)) {
        return { status: 'not-applicable-spine-package', path: null, actions: [], reason: 'SpinePainting package has no Cubism voice-index route' };
    }
    if (!safePackageFolder(folder)) return { status: 'unsafe-folder', path: null, actions: [], reason: 'folder-must-be-one-safe-directory-name' };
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
    const packageIndexCache = new Map();
    for (const ship of repository.ships) {
        for (const skin of ship.skins) {
            const key = `${ship.id}\u0000${skin.skinId}`;
            const staticShip = staticByShip.get(String(ship.id));
            const staticSkin = staticShip?.skins.find(row => String(row.skinId) === String(skin.skinId));
            const dock = dockByKey.get(key);
            const packageFolder = dock?.folder || null;
            if (packageFolder && !packageIndexCache.has(packageFolder)) packageIndexCache.set(packageFolder, inspectVoiceIndex(assetsRoot, packageFolder));
            const packageIndex = packageFolder ? packageIndexCache.get(packageFolder) : inspectVoiceIndex(assetsRoot, null);
            const staticFallback = staticVoiceRoutes(repository, staticShip, staticSkin, skin, assetsRoot);
            const staticByAction = new Map(staticFallback.actions.map(item => [item.action, item]));
            const indexActions = packageIndex.actions.map(item => {
                const fallback = staticByAction.get(item.action);
                const fallbackVerified = Boolean(fallback?.runtimeEligible);
                const missingMapping = item.status === 'invalid-mapping';
                const missingIndexedAudio = /^ogg-/.test(item.status);
                return {
                    ...item,
                    staticFallback: fallback ? { available: fallback.runtimeEligible, filePresent: fallback.filePresent, availableDeclared: fallback.availableDeclared, path: fallback.path, sourceSkinId: fallback.sourceSkinId, inherited: fallback.inherited, fileStatus: fallback.fileStatus } : null,
                    alr095FallbackHelps: missingMapping && fallbackVerified,
                    alr095FallbackCannotHelp: missingIndexedAudio,
                    indexedOggFailureHasStaticCandidate: missingIndexedAudio && fallbackVerified,
                    indexedOggFailureUncovered: missingIndexedAudio && !fallbackVerified,
                };
            });
            const verifiedIndexCount = indexActions.filter(item => item.status === 'verified').length;
            const brokenIndexActions = indexActions.filter(item => item.status !== 'verified');
            const fallbackFileCount = staticFallback.actions.filter(item => item.filePresent).length;
            const fallbackEligibleCount = staticFallback.actions.filter(item => item.runtimeEligible).length;
            const inheritedFallbackCount = staticFallback.actions.filter(item => item.runtimeEligible && item.inherited).length;
            let classification;
            if (packageIndex.status === 'valid' && brokenIndexActions.length) classification = fallbackEligibleCount ? 'index-route-failures-fallback-available' : 'index-route-failures-uncovered';
            else if (packageIndex.status === 'valid' && verifiedIndexCount) classification = 'package-index-verified';
            else if (fallbackEligibleCount) classification = inheritedFallbackCount ? 'static-fallback-inherited-verified' : 'static-fallback-verified';
            else if (fallbackFileCount) classification = staticFallback.actions.some(item => item.availableDeclared === 'unknown')
                ? 'static-file-present-catalog-unknown' : 'static-file-present-catalog-unavailable';
            else if (staticFallback.status === 'no-voice-data') classification = 'no-confirmed-voice-source';
            else if (packageIndex.status === 'not-applicable-spine-package') classification = 'spine-package-no-cubism-index-static-unverified';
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
                staticFallback: { status: staticFallback.status, sourceProvenance: staticFallback.sourceProvenance, actions: staticFallback.actions },
                classification,
            });
        }
    }
    skins.sort((left, right) => compareText(left.shipId, right.shipId) || compareText(left.skinId, right.skinId));
    const groups = {};
    const packageFolderNames = new Set((dockCatalog || []).map(row => row.folder).filter(folder => typeof folder === 'string' && folder));
    const counts = {
        skins: skins.length,
        physicalPackageFolders: packageFolderNames.size,
        physicalPackageIndexesValid: 0,
        physicalPackageIndexesMissing: 0,
        physicalPackageIndexesInvalid: 0,
        physicalPackageIndexesNotApplicable: 0,
        perSkinPackageIndexesValid: 0,
        perSkinPackageIndexesMissing: 0,
        perSkinPackageIndexesInvalid: 0,
        perSkinPackageIndexesNotApplicable: 0,
        perSkinNoPackageFolder: 0,
        perSkinUnsafePackageFolders: 0,
        indexedActions: 0,
        indexedActionsVerified: 0,
        indexedOggMissingOrInvalid: 0,
        invalidIndexMappings: 0,
        staticFallbackSkinsWithFiles: 0,
        staticFallbackSkinsRuntimeEligible: 0,
        staticFallbackFilesPresent: 0,
        staticFallbackRoutesRuntimeEligible: 0,
        staticFallbackFilesWithUnknownDeclaration: 0,
        staticFallbackFilesDeclaredUnavailable: 0,
        inheritedFallbackRoutesRuntimeEligible: 0,
        alr095FallbackRoutesAvailable: 0,
        alr095FallbackCannotHelpAfterIndexedOggFailure: 0,
        indexedOggFailuresWithStaticCandidate: 0,
        indexedOggFailuresUncovered: 0,
        noConfirmedVoiceSources: 0,
        unknownVoiceSources: 0,
        skinsWithoutVerifiedVoiceRoute: 0,
    };
    const physicalStatuses = new Map(Array.from(packageFolderNames, folder => [folder, inspectVoiceIndex(assetsRoot, folder).status]));
    for (const status of physicalStatuses.values()) {
        if (status === 'valid') counts.physicalPackageIndexesValid++;
        else if (status === 'missing') counts.physicalPackageIndexesMissing++;
        else if (status === 'not-applicable-spine-package') counts.physicalPackageIndexesNotApplicable++;
        else counts.physicalPackageIndexesInvalid++;
    }
    for (const skin of skins) {
        groups[skin.classification] ||= [];
        groups[skin.classification].push({ shipId: skin.shipId, skinId: skin.skinId, name: skin.name });
        if (skin.package.index.status === 'valid') counts.perSkinPackageIndexesValid++;
        else if (skin.package.index.status === 'missing') counts.perSkinPackageIndexesMissing++;
        else if (skin.package.index.status === 'not-applicable-spine-package') counts.perSkinPackageIndexesNotApplicable++;
        else if (skin.package.index.status === 'no-package') counts.perSkinNoPackageFolder++;
        else if (skin.package.index.status !== 'no-package') counts.perSkinPackageIndexesInvalid++;
        if (skin.package.index.status === 'unsafe-folder') counts.perSkinUnsafePackageFolders++;
        counts.indexedActions += skin.package.actions.length;
        counts.indexedActionsVerified += skin.package.actions.filter(item => item.status === 'verified').length;
        counts.indexedOggMissingOrInvalid += skin.package.actions.filter(item => /^ogg-/.test(item.status)).length;
        counts.invalidIndexMappings += skin.package.actions.filter(item => item.status === 'invalid-mapping').length;
        const fallbackFiles = skin.staticFallback.actions.filter(item => item.filePresent);
        const fallbackRoutes = skin.staticFallback.actions.filter(item => item.runtimeEligible);
        if (fallbackFiles.length) counts.staticFallbackSkinsWithFiles++;
        if (fallbackRoutes.length) counts.staticFallbackSkinsRuntimeEligible++;
        counts.staticFallbackFilesPresent += fallbackFiles.length;
        counts.staticFallbackRoutesRuntimeEligible += fallbackRoutes.length;
        counts.staticFallbackFilesWithUnknownDeclaration += fallbackFiles.filter(item => item.availableDeclared === 'unknown').length;
        counts.staticFallbackFilesDeclaredUnavailable += fallbackFiles.filter(item => item.availableDeclared === 'unavailable').length;
        counts.inheritedFallbackRoutesRuntimeEligible += fallbackRoutes.filter(item => item.inherited).length;
        counts.alr095FallbackRoutesAvailable += !['valid', 'no-package'].includes(skin.package.index.status) ? fallbackRoutes.length : 0;
        counts.alr095FallbackCannotHelpAfterIndexedOggFailure += skin.package.actions.filter(item => item.alr095FallbackCannotHelp).length;
        counts.indexedOggFailuresWithStaticCandidate += skin.package.actions.filter(item => item.indexedOggFailureHasStaticCandidate).length;
        counts.indexedOggFailuresUncovered += skin.package.actions.filter(item => item.indexedOggFailureUncovered).length;
        if (skin.classification === 'no-confirmed-voice-source') counts.noConfirmedVoiceSources++;
        if (/unverified/.test(skin.classification)) counts.unknownVoiceSources++;
        if (skin.classification === 'no-confirmed-voice-source' || /unverified/.test(skin.classification)) counts.skinsWithoutVerifiedVoiceRoute++;
    }
    const remediationManifest = skins.filter(skin => {
        const hasDeclarationMismatch = skin.staticFallback.actions.some(item => item.filePresent && item.availableDeclared !== 'available');
        return hasDeclarationMismatch || !['package-index-verified', 'static-fallback-verified', 'static-fallback-inherited-verified'].includes(skin.classification);
    }).map(skin => {
        const staticActions = skin.staticFallback.actions;
        const presentFiles = staticActions.filter(item => item.filePresent);
        const missingCandidates = staticActions.filter(item => item.path && !item.filePresent).map(item => ({ action: item.action, path: item.path, fileStatus: item.fileStatus }));
        let reason;
        let likelyRemedy;
        let confidence;
        if (presentFiles.length && presentFiles.every(item => item.availableDeclared !== 'available')) {
            reason = 'local-audio-file-present-but-catalog-does-not-mark-it-available';
            likelyRemedy = 'verify source metadata and correct the local catalog availability field';
            confidence = 'high';
        } else if (staticActions.length && missingCandidates.length) {
            reason = 'static-cue-metadata-exists-but-referenced-local-audio-is-missing';
            likelyRemedy = 'check exact JP cue/bank in already-installed game data; recover only after a verified match';
            confidence = 'high';
        } else if (staticActions.length === 0) {
            reason = 'static-voice-records-absent-and-no-verified-package-index-audio';
            likelyRemedy = 'inspect available JP voice metadata and installed game manifest for this exact Skin';
            confidence = 'medium';
        } else {
            reason = 'voice-source-metadata-or-local-file-cannot-be-confirmed';
            likelyRemedy = 'inspect exact source mapping and local game manifest before changing catalog';
            confidence = 'low';
        }
        return {
            shipId: skin.shipId,
            skinId: skin.skinId,
            classification: skin.classification,
            reason,
            evidence: {
                packageFolder: skin.package.folder,
                packageIndexStatus: skin.package.index.status,
                packageIndexPath: skin.package.index.path,
                sourceIdentities: skin.sourceIdentities,
                staticActionCount: staticActions.length,
                staticAudioFilesPresent: presentFiles.length,
                staticRoutesRuntimeEligible: staticActions.filter(item => item.runtimeEligible).length,
                missingStaticCandidates: missingCandidates,
                localFilesPresentButDeclarationMismatch: presentFiles.filter(item => item.availableDeclared !== 'available').map(item => ({ action: item.action, path: item.path, availableDeclared: item.availableDeclared })),
            },
            candidateLocalPaths: Array.from(new Set([...staticActions.filter(item => item.filePresent).map(item => item.path), ...missingCandidates.map(item => item.path)].filter(Boolean))).sort(compareText),
            likelyRemedy,
            confidence,
        };
    });
    return {
        schemaVersion: 1,
        auditVersion: 2,
        scope: { skinsAudited: skins.length, catalogSource: 'ShipSkinRepository', filesystemRoot: 'assets/', complete: true, note: 'Complete for known repository Skin identities and present local catalogs. Filesystem presence is independent of catalog availability declaration and does not prove codec decode or audible playback.' },
        counts,
        groups,
        remediationManifest,
        skins,
    };
}

function writeReports(report, root) {
    const reportDirectory = path.join(root, 'reports');
    fs.mkdirSync(reportDirectory, { recursive: true });
    const jsonPath = path.join(reportDirectory, 'voice-routing-audit.json');
    const markdownPath = path.join(reportDirectory, 'voice-routing-audit.md');
    fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    const groupLines = Object.entries(report.groups).sort(([left], [right]) => compareText(left, right)).flatMap(([group, entries]) => [
        `## ${group} (${entries.length})`, '',
        ...entries.map(item => `- Ship ${item.shipId} / Skin ${item.skinId}${item.name ? ` — ${item.name}` : ''}`), '',
    ]);
    const detailLines = report.skins.flatMap(skin => [
        `### Ship ${skin.shipId} / Skin ${skin.skinId}${skin.name ? ` — ${skin.name}` : ''}`,
        `Classification: ${skin.classification}. Package index: ${skin.package.index.status}${skin.package.index.path ? ` (${skin.package.index.path})` : ''}. Indexed OGG files present: ${skin.package.actions.filter(item => item.status === 'verified').length}/${skin.package.actions.length}. Static fallback files present: ${skin.staticFallback.actions.filter(item => item.filePresent).length}. Runtime-eligible Static routes: ${skin.staticFallback.actions.filter(item => item.runtimeEligible).length}.`,
        ...(skin.package.actions.filter(item => item.status !== 'verified').map(item => `- ${item.action}: ${item.status}, cue ${item.cue || 'invalid'}, package path ${item.path || 'none'}, Static fallback ${item.staticFallback?.available ? `verified at ${item.staticFallback.path}` : 'unverified or absent'}.`)),
        ...(skin.package.index.status !== 'valid' ? skin.staticFallback.actions.filter(item => item.runtimeEligible).map(item => `- Static fallback ${item.action}: ${item.path}, source Skin ${item.sourceSkinId}${item.inherited ? ' (inherited)' : ''}.`) : []),
        '',
    ]);
    const lines = [
        '# Local voice routing audit', '',
        `Skins audited: ${report.counts.skins}. Repository scope: ${report.scope.complete ? 'complete for known identities and present input catalogs' : 'incomplete'}.`,
        'Filesystem presence does not establish successful codec decoding or audible playback.', '', '## Summary', '',
        ...Object.entries(report.counts).map(([name, value]) => `- ${name}: ${value}`), '',
        ...groupLines, '## Per-Skin route details', '', ...detailLines,
        '## Remediation manifest', '',
        ...report.remediationManifest.flatMap(item => [
            `### Ship ${item.shipId} / Skin ${item.skinId} — ${item.reason}`,
            `Confidence ${item.confidence}. ${item.likelyRemedy}.`,
            ...(item.candidateLocalPaths.map(candidate => `- Local candidate: ${candidate}`)),
            '',
        ]),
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
