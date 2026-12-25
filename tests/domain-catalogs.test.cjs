const assert = require('node:assert/strict');
const test = require('node:test');
const {
    CatalogValidationError,
    adaptDockCatalog,
    adaptSpineCatalog,
    adaptStaticSkinCatalog,
    createShipSkinRepository,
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

test('unknown catalog fields are ignored', () => {
    const result = adaptStaticSkinCatalog({ futureField: { ignored: true }, ships: [{
        shipId: '1', skins: [{ skinId: '2', futureField: true }],
    }] });
    assert.equal(result[0].skins[0].skinId, '2');
});

test('repository merges one composite identity and retains independent resource identifiers and provenance', () => {
    const staticShips = adaptStaticSkinCatalog({ ships: [{ shipId: '1', name: 'Static ship', skins: [{
        skinId: '10', name: 'Static name', painting: 'painting_10', imagePath: 'images/10.png', imageAvailable: true,
        animationPrefab: 'cubism_10', voices: [{ key: 'touch', cue: 'cv-1/touch', audioPath: 'audio/touch.ogg', available: true }],
    }] }] });
    const dockSkins = adaptDockCatalog([{ shipId: '1', skinId: '10', displayName: 'Dock name', folder: 'local_folder', prefab: 'dock_prefab' }]);
    const spineMappings = adaptSpineCatalog({ models: [{ prefab: 'model_prefab', folder: 'spine/model_prefab', layers: [
        { skeleton: 'model.skel.bytes', atlases: ['model.atlas'] },
    ], jpSkins: [{ shipId: '1', skinId: '10', prefab: 'source_prefab', painting: 'spine_painting' }] }] });
    const conflictingDockSkin = {
        ...dockSkins[0],
        resources: [{ ...dockSkins[0].resources[0], sourceIds: { folder: 'alternate_folder' } }],
    };
    const repository = createShipSkinRepository({ staticShips, dockSkins: [...dockSkins, conflictingDockSkin], spineMappings });
    const skin = repository.getSkin({ shipId: '1', skinId: '10' });

    assert.equal(repository.listSkins('1').length, 1);
    assert.equal(skin.name, 'Static name');
    assert.ok(repository.diagnostics.some(item => item.code === 'metadata-conflict'));
    assert.ok(repository.diagnostics.some(item => item.code === 'resource-claim-conflict'));
    assert.ok(skin.resources.some(item => item.sourceIds.painting === 'painting_10'));
    assert.ok(skin.resources.some(item => item.sourceIds.animationPrefab === 'cubism_10'));
    assert.ok(skin.resources.some(item => item.sourceIds.folder === 'local_folder'));
    assert.ok(skin.resources.some(item => item.sourceIds.sourcePrefab === 'source_prefab'));
    assert.ok(skin.resources.every(item => item.provenance.length > 0));
    assert.equal(repository.getResources(skin, { type: 'audio', sourceId: { namespace: 'cue', value: 'cv-1/touch' } }).length, 1);
    assert.equal(Object.isFrozen(repository.getResources(skin)), true);
});

test('same skinId on separate ships stays distinct and list order is stable', () => {
    const input = { ships: [
        { shipId: '20', skins: [{ skinId: '1' }, { skinId: '3' }] },
        { shipId: '2', skins: [{ skinId: '1' }] },
    ] };
    const staticShips = adaptStaticSkinCatalog(input);
    const first = createShipSkinRepository({ staticShips });
    const second = createShipSkinRepository({ staticShips });

    assert.notEqual(first.getSkin({ shipId: '20', skinId: '1' }), first.getSkin({ shipId: '2', skinId: '1' }));
    assert.deepEqual(first.ships.map(ship => ship.id), ['2', '20']);
    assert.deepEqual(first.listSkins('20').map(skin => skin.skinId), ['1', '3']);
    assert.equal(JSON.stringify(first.ships), JSON.stringify(second.ships));
    assert.equal(JSON.stringify(first.diagnostics), JSON.stringify(second.diagnostics));
});

test('snapshot ordering is stable when catalog and alias input rows are reordered', () => {
    const firstStatic = adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [
        { skinId: '10', name: 'Ten' }, { skinId: '11', name: 'Eleven' }, { skinId: '12', name: 'Twelve' },
    ] }] });
    const secondStatic = adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [
        { skinId: '12', name: 'Twelve' }, { skinId: '11', name: 'Eleven' }, { skinId: '10', name: 'Ten' },
    ] }] });
    const aliasesForward = [{ id: 'group', canonical: { shipId: '1', skinId: '10' }, sourceRefs: [
        { shipId: '1', skinId: '12' }, { shipId: '1', skinId: '11' },
    ] }];
    const aliasesReverse = [{ id: 'group', canonical: { shipId: '1', skinId: '10' }, sourceRefs: [
        { shipId: '1', skinId: '11' }, { shipId: '1', skinId: '12' },
    ] }];
    const first = createShipSkinRepository({ staticShips: firstStatic, aliases: aliasesForward });
    const second = createShipSkinRepository({ staticShips: secondStatic, aliases: aliasesReverse });
    assert.equal(JSON.stringify(first.ships), JSON.stringify(second.ships));
    assert.equal(JSON.stringify(first.diagnostics), JSON.stringify(second.diagnostics));
    assert.deepEqual(first.resolvePresentation({ shipId: '1', skinId: '10' }), second.resolvePresentation({ shipId: '1', skinId: '10' }));
});

