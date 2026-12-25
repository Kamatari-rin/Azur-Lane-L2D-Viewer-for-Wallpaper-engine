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

test('repository-backed projection keeps static-only and dynamic-only identities separate', async () => {
    const { createRuntimeRepository, projectSkinResources, repositoryDockGroups } = await import('../dist/viewer/viewer/domain-repository.js');
    const result = createRuntimeRepository({
        ships: [{ shipId: 'ship', name: 'Ship', skins: [
            { skinId: 'static', name: 'Static', imagePath: 'static.png', imageAvailable: true },
            { skinId: 'dynamic', name: 'Dynamic', animationPrefab: 'dynamic-model' },
        ] }],
    }, [{ shipId: 'ship', skinId: 'dynamic', displayName: 'Ship - Dynamic', folder: 'dynamic-folder', mode: 'live2d' }], { models: [] });

    const skins = result.repository.listSkins('ship');
    assert.deepEqual(skins.map(skin => skin.skinId), ['dynamic', 'static']);
    assert.equal(projectSkinResources(result.repository.getSkin({ shipId: 'ship', skinId: 'static' })).imageAvailable, true);
    assert.equal(projectSkinResources(result.repository.getSkin({ shipId: 'ship', skinId: 'dynamic' })).folder, 'dynamic-folder');
    assert.deepEqual([...repositoryDockGroups(result.repository, [{ shipId: 'ship', skinId: 'dynamic', displayName: 'Ship - Dynamic', folder: 'dynamic-folder' }]).keys()], ['ship']);
});

test('repository retains conflicting source resources and exposes deterministic diagnostics', async () => {
    const { createRuntimeRepository } = await import('../dist/viewer/viewer/domain-repository.js');
    const result = createRuntimeRepository({
        ships: [{ shipId: 'ship', skins: [{ skinId: 'skin', name: 'Static', animationPrefab: 'static-model' }] }],
    }, [{ shipId: 'ship', skinId: 'skin', displayName: 'Dynamic', folder: 'dynamic-folder', prefab: 'dynamic-model', mode: 'live2d' }], {
        models: [
            { prefab: 'spine-a', folder: 'spine-a', layers: [{ skeleton: 'a.skel', atlases: ['a.atlas'] }], jpSkins: [{ shipId: 'ship', skinId: 'skin' }] },
            { prefab: 'spine-b', folder: 'spine-b', layers: [{ skeleton: 'b.skel', atlases: ['b.atlas'] }], jpSkins: [{ shipId: 'ship', skinId: 'skin' }] },
        ],
    });
    const skin = result.repository.getSkin({ shipId: 'ship', skinId: 'skin' });
    assert.equal(skin.resources.length, 4);
    assert.ok(result.repository.diagnostics.some(item => item.code === 'metadata-conflict'));
    assert.ok(result.repository.diagnostics.some(item => item.code === 'resource-claim-conflict'));
});

test('installed package location wins over Spine metadata for voice/model routing', async () => {
    const { createRuntimeRepository, projectSkinResources } = await import('../dist/viewer/viewer/domain-repository.js');
    const result = createRuntimeRepository({
        ships: [{ shipId: 'ship', skins: [{ shipId: 'ship', skinId: 'skin', name: 'Voice skin', voices: [{ key: 'main_1', cue: 'main_1', audioPath: 'assets/static-skins/audio/main_1.ogg', available: true }] }] }],
    }, [{ shipId: 'ship', skinId: 'skin', displayName: 'Voice skin', folder: 'cubism-folder', prefab: 'cubism-model', mode: 'live2d' }], {
        models: [{ prefab: 'spine-model', folder: 'spine-painting/model', layers: [{ skeleton: 'model.skel', atlases: ['model.atlas'] }], jpSkins: [{ shipId: 'ship', skinId: 'skin' }] }],
    });
    const projection = projectSkinResources(result.repository.getSkin({ shipId: 'ship', skinId: 'skin' }));
    assert.equal(projection.folder, 'cubism-folder');
    assert.equal(projection.voices[0].audioPath, 'assets/static-skins/audio/main_1.ogg');
});
