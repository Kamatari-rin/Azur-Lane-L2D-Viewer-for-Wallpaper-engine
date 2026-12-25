const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { adaptStaticSkinCatalog, createShipSkinRepository, auditSkinResources, RESOURCE_POLICY_VERSION, RESOURCE_REQUIREMENTS } = require('../dist/domain/index.js');

function repository() {
    return createShipSkinRepository({ staticShips: adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [
        { skinId: '10', dockPortraitPath: 'assets/skins/base/icon.png', dockPortraitAvailable: true, imagePath: 'assets/static-skins/images/base.png', imageAvailable: true, voices: [{ key: 'main', audioPath: 'assets/static-skins/audio/base/main.ogg', available: true }] },
        { skinId: '11', sourceSkinIds: ['10'], dockPortraitPath: 'assets/skins/alt/icon.png', dockPortraitAvailable: true, imagePath: 'assets/static-skins/images/alt.png', imageAvailable: true },
        { skinId: '12', dockPortraitAvailable: false, imageAvailable: false, animationPrefab: 'optional-live2d' },
    ] }] }) });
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