test('snapshot ordering is stable when capabilities and provenance differ and input order is reversed', () => {
    const resourceWithAnimation = {
        type: 'package', role: 'model', availability: 'unknown', location: 'local/model',
        capabilities: ['animated', 'interaction'], sourceIds: { folder: 'model-folder' },
        provenance: [
            { sourceSystem: 'source-b', sourceUri: 'b', verificationStatus: 'inferred' },
            { sourceSystem: 'source-a', sourceUri: 'a', verificationStatus: 'verified' },
        ],
    };
    const resourceWithAudio = {
        type: 'package', role: 'model', availability: 'unknown', location: 'local/model',
        capabilities: ['audio'], sourceIds: { folder: 'model-folder' },
        provenance: [
            { sourceSystem: 'source-d', sourceUri: 'd', verificationStatus: 'unverified' },
            { sourceSystem: 'source-c', sourceUri: 'c', verificationStatus: 'verified' },
        ],
    };
    const firstSkin = {
        shipId: '1', skinId: '10', name: 'Skin', sourceIdentities: [],
        resources: [resourceWithAnimation, resourceWithAudio],
        provenance: [{ sourceSystem: 'row-b', sourceRecordId: 'b' }, { sourceSystem: 'row-a', sourceRecordId: 'a' }],
    };
    const secondSkin = {
        ...firstSkin,
        resources: [
            { ...resourceWithAudio, provenance: [...resourceWithAudio.provenance].reverse() },
            { ...resourceWithAnimation, capabilities: [...resourceWithAnimation.capabilities].reverse(), provenance: [...resourceWithAnimation.provenance].reverse() },
        ],
        provenance: [...firstSkin.provenance].reverse(),
    };
    const first = createShipSkinRepository({ dockSkins: [firstSkin] });
    const second = createShipSkinRepository({ dockSkins: [secondSkin] });
    assert.equal(JSON.stringify(first.ships), JSON.stringify(second.ships));
    assert.equal(JSON.stringify(first.diagnostics), JSON.stringify(second.diagnostics));
});

