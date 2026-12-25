const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { adaptStaticSkinCatalog, createShipSkinRepository, auditSkinResources, RESOURCE_POLICY_VERSION, RESOURCE_REQUIREMENTS } = require('../dist/domain/index.js');

function repository() {
    return createShipSkinRepository({ staticShips: adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [
        { skinId: '10', dockPortraitPath: 'assets/skins/base/icon.png', dockPortraitAvailable: true, imagePath: 'assets/static-skins/images/base.png', imageAvailable: true, voices: [{ key: 'main', audioPath: 'assets/static-skins/audio/base/main.ogg', available: true }] },
        { skinId: '11', sourceSkinIds: ['10'], dockPortraitPath: 'assets/skins/alt/icon.png', dockPortraitAvailable: true, imagePath: 'assets/static-skins/images/alt.png', imageAvailable: true },
        { skinId: '12', dockPortraitAvailable: false, imageAvailable: false, animationPrefab: 'optional-live2d' },
    ] }] }) });
}

function repositoryWithCandidates() {
    const base = repository().getSkin({ shipId: '1', skinId: '10' });
    const resources = [
        { type: 'image', role: 'dock-portrait', availability: 'available', location: 'assets/skins/base/missing.png', capabilities: [], sourceIds: {}, provenance: [] },
        { type: 'image', role: 'dock-portrait', availability: 'unknown', location: 'assets/skins/base/portrait.png', capabilities: [], sourceIds: {}, provenance: [] },
        { type: 'image', role: 'painting', availability: 'available', location: 'assets/static-skins/images/missing.png', capabilities: [], sourceIds: {}, provenance: [] },
        { type: 'image', role: 'painting', availability: 'partial', location: 'assets/static-skins/images/painting.png', capabilities: [], sourceIds: {}, provenance: [] },
        { type: 'audio', role: 'voice-line', availability: 'available', locale: 'ja-JP', location: 'assets/static-skins/audio/missing.ogg', capabilities: [], sourceIds: { voiceKey: 'first' }, provenance: [] },
        { type: 'audio', role: 'voice-line', availability: 'unknown', locale: 'ja-JP', location: 'assets/static-skins/audio/voice.ogg', capabilities: [], sourceIds: { voiceKey: 'second' }, provenance: [] },
    ];
    const skin = { ...base, resources, sourceIdentities: base.sourceIdentities };
    return createShipSkinRepository({ staticShips: [{ id: '1', skins: [skin], provenance: [] }] });
}

