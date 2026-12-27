const assert = require('node:assert/strict');
const test = require('node:test');

const transforms = import('../dist/viewer/viewer/skin-transform.js');

test('skin transform uses the canonical domain identity and separates representations', async () => {
    const { skinTransformKey } = await transforms;
    const { createShipSkinRepository, shipId, skinId } = await import('../dist/viewer/domain/index.js');
    const ref = id => ({ shipId: shipId('50301'), skinId: skinId(id) });
    const live = ref('503011');
    const spine = ref('503012');
    const sibling = ref('503013');
    const repository = createShipSkinRepository({
        dockSkins: [live, spine, sibling].map(ref => ({ ...ref, resources: [], sourceIdentities: [], provenance: [] })),
        aliases: [{ id: 'dualform:50301:503011:503012', canonical: live, sourceRefs: [live, spine] }],
    });
    const key = (identity, representation) => skinTransformKey(repository, identity, representation);
    assert.equal(key(live, 'live2d'), 'skinTransform_aljp_50301_503011_live2d');
    assert.equal(key(spine, 'spine'), key(live, 'spine'));
    assert.equal(new Set([key(live, 'live2d'), key(live, 'static'), key(spine, 'spine'), key(sibling, 'spine')]).size, 4);
    assert.equal(key(ref('99999'), 'spine'), null);
});

test('invalid browser data never reaches a renderer and composition uses a fresh baseline', async () => {
    const { DEFAULT_TRANSFORM, parseSkinTransform, composeSkinTransform } = await transforms;
    for (const bad of [null, '{}', '[]', 'null', 'broken', '{"version":2,"x":0,"y":0,"scale":1}',
        '{"version":1,"x":1e400,"y":0,"scale":1}', '{"version":1,"x":NaN,"y":0,"scale":1}',
        '{"version":1,"x":0,"y":0,"scale":-1}', '{"version":1,"x":0,"y":0,"scale":0}',
        '{"version":1,"x":0,"y":0,"scale":true}', '{"version":1,"x":0,"y":0,"scale":"1"}',
        '{"version":1,"x":0,"y":-2.1,"scale":1}', '{"version":1,"x":0,"y":0,"scale":1,"extra":0}']) {
        assert.equal(parseSkinTransform(bad), DEFAULT_TRANSFORM, bad);
    }
    const transform = parseSkinTransform('{"version":1,"x":0.125,"y":-0.25,"scale":2}');
    const desktop = { x: 1200, y: 680, scale: 0.6 };
    const compact = { x: 380, y: 350, scale: 0.3 };
    assert.deepEqual(composeSkinTransform(desktop, transform, 2560, 1440), { x: 1520, y: 320, scale: 1.2 });
    assert.deepEqual(composeSkinTransform(compact, transform, 800, 720), { x: 480, y: 170, scale: 0.6 });
    assert.deepEqual(composeSkinTransform(compact, DEFAULT_TRANSFORM, 800, 720), compact);
});