test('all Spine mappings are retained and exact duplicates are diagnosed', () => {
    const mapping = { shipId: '1', skinId: '10', prefab: 'p', painting: 'paint' };
    const spineMappings = adaptSpineCatalog({ models: [
        { prefab: 'p', folder: 'spine/p', layers: [{ skeleton: 'p.skel.bytes', atlases: ['p.atlas'] }], jpSkins: [mapping] },
        { prefab: 'p', folder: 'spine/p', layers: [{ skeleton: 'p.skel.bytes', atlases: ['p.atlas'] }], jpSkins: [mapping] },
    ] });
    const repository = createShipSkinRepository({ spineMappings });
    const resources = repository.getResources({ shipId: '1', skinId: '10' }, { type: 'spine' });
    assert.equal(resources.length, 2);
    assert.ok(repository.diagnostics.some(item => item.code === 'duplicate-resource-mapping'));
});

test('explicit aliases resolve all source IDs while preserving source Skin records', () => {
    const staticShips = adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [
        { skinId: '10', name: 'Cubism source' }, { skinId: '11', name: 'Spine source' },
    ] }] });
    const repository = createShipSkinRepository({
        staticShips,
        aliases: [{ id: 'dual-1', canonical: { shipId: '1', skinId: '10' }, sourceRefs: [
            { shipId: '1', skinId: '11' },
        ] }],
    });
    assert.equal(repository.resolvePresentation({ shipId: '1', skinId: '10' }).presentationId, 'dual-1');
    assert.equal(repository.resolvePresentation({ shipId: '1', skinId: '11' }).presentationId, 'dual-1');
    assert.equal(repository.getSkin({ shipId: '1', skinId: '10' }).name, 'Cubism source');
    assert.equal(repository.getSkin({ shipId: '1', skinId: '11' }).name, 'Spine source');
});

test('invalid aliases and collisions produce diagnostics without registering ambiguous aliases', () => {
    const staticShips = adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [
        { skinId: '10' }, { skinId: '11' }, { skinId: '12' },
    ] }] });
    const repository = createShipSkinRepository({
        staticShips,
        aliases: [
            null,
            { id: 'group-a', canonical: { shipId: '1', skinId: '10' }, sourceRefs: [{ shipId: '1', skinId: '11' }] },
            { id: 'group-b', canonical: { shipId: '1', skinId: '12' }, sourceRefs: [{ shipId: '1', skinId: '11' }] },
            { id: 'missing', canonical: { shipId: '9', skinId: '90' }, sourceRefs: [{ shipId: '9', skinId: '91' }] },
        ],
    });
    assert.ok(repository.diagnostics.some(item => item.code === 'alias-collision'));
    assert.ok(repository.diagnostics.some(item => item.code === 'invalid-alias'));
    assert.ok(repository.diagnostics.some(item => item.code === 'unresolved-alias'));
    assert.equal(repository.resolvePresentation({ shipId: '1', skinId: '10' }), undefined);
    assert.equal(repository.resolvePresentation({ shipId: '1', skinId: '11' }), undefined);
});

test('duplicate presentation IDs are diagnosed and excluded', () => {
    const staticShips = adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [{ skinId: '10' }, { skinId: '11' }] }] });
    const repository = createShipSkinRepository({ staticShips, aliases: [
        { id: 'same-id', canonical: { shipId: '1', skinId: '10' }, sourceRefs: [{ shipId: '1', skinId: '11' }] },
        { id: 'same-id', canonical: { shipId: '1', skinId: '11' }, sourceRefs: [{ shipId: '1', skinId: '10' }] },
    ] });
    assert.ok(repository.diagnostics.some(item => item.code === 'duplicate-alias-id'));
    assert.equal(repository.resolvePresentation({ shipId: '1', skinId: '10' }), undefined);
    assert.equal(repository.resolvePresentation({ shipId: '1', skinId: '11' }), undefined);
});