test('resource audit verifies files per Skin, carries source identity and keeps expressions optional in policy v1', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'alr094-'));
    try {
        for (const file of ['assets/skins/base/icon.png', 'assets/static-skins/images/base.png', 'assets/static-skins/audio/base/main.ogg', 'assets/skins/alt/icon.png', 'assets/static-skins/images/alt.png']) {
            const full = path.join(root, file);
            mkdirSync(path.dirname(full), { recursive: true });
            writeFileSync(full, 'fixture');
        }
        const result = auditSkinResources(repository(), relative => {
            const file = path.join(root, relative);
            try { return require('node:fs').statSync(file).isFile() ? 'present' : 'invalid'; }
            catch { return 'missing'; }
        }, value => /^assets\//.test(value));
        assert.equal(result.skinsAudited, 3);
        assert.ok(result.issues.some(item => item.shipId === '1' && item.skinId === '12' && item.resourceType === 'dock-portrait' && item.status === 'unavailable'));
        assert.ok(result.issues.some(item => item.skinId === '12' && item.resourceType === 'jp-voice' && item.status === 'unknown'));
        assert.equal(result.issues.some(item => item.skinId === '11' && item.resourceType === 'jp-voice'), false, 'base voice is inherited through sourceSkinIds');
        assert.equal(RESOURCE_POLICY_VERSION, 1);
        assert.equal(RESOURCE_REQUIREMENTS.expressions, 'optional');
        assert.equal(result.issues.some(item => item.resourceType === 'expressions'), false);
        assert.ok(repository().getSkin({ shipId: '1', skinId: '11' }).sourceIdentities.some(item => item.skinId === '10'));
        assert.deepEqual(result, auditSkinResources(repository(), relative => {
            const file = path.join(root, relative);
            try { return require('node:fs').statSync(file).isFile() ? 'present' : 'invalid'; }
            catch { return 'missing'; }
        }, value => /^assets\//.test(value)));
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('audit accepts any verified portrait, painting or effective voice candidate and verifies paths despite catalog availability', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'alr094-variants-'));
    try {
        for (const file of ['assets/skins/base/portrait.png', 'assets/static-skins/images/painting.png', 'assets/static-skins/audio/voice.ogg']) {
            const full = path.join(root, file);
            mkdirSync(path.dirname(full), { recursive: true });
            writeFileSync(full, 'fixture');
        }
        const checks = [];
        const result = auditSkinResources(repositoryWithCandidates(), (relative, resourceType) => {
            checks.push([relative, resourceType]);
            const full = path.join(root, relative);
            try { return require('node:fs').statSync(full).isFile() ? 'present' : 'invalid'; }
            catch { return 'missing'; }
        }, value => /^assets\//.test(value));
        assert.equal(result.issues.length, 0);
        assert.ok(checks.some(([file]) => file.endsWith('/portrait.png')));
        assert.ok(checks.some(([file]) => file.endsWith('/painting.png')));
        assert.ok(checks.some(([file]) => file.endsWith('/voice.ogg')));
        assert.ok(checks.some(([file]) => file.endsWith('/missing.png')));
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('audit distinguishes no mapping, unverified path, explicit unavailable mapping and missing local file', () => {
    const base = repository().getSkin({ shipId: '1', skinId: '10' });
    const skin = { ...base, resources: [
        { type: 'image', role: 'dock-portrait', availability: 'missing', capabilities: [], sourceIds: {}, provenance: [] },
        { type: 'image', role: 'painting', availability: 'unknown', location: 'assets/static-skins/images/not-here.png', capabilities: [], sourceIds: {}, provenance: [] },
        { type: 'audio', role: 'voice-line', availability: 'missing', locale: 'ja-JP', capabilities: [], sourceIds: {}, provenance: [] },
    ] };
    const result = auditSkinResources(createShipSkinRepository({ staticShips: [{ id: '1', skins: [skin], provenance: [] }] }), () => 'missing', value => value.startsWith('assets/'));
    assert.equal(result.issues.find(item => item.resourceType === 'dock-portrait').status, 'unavailable');
    assert.equal(result.issues.find(item => item.resourceType === 'static-painting').status, 'missing');
    assert.equal(result.issues.find(item => item.resourceType === 'jp-voice').status, 'unavailable');
    const noMapping = { ...base, resources: [] };
    const noMappingResult = auditSkinResources(createShipSkinRepository({ staticShips: [{ id: '1', skins: [noMapping], provenance: [] }] }), () => 'unknown', () => true);
    assert.equal(noMappingResult.issues.find(item => item.resourceType === 'dock-portrait').status, 'missing');
    assert.equal(noMappingResult.issues.find(item => item.resourceType === 'jp-voice').status, 'unknown');
});

test('local report separates catalog-file presence from required-resource verification coverage', () => {
    const run = spawnSync(process.execPath, ['tools/audit-resource-catalogs.cjs'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr || run.stdout);
    const report = JSON.parse(require('node:fs').readFileSync(path.join(__dirname, '../reports/resource-audit.json'), 'utf8'));
    assert.equal(report.scope.expectedCatalogFiles, 3);
    assert.equal(report.scope.catalogFilesPresent + report.scope.missingCatalogs.length, 3);
    assert.equal(report.scope.catalogFilesComplete, report.scope.missingCatalogs.length === 0);
    assert.equal(report.scope.requiredResourceVerificationComplete,
        report.scope.catalogFilesComplete && report.scope.unknownRequiredResourceFindings === 0);
    assert.equal(report.scope.skinsAudited, report.coverage.skinsAudited);
});
