const assert = require('node:assert/strict');
const test = require('node:test');

test('Viewer runtime domain keeps composite identities and resolves confirmed DualForm sources', async () => {
    const { createRuntimeRepository, projectSkinResources } = await import('../dist/viewer/viewer/domain-repository.js');
    const staticCatalog = {
        schemaVersion: 1,
        ships: [
            {
                shipId: '30409',
                name: 'Test ship',
                skins: [
                    {
                        skinId: '304091',
                        name: 'Live2D',
                        kind: 'live2d',
                        animationPrefab: 'cubism-model',
                        imagePath: 'assets/static/live.png',
                        imageAvailable: true,
                        voices: [{ key: 'main_1', text: 'Japanese voice line', cue: 'base/main', audioPath: 'audio/base.ogg', available: true }],
                    },
                    {
                        skinId: '304092',
                        name: 'Spine',
                        kind: 'spine',
                        painting: 'spine-painting',
                    },
                ],
            },
            { shipId: 'other-ship', name: 'Other', skins: [{ skinId: '304091', name: 'Independent ID' }] },
        ],
    };
    const dockCatalog = [
        { shipId: '30409', skinId: '304091', displayName: 'Live2D', folder: 'ship_live', prefab: 'cubism-model', mode: 'live2d' },
        { shipId: '30409', skinId: '304092', displayName: 'Spine', folder: 'ship_spine', prefab: 'spine-model', mode: 'spine' },
    ];
    const spineCatalog = {
        schemaVersion: 1,
        models: [{
            prefab: 'spine-model',
            folder: 'assets/spine/model',
            layers: [{ skeleton: 'skeleton.skel', atlases: ['model.atlas'] }],
            jpSkins: [{ shipId: '30409', skinId: '304092', nameJP: 'Spine' }],
        }],
    };

    const result = createRuntimeRepository(staticCatalog, dockCatalog, spineCatalog);
    assert.deepEqual(result.inputDiagnostics, []);
    assert.equal(result.repository.getShip('other-ship').skins[0].skinId, '304091');
    assert.equal(result.repository.listSkins('30409').length, 2);

    const resolution = result.repository.resolvePresentation({ shipId: '30409', skinId: '304092' });
    assert.equal(resolution.presentationId, 'dualform:30409:304091:304092');
    assert.deepEqual(resolution.sourceRefs.map(ref => [ref.shipId, ref.skinId]), [
        ['30409', '304091'],
        ['30409', '304092'],
    ]);

    const legacyLiveSkin = staticCatalog.ships[0].skins[0];
    const liveResources = projectSkinResources(result.repository.getSkin({ shipId: '30409', skinId: '304091' }), legacyLiveSkin);
    assert.equal(liveResources.folder, 'ship_live');
    assert.equal(liveResources.animationPrefab, 'cubism-model');
    assert.equal(liveResources.imageAvailable, true);
    assert.equal(liveResources.voices[0].cue, 'base/main');
    assert.equal(liveResources.voices[0].text, 'Japanese voice line');
    assert.equal(result.repository.getResources({ shipId: '30409', skinId: '304092' }, { type: 'spine' }).length, 2);
});