test('empty and partial inputs form valid snapshots and unknown resource types remain queryable', () => {
    assert.deepEqual(createShipSkinRepository({}).ships, []);
    const customResource = {
        type: 'future-chibi', role: 'miniature', availability: 'unknown', capabilities: ['animated'],
        sourceIds: { prefab: 'chibi_1' }, provenance: [{ sourceSystem: 'fixture' }],
    };
    const partialSkin = {
        shipId: '1', skinId: '2', sourceIdentities: [], resources: [customResource],
        provenance: [{ sourceSystem: 'fixture' }],
    };
    const repository = createShipSkinRepository({ dockSkins: [partialSkin] });
    assert.equal(repository.getResources(partialSkin, { type: 'future-chibi' }).length, 1);
    assert.equal(repository.getShip('1').skins.length, 1);
});

test('empty and whitespace-only names are treated as absent during metadata precedence', () => {
    const staticShips = adaptStaticSkinCatalog({ ships: [{ shipId: '1', skins: [
        { skinId: '10', name: '' }, { skinId: '11', name: '   ' }, { skinId: '12', name: '' },
    ] }] });
    const dockSkins = adaptDockCatalog([
        { shipId: '1', skinId: '10', displayName: 'Dock name', folder: 'folder-10' },
        { shipId: '1', skinId: '11', displayName: 'Second Dock name', folder: 'folder-11' },
    ]);
    const repository = createShipSkinRepository({ staticShips, dockSkins });
    assert.equal(repository.getSkin({ shipId: '1', skinId: '10' }).name, 'Dock name');
    assert.equal(repository.getSkin({ shipId: '1', skinId: '11' }).name, 'Second Dock name');
    assert.equal(repository.getSkin({ shipId: '1', skinId: '12' }).name, undefined);
    assert.equal(repository.diagnostics.some(item => item.code === 'metadata-conflict'), false);
});

test('repository clones ordinary mutable caller input before freezing its snapshot', () => {
    const resource = {
        type: 'custom', role: 'variant', availability: 'partial', capabilities: ['one'],
        sourceIds: { folder: 'caller-folder' },
        provenance: [{ sourceSystem: 'caller', notes: { detail: 'caller-owned' } }],
    };
    const sourceIdentity = { shipId: '1', skinId: '11', sourceSystem: 'caller', metadata: { detail: 'identity' } };
    const skin = {
        shipId: '1', skinId: '10', name: 'Mutable skin', sourceIdentities: [sourceIdentity],
        resources: [resource], provenance: [{ sourceSystem: 'caller-row', notes: { detail: 'row' } }],
    };
    const input = { dockSkins: [skin] };
    const callerObjects = [input, input.dockSkins, skin, skin.sourceIdentities, sourceIdentity,
        sourceIdentity.metadata, skin.resources, resource, resource.capabilities, resource.sourceIds,
        resource.provenance, resource.provenance[0], resource.provenance[0].notes, skin.provenance,
        skin.provenance[0], skin.provenance[0].notes];
    const before = JSON.stringify(input);
    assert.ok(callerObjects.every(value => !Object.isFrozen(value)));

    const repository = createShipSkinRepository(input);
    const snapshotResource = repository.getResources({ shipId: '1', skinId: '10' })[0];

    assert.ok(callerObjects.every(value => !Object.isFrozen(value)));
    assert.equal(JSON.stringify(input), before);
    assert.notEqual(snapshotResource, resource);
    assert.notEqual(snapshotResource.sourceIds, resource.sourceIds);
    assert.notEqual(snapshotResource.provenance[0], resource.provenance[0]);
    assert.equal(Object.isFrozen(snapshotResource), true);
    assert.equal(Object.isFrozen(snapshotResource.sourceIds), true);
});

test('repository construction does not mutate adapter snapshots', () => {
    const staticShips = adaptStaticSkinCatalog({ ships: [{ shipId: '1', name: 'Ship', skins: [{
        skinId: '2', name: 'Skin', painting: 'paint', imagePath: 'paint.png', imageAvailable: true,
    }] }] });
    const before = JSON.stringify(staticShips);
    createShipSkinRepository({ staticShips });
    assert.equal(JSON.stringify(staticShips), before);
});
