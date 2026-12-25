const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const {
    CatalogValidationError,
    adaptDockCatalog,
    adaptSpineCatalog,
    adaptStaticSkinCatalog,
    skinRefKey,
} = require('../dist/domain/index.js');

test('skin identity includes both shipId and skinId', () => {
    const ships = adaptStaticSkinCatalog({ ships: [
        { shipId: 'ship-a', skins: [{ skinId: 'shared', name: 'A' }] },
        { shipId: 'ship-b', skins: [{ skinId: 'shared', name: 'B' }] },
    ] });
    assert.equal(ships.length, 2);
    assert.notEqual(skinRefKey(ships[0].skins[0]), skinRefKey(ships[1].skins[0]));
});

test('missing and partial resources remain distinct and adapted records are immutable', () => {
    const ships = adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [{
        skinId: '10', painting: 'paint_10', animationPrefab: 'model_10', kind: 'live2d', imageAvailable: false,
        dockPortraitPath: 'assets/icons/paint_10.png', dockPortraitAvailable: true,
        voices: [
            { key: 'touch', cue: 'touch_1', available: false },
            { key: 'login', available: true },
        ],
    }] }] });
    const resources = ships[0].skins[0].resources;
    assert.deepEqual(resources.map(resource => [resource.role, resource.availability]), [
        ['painting', 'missing'], ['model', 'unknown'], ['dock-portrait', 'available'], ['voice-line', 'missing'], ['voice-line', 'partial'],
    ]);
    assert.equal(resources[0].sourceIds.painting, 'paint_10');
    assert.equal(resources[1].sourceIds.animationPrefab, 'model_10');
    assert.equal(resources[3].sourceIds.cue, 'touch_1');
    assert.equal(Object.isFrozen(ships), true);
    assert.equal(Object.isFrozen(ships[0].skins[0].resources), true);
    assert.equal(Reflect.set(resources[0].sourceIds, 'painting', 'changed'), false);
    assert.equal(resources[0].sourceIds.painting, 'paint_10');
});

test('source skin identities can retain multiple IDs for a presentation mapping', () => {
    const ships = adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [{
        skinId: '10', sourceSkinIds: ['10', '11'],
    }] }] });
    const skin = ships[0].skins[0];
    assert.deepEqual(skin.sourceIdentities.map(item => item.skinId), ['10', '11']);
    assert.deepEqual(skin.sourceIdentities.map(item => item.shipId), ['1', '1']);
});

test('shared Spine prefab maps multiple JP skin identities independently', () => {
    const mappings = adaptSpineCatalog({ models: [{ prefab: 'shared_prefab', folder: 'spine/shared_prefab', layers: [
        { skeleton: 'shared.skel.bytes', atlases: ['shared.atlas'] },
    ], jpSkins: [
        { shipId: '1', skinId: '10', prefab: 'shared_prefab', painting: 'paint_a' },
        { shipId: '1', skinId: '11', prefab: 'shared_prefab', painting: 'paint_b' },
    ] }] });
    assert.deepEqual(mappings.map(item => [item.shipId, item.skinId, item.prefab]), [
        ['1', '10', 'shared_prefab'], ['1', '11', 'shared_prefab'],
    ]);
    assert.deepEqual(mappings.map(item => item.resources[0].sourceIds.painting), ['paint_a', 'paint_b']);
});

test('malformed catalog shapes and identity rows fail with path diagnostics', () => {
    assert.throws(() => adaptStaticSkinCatalog({ ships: [{ shipId: 1, skins: [] }] }), error => {
        assert.ok(error instanceof CatalogValidationError);
        assert.match(error.message, /ships\[0\]\.shipId/);
        return true;
    });
    assert.throws(() => adaptDockCatalog([{ shipId: '1', skinId: '2', displayName: 'A' }]), error => {
        assert.ok(error instanceof CatalogValidationError);
        assert.match(error.message, /\[0\]\.folder/);
        return true;
    });
    assert.throws(() => adaptSpineCatalog({ models: [{ prefab: 'p', folder: 'spine/p', layers: [
        { skeleton: 'p.skel.bytes', atlases: ['p.atlas'] },
    ], jpSkins: [{ shipId: '1' }] }] }), error => {
        assert.ok(error instanceof CatalogValidationError);
        assert.match(error.message, /skinId/);
        return true;
    });
});

test('unknown catalog fields are ignored and existing legacy shapes adapt read-only', () => {
    const staticCatalog = JSON.parse(fs.readFileSync('assets/static-skin-catalog.json', 'utf8'));
    const dockCatalog = JSON.parse(fs.readFileSync('assets/dock-catalog.json', 'utf8'));
    const spineCatalog = JSON.parse(fs.readFileSync('assets/spine-catalog.json', 'utf8'));
    const before = [
        fs.readFileSync('assets/static-skin-catalog.json'),
        fs.readFileSync('assets/dock-catalog.json'),
        fs.readFileSync('assets/spine-catalog.json'),
    ];
    const staticShips = adaptStaticSkinCatalog({ ...staticCatalog, futureField: { ignored: true } });
    const dockRows = adaptDockCatalog(dockCatalog.map(row => ({ ...row, futureField: true })));
    const spineRows = adaptSpineCatalog(spineCatalog);
    assert.equal(staticShips.length, staticCatalog.ships.length);
    assert.equal(dockRows.length, dockCatalog.length);
    assert.equal(dockRows[0].resources[0].sourceIds.folder, dockCatalog[0].folder);
    assert.ok(spineRows.length >= spineCatalog.models.length);
    assert.ok(spineRows.some(row => row.prefab !== row.sourcePrefab));
    assert.deepEqual(before, [
        fs.readFileSync('assets/static-skin-catalog.json'),
        fs.readFileSync('assets/dock-catalog.json'),
        fs.readFileSync('assets/spine-catalog.json'),
    ]);
});
