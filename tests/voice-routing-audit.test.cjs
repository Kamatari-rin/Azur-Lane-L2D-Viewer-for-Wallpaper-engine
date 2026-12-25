const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { adaptStaticSkinCatalog, createShipSkinRepository } = require('../dist/domain/index.js');
const { auditVoiceRouting, writeReports } = require('../tools/voice-routing-audit.cjs');

function fixture(root) {
    const staticCatalog = { ships: [{ shipId: 'ship', skins: [
        { skinId: 'base', isDefault: true, voices: [{ key: 'shared', cue: 'base_shared', audioPath: 'assets/static/base_shared.ogg', available: true }] },
        { skinId: 'skin', sourceSkinIds: ['base', 'spine-source'], voices: [{ key: 'detail', own: true, cue: 'skin_detail', audioPath: 'assets/static/skin_detail.ogg', available: true }] },
        { skinId: 'missing-audio', voices: [{ key: 'detail', cue: 'lost', audioPath: 'assets/static/lost.ogg', available: true }] },
        { skinId: 'indexed-failure-with-fallback', voices: [{ key: 'detail', cue: 'detail_ok', audioPath: 'assets/static/detail_ok.ogg', available: true }] },
    ] }, { shipId: 'empty-ship', skins: [{ skinId: 'no-voice', voices: [] }] },
        { shipId: 'unknown-ship', skins: [{ skinId: 'unknown-voice', voices: [{ key: 'detail', cue: 'unknown', audioPath: 'assets/static/no-confirmation.ogg' }] }] },
        { shipId: 'flag-ship', skins: [{ skinId: 'flag-skin', voices: [{ key: 'detail', cue: 'flagged', audioPath: 'assets/static/flagged.ogg', available: false }] }] }] };
    const dockCatalog = [
        { shipId: 'ship', skinId: 'skin', folder: 'valid-index', displayName: 'Valid index' },
        { shipId: 'ship', skinId: 'missing-audio', folder: 'missing-ogg', displayName: 'Missing OGG' },
        { shipId: 'ship', skinId: 'indexed-failure-with-fallback', folder: 'missing-ogg', displayName: 'Missing OGG with fallback' },
        { shipId: 'empty-ship', skinId: 'no-voice', folder: 'malformed-index', displayName: 'Malformed index' },
    ];
    const files = {
        'assets/static/base_shared.ogg': 'voice',
        'assets/static/skin_detail.ogg': 'voice',
        'assets/static/detail_ok.ogg': 'voice',
        'assets/static/flagged.ogg': 'voice',
        'assets/valid-index/voice-index.json': JSON.stringify({ detail: 'detail' }),
        'assets/valid-index/sounds/detail.ogg': 'voice',
        'assets/missing-ogg/voice-index.json': JSON.stringify({ detail: 'lost' }),
        'assets/malformed-index/voice-index.json': '{ invalid',
    };
    for (const [relative, data] of Object.entries(files)) {
        const full = path.join(root, relative);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, data);
    }
    return { staticCatalog, dockCatalog, repository: createShipSkinRepository({ staticShips: adaptStaticSkinCatalog(staticCatalog) }) };
}

test('voice route audit distinguishes verified, missing-index fallback, broken indexed OGG, invalid index and no voice', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alr096-'));
    try {
        const input = fixture(root);
        const report = auditVoiceRouting(input.repository, input.staticCatalog, input.dockCatalog, root);
        const skin = id => report.skins.find(item => item.skinId === id);
        assert.equal(skin('skin').package.actions[0].status, 'verified');
        assert.ok(skin('base').staticFallback.actions.some(item => item.action === 'shared' && item.filePresent && item.runtimeEligible && !item.inherited));
        assert.ok(skin('skin').sourceIdentities.some(item => item.skinId === 'spine-source'));
        assert.equal(skin('missing-audio').package.actions[0].status, 'ogg-missing');
        assert.equal(skin('missing-audio').package.actions[0].alr095FallbackCannotHelp, true);
        assert.equal(skin('missing-audio').package.actions[0].indexedOggFailureHasStaticCandidate, false);
        assert.equal(skin('missing-audio').staticFallback.actions[0].filePresent, false);
        assert.equal(skin('indexed-failure-with-fallback').package.actions[0].alr095FallbackCannotHelp, true);
        assert.equal(skin('indexed-failure-with-fallback').package.actions[0].indexedOggFailureHasStaticCandidate, true);
        assert.equal(report.skins.find(item => item.shipId === 'unknown-ship').classification, 'voice-source-unverified-no-package');
        assert.equal(skin('no-voice').package.index.status, 'invalid-json');
        const flagSkin = report.skins.find(item => item.shipId === 'flag-ship');
        assert.equal(flagSkin.staticFallback.actions[0].filePresent, true);
        assert.equal(flagSkin.staticFallback.actions[0].availableDeclared, 'unavailable');
        assert.equal(flagSkin.staticFallback.actions[0].runtimeEligible, false);
        assert.equal(flagSkin.classification, 'static-file-present-catalog-unavailable');
        assert.ok(report.remediationManifest.some(item => item.shipId === 'flag-ship' && item.reason === 'local-audio-file-present-but-catalog-does-not-mark-it-available'));
        assert.ok(report.counts.noConfirmedVoiceSources >= 1);
        assert.ok(report.counts.unknownVoiceSources >= 1);
        assert.deepEqual(report, auditVoiceRouting(input.repository, input.staticCatalog, input.dockCatalog, root));
        const firstOutput = writeReports(report, root);
        const firstJson = fs.readFileSync(firstOutput.jsonPath, 'utf8');
        const firstMarkdown = fs.readFileSync(firstOutput.markdownPath, 'utf8');
        writeReports(report, root);
        assert.equal(fs.readFileSync(firstOutput.jsonPath, 'utf8'), firstJson);
        assert.equal(fs.readFileSync(firstOutput.markdownPath, 'utf8'), firstMarkdown);

        fs.rmSync(path.join(root, 'assets/valid-index/voice-index.json'));
        const noIndexReport = auditVoiceRouting(input.repository, input.staticCatalog, input.dockCatalog, root);
        const missingIndexSkin = noIndexReport.skins.find(item => item.skinId === 'skin');
        assert.equal(missingIndexSkin.package.index.status, 'missing');
        assert.ok(missingIndexSkin.staticFallback.actions.some(item => item.action === 'detail' && item.runtimeEligible && !item.inherited));
        assert.ok(missingIndexSkin.staticFallback.actions.some(item => item.action === 'shared' && item.runtimeEligible && item.inherited));

    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('unsafe package folders are rejected before read and shared folders are counted physically once', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alr097-folder-'));
    try {
        const input = fixture(root);
        const shared = JSON.parse(JSON.stringify(input.dockCatalog));
        shared[1].folder = '../outside';
        shared[2].folder = 'valid-index';
        shared[1].folder = 'C:\\outside';
        const report = auditVoiceRouting(input.repository, input.staticCatalog, shared, root);
        const unsafe = report.skins.find(item => item.skinId === 'missing-audio');
        assert.equal(unsafe.package.index.status, 'unsafe-folder');
        assert.equal(unsafe.package.index.path, null);
        assert.equal(report.counts.perSkinUnsafePackageFolders, 1);
        assert.equal(report.counts.physicalPackageFolders, 3);
        assert.equal(report.counts.physicalPackageIndexesValid, 1);
        assert.ok(report.counts.perSkinPackageIndexesValid > report.counts.physicalPackageIndexesValid);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
