const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const DockCatalog = require('../js/dock-catalog.js');

function makeViewer(storage = new Map()) {
    const nodes = new Map([
        ['spineAnimationControl', { hidden: true }],
        ['spineAnimationCheckbox', { checked: false }],
        ['spineAnimationStatus', { textContent: '' }],
    ]);
    const document = {
        getElementById: id => nodes.get(id) || { hidden: true, style: {} },
        querySelector: () => ({ style: {} }),
        body: { classList: { remove() {} } },
    };
    const localStorage = {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, String(value)),
    };
    const context = { window: { DockCatalog, addEventListener() {} }, document, localStorage, PIXI: { utils: {} } };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + '\nObject.create(Viewer.prototype)', context);
    Object.assign(viewer, {
        dockCatalog: [],
        viewerGeneration: 0,
        staticSkinCatalog: [{
            shipId: '10117',
            skins: [
                { skinId: '101170', name: 'Base', isDefault: true, voices: [] },
                { skinId: '131172', name: 'Lazy Daytime', voices: [] },
                { skinId: '131171', name: 'Another skin', voices: [] },
            ],
        }, {
            shipId: '960003',
            skins: [{ skinId: '9600032', name: 'Golden Hind - The Pale Phantom\'s Smile', voices: [] }],
        }],
        loadStaticShipSkin(shipId, skin) { this.loadedStatic = [shipId, skin.skinId]; },
        showSpineAnimationControl(message) {
            nodes.get('spineAnimationControl').hidden = false;
            nodes.get('spineAnimationStatus').textContent = message;
        },
        stopSpinePainting() {},
        setSpineAnimationEnabled(enabled) { this.startedWith = enabled; },
    });
    return { viewer, nodes, storage };
}

test('only Laffey 131172 is classified as a Spine skin', () => {
    const { viewer } = makeViewer();
    const skins = viewer.unifiedSkinsForShip('10117');
    assert.equal(skins.find(skin => skin.skinId === '131172').mode, 'spine');
    assert.equal(skins.find(skin => skin.skinId === '131171').mode, 'static');
    assert.equal(viewer.unifiedSkinsForShip('10118').length, 0);
});

test('Golden Hind 9600032 remains one catalog entry with a dual display mode', () => {
    const { viewer } = makeViewer();
    viewer.dockCatalog = [{
        shipId: '960003', skinId: '9600032',
        displayName: 'Golden Hind - The Pale Phantom\'s Smile',
        folder: 'golden_hind_the_pale_phantom_s_smile',
    }];
    const skins = viewer.unifiedSkinsForShip('960003');
    assert.equal(skins.length, 1);
    assert.equal(skins[0].skinId, '9600032');
    assert.equal(skins[0].mode, 'dual');
    assert.equal(skins[0].folder, 'golden_hind_the_pale_phantom_s_smile');
});

test('Golden Hind restores its form control after returning to Live2D', async () => {
    const { viewer, nodes } = makeViewer();
    viewer.dockCatalog = [{
        shipId: '960003', skinId: '9600032',
        displayName: 'Golden Hind - The Pale Phantom\'s Smile',
        folder: 'golden_hind_the_pale_phantom_s_smile',
    }];
    viewer.loadCharacter = () => Promise.resolve();
    assert.equal(viewer.selectUnifiedSkin('960003', '9600032'), true);
    await Promise.resolve();
    assert.equal(nodes.get('spineAnimationControl').hidden, false);
    assert.equal(nodes.get('spineAnimationStatus').textContent, '');
    assert.ok(viewer.viewerGeneration > 0);
});

test('Animation preference is read and written under the Laffey skin ID', () => {
    const { viewer, nodes, storage } = makeViewer(new Map([['spineAnimationEnabled_131172', 'true']]));
    assert.equal(viewer.selectUnifiedSkin('10117', '131172'), true);
    assert.deepEqual(viewer.loadedStatic, ['10117', '131172']);
    assert.equal(nodes.get('spineAnimationControl').hidden, false);
    assert.equal(nodes.get('spineAnimationCheckbox').checked, true);
    assert.equal(viewer.startedWith, true);

    viewer.setSpineAnimationEnabled = enabled => {
        storage.set('spineAnimationEnabled_131172', String(enabled));
        viewer.startedWith = enabled;
    };
    viewer.setSpineAnimationEnabled(false);
    assert.equal(storage.get('spineAnimationEnabled_131172'), 'false');
});
