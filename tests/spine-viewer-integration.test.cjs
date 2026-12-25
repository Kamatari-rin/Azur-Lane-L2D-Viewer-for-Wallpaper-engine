const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const DockCatalog = require('../js/dock-catalog.js');

function makeViewer(storage = new Map()) {
    const nodes = new Map([
        ['spineAnimationControl', { hidden: true }],
        ['spineAnimationLegacyToggle', { hidden: false }],
        ['spineAnimationCheckbox', { checked: false }],
        ['spineAnimationStatus', { textContent: '' }],
        ['spineAnimationLabel', { textContent: '' }],
        ['dualFormModeControl', { hidden: true }],
        ['dualFormModeSelect', { value: '' }],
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
    const source = fs.readFileSync(require.resolve('../js/viewer-runtime.js'), 'utf8');
    const { viewer, Viewer } = vm.runInNewContext(source + '\n({ viewer: Object.create(window.Viewer.prototype), Viewer: window.Viewer })', context);
    Object.assign(viewer, {
        dockCatalog: [],
        viewerGeneration: 0,
        modeIntentRevision: 0,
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
            nodes.get('spineAnimationLegacyToggle').hidden = this.currentDualFormMode !== null && this.currentDualFormMode !== undefined;
        },
        stopSpinePainting() {},
        setSpineAnimationEnabled(enabled) { this.startedWith = enabled; },
    });
    return { viewer, Viewer, nodes, storage };
}

function makeDualViewer(storage = new Map([['spineAnimationEnabled_9600032', 'false']])) {
    const nodes = new Map([
        ['spineAnimationControl', { hidden: true }],
        ['spineAnimationCheckbox', { checked: false }],
        ['spineAnimationStatus', { textContent: '' }],
        ['spineAnimationLabel', { textContent: '' }],
        ['staticViewerPainting', { hidden: false }],
        ['staticViewerNotice', { hidden: true }],
        ['l2d-subtitle', { textContent: '', style: {}, querySelector: () => null }],
        ['quotesGrid', { replaceChildren() {} }],
        ['viewerQuoteStatus', { hidden: true }],
    ]);
    const canvasHost = {
        style: {}, children: [],
        appendChild(node) { this.children.push(node); },
    };
    const document = {
        getElementById: id => nodes.get(id) || { hidden: true, style: {} },
        querySelector: selector => selector === '.Canvas' ? canvasHost : { style: {} },
        querySelectorAll: () => [],
        createElement: tag => ({ tagName: tag, style: {}, className: '', setAttribute() {},
            addEventListener() {}, remove() { this.removed = true; } }),
        body: { classList: { add() {}, remove() {} } },
    };
    const context = {
        window: {
            DockCatalog,
            addEventListener() {},
            SpinePaintingDescriptors: { goldenHind: {} },
            SpinePaintingAdapter: class {
                constructor(canvas, assetRoot) { this.canvas = canvas; this.assetRoot = assetRoot; }
                start() { return Promise.resolve({ started: true }); }
                dispose() { this.disposed = true; this.canvas.remove(); }
            },
        },
        document,
        localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) },
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/viewer-runtime.js'), 'utf8');
    const { viewer, Viewer } = vm.runInNewContext(source + '\n({ viewer: Object.create(window.Viewer.prototype), Viewer: window.Viewer })', context);
    Object.assign(viewer, {
        dockCatalog: [{ shipId: '960003', skinId: '9600032', displayName: 'Golden Hind', folder: 'golden-hind-custom' }],
        currentViewerShipId: '960003', currentUnifiedSkinId: '9600032',
        currentCharFolder: 'golden-hind-custom', selectedDualSkinFolder: 'golden-hind-custom',
        viewerGeneration: 0, modeIntentRevision: 0, spinePainting: null,
        spinePaintingEnabled: false, currentAudio: null, app: {
            view: { style: {} }, stop() {}, start() {}, ticker: { remove() {} }, stage: { removeChild() {} },
        },
        loadCharacter() { return Promise.resolve(); },
    });
    return { viewer, Viewer, nodes, canvasHost, context, storage };
}

test('only Laffey 131172 is classified as a Spine skin', () => {
    const { viewer } = makeViewer();
    const skins = viewer.unifiedSkinsForShip('10117');
    assert.equal(skins.find(skin => skin.skinId === '131172').mode, 'spine');
    assert.equal(skins.find(skin => skin.skinId === '131171').mode, 'static');
    assert.equal(viewer.unifiedSkinsForShip('10118').length, 0);
});

test('Cubism rows with catalog painting and Dynamic mapping receive one universal toggle row', () => {
    const { viewer } = makeViewer();
    const cases = [
        ['10117', '101170'], ['20121', '201210'], ['30105', '301050'],
        ['30116', '301160'], ['31201', '312010'], ['31702', '317020'],
        ['40123', '401230'],
    ];
    viewer.staticSkinCatalog = cases.map(([shipId, skinId]) => ({
        shipId,
        skins: [{ skinId, name: 'Base', isDefault: true, imageAvailable: true,
            imagePath: `assets/static-skins/images/${skinId}.png`,
            voices: [{ key: 'main_1', text: 'JP line' }] }],
    }));
    viewer.dockCatalog = cases.map(([shipId, skinId]) => ({
        shipId, skinId, displayName: 'Dynamic base', folder: `dynamic_${skinId}`,
    }));

    for (const [shipId, skinId] of cases) {
        const rows = viewer.unifiedSkinsForShip(shipId);
        assert.equal(rows.length, 1, `duplicate row for ${skinId}`);
        assert.equal(rows[0].skinId, skinId);
        assert.equal(rows[0].mode, 'dual');
        assert.equal(rows[0].staticAvailable, true);
        assert.equal(rows[0].dynamicAvailable, true);
        assert.deepEqual(Array.from(rows[0].voices, voice => voice.key), ['main_1']);
    }
});

test('a Dynamic base skin can switch to Static and back without changing its skinId', async () => {
    const { viewer, Viewer, nodes, storage } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '10117', skins: [{
        skinId: '101170', name: 'Base', isDefault: true, imageAvailable: true,
        imagePath: 'assets/static-skins/images/lafei.png', voices: [],
    }] }];
    viewer.dockCatalog = [{ shipId: '10117', skinId: '101170', displayName: 'Laffey', folder: 'laffey_default' }];
    viewer.currentViewerShipId = '10117';
    viewer.currentUnifiedSkinId = '101170';
    viewer.stopStaticViewerPlayback = () => {};
    viewer.clearModelForStaticView = () => {};
    viewer.setSpineAnimationEnabled = Viewer.prototype.setSpineAnimationEnabled;
    const transitions = [];
    viewer.loadStaticShipSkin = (shipId, skin) => transitions.push(['static', shipId, skin.skinId]);
    viewer.loadCharacter = folder => { transitions.push(['dynamic', folder]); return Promise.resolve(); };

    viewer.setSpineAnimationEnabled(false);
    assert.deepEqual(transitions, [['static', '10117', '101170']]);
    assert.equal(nodes.get('spineAnimationCheckbox').checked, false);
    assert.equal(storage.get('spineAnimationEnabled_101170'), 'false');

    viewer.setSpineAnimationEnabled(true);
    await Promise.resolve();
    assert.deepEqual(transitions, [['static', '10117', '101170'], ['dynamic', 'laffey_default']]);
    assert.equal(nodes.get('spineAnimationCheckbox').checked, true);
    assert.equal(storage.get('spineAnimationEnabled_101170'), 'true');
});

test('the pilot Cubism skins use the same catalog driven Static / Dynamic rule', () => {
    const { viewer } = makeViewer();
    const cases = [
        ['50301', '503011'], ['49902', '499023'], ['10117', '101170'], ['30105', '301050'],
    ];
    viewer.staticSkinCatalog = cases.map(([shipId, skinId]) => ({ shipId, skins: [{
        skinId, name: 'JP skin', imageAvailable: true, imagePath: `assets/${skinId}.png`, voices: [],
    }] }));
    viewer.dockCatalog = cases.map(([shipId, skinId]) => ({
        shipId, skinId, displayName: 'Dynamic skin', folder: `dynamic_${skinId}`,
    }));
    for (const [shipId, skinId] of cases) {
        const [row] = viewer.unifiedSkinsForShip(shipId);
        assert.equal(row.skinId, skinId);
        assert.equal(row.mode, 'dual');
        assert.equal(row.staticAvailable, true);
        assert.equal(row.dynamicAvailable, true);
    }
});

test('six confirmed DualForm pairs merge into one row and retain both source skin IDs', () => {
    const { viewer } = makeViewer();
    const pairs = [
        ['30409', '304091', '304092'], ['50301', '503011', '503012'],
        ['70502', '705022', '705023'], ['80110', '801101', '801102'],
        ['90107', '901073', '901074'], ['49902', '499023', '499024'],
    ];
    viewer.staticSkinCatalog = pairs.map(([shipId, cubismSkinId, spineSkinId]) => ({
        shipId,
        skins: [
            { skinId: cubismSkinId, name: 'DualForm', imageAvailable: true,
                imagePath: `assets/${cubismSkinId}.png`, voices: [{ key: 'main_1', text: 'Cubism' }] },
            { skinId: spineSkinId, name: 'DualForm', imageAvailable: true,
                imagePath: `assets/${spineSkinId}.png`, voices: [{ key: 'main_2', text: 'Spine' }] },
        ],
    }));
    viewer.dockCatalog = pairs.flatMap(([shipId, cubismSkinId, spineSkinId]) => [
        { shipId, skinId: cubismSkinId, displayName: 'Cubism', folder: `cubism_${cubismSkinId}` },
        { shipId, skinId: spineSkinId, displayName: 'Spine', folder: `spine-painting/spine_${spineSkinId}`, mode: 'spine', prefab: `spine_${spineSkinId}` },
    ]);
    for (const [shipId, cubismSkinId, spineSkinId] of pairs) {
        const rows = viewer.unifiedSkinsForShip(shipId);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].skinId, cubismSkinId);
        assert.deepEqual(Array.from(rows[0].sourceSkinIds), [cubismSkinId, spineSkinId]);
        assert.equal(rows[0].mode, 'dualform');
        assert.deepEqual(Array.from(rows[0].modes), ['static', 'live2d', 'spine']);
        assert.deepEqual(Array.from(rows[0].voices, voice => voice.key), ['main_1', 'main_2']);
    }
});

test('unconfirmed 399062 and 399063 remain separate rows', () => {
    const { viewer } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '39906', skins: [
        { skinId: '399062', name: 'Candidate', imageAvailable: true, imagePath: 'assets/399062.png', voices: [] },
        { skinId: '399063', name: 'Candidate', imageAvailable: true, imagePath: 'assets/399063.png', voices: [] },
    ] }];
    viewer.dockCatalog = [
        { shipId: '39906', skinId: '399062', displayName: 'Candidate Cubism', folder: 'candidate_cubism' },
        { shipId: '39906', skinId: '399063', displayName: 'Candidate Spine', folder: 'spine-painting/candidate', mode: 'spine', prefab: 'candidate' },
    ];
    assert.deepEqual(Array.from(viewer.unifiedSkinsForShip('39906'), row => row.skinId), ['399062', '399063']);
});

test('DualForm mode selection accepts an old source skin ID and preserves the canonical preference key', async () => {
    const { viewer, storage } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '50301', skins: [
        { skinId: '503011', name: 'DualForm', imageAvailable: true, imagePath: 'assets/503011.png', voices: [] },
        { skinId: '503012', name: 'DualForm', imageAvailable: true, imagePath: 'assets/503012.png', voices: [] },
    ] }];
    viewer.dockCatalog = [
        { shipId: '50301', skinId: '503011', displayName: 'Cubism', folder: 'chien_wu' },
        { shipId: '50301', skinId: '503012', displayName: 'Spine', folder: 'spine-painting/jianwu_3', mode: 'spine', prefab: 'jianwu_3' },
    ];
    const transitions = [];
    viewer.stopSpinePainting = () => {};
    viewer.loadStaticShipSkin = (_ship, skin) => transitions.push(['static', skin.skinId]);
    viewer.loadCharacter = folder => { transitions.push(['live2d', folder]); return Promise.resolve(); };
    viewer.setSpineAnimationEnabled = enabled => transitions.push(['spine', enabled]);
    assert.equal(viewer.selectUnifiedSkin('50301', '503012'), true);
    assert.equal(viewer.currentUnifiedSkinId, '503011');
    viewer.selectDualFormMode('static');
    assert.equal(viewer.selectDualFormMode('live2d'), true);
    viewer.selectDualFormMode('spine');
    await Promise.resolve();
    assert.deepEqual(transitions, [
        ['live2d', 'chien_wu'], ['static', '503011'], ['live2d', 'chien_wu'], ['static', '503011'], ['spine', true],
    ]);
    assert.equal(storage.get('dualFormMode_50301_503011'), 'spine');
    assert.equal(viewer.currentUnifiedSkinId, '503011');
});

test('DualForm selector is the only mode control across Static, Live2D, Spine and Static', () => {
    const { viewer, nodes } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '50301', skins: [
        { skinId: '503011', name: 'DualForm', imageAvailable: true, imagePath: 'assets/503011.png', voices: [] },
        { skinId: '503012', name: 'DualForm', imageAvailable: true, imagePath: 'assets/503012.png', voices: [] },
    ] }];
    viewer.dockCatalog = [
        { shipId: '50301', skinId: '503011', displayName: 'Cubism', folder: 'chien_wu' },
        { shipId: '50301', skinId: '503012', displayName: 'Spine', folder: 'spine-painting/jianwu_3', mode: 'spine', prefab: 'jianwu_3' },
    ];
    viewer.stopSpinePainting = () => {};
    viewer.loadStaticShipSkin = () => {};
    viewer.loadCharacter = () => Promise.resolve();
    viewer.setSpineAnimationEnabled = () => {};
    viewer.currentViewerShipId = '50301'; viewer.currentUnifiedSkinId = '503011';
    for (const mode of ['static', 'live2d', 'spine', 'static']) {
        viewer.selectDualFormMode(mode);
        assert.equal(nodes.get('dualFormModeSelect').value, mode);
        assert.equal(nodes.get('spineAnimationLegacyToggle').hidden, true, mode);
        assert.equal(nodes.get('spineAnimationCheckbox').checked, false);
    }
});

test('DualForm Live2D failure falls back to Static and synchronizes preference', async () => {
    const { viewer, nodes, storage } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '50301', skins: [
        { skinId: '503011', name: 'DualForm', imageAvailable: true, imagePath: 'assets/503011.png', voices: [] },
        { skinId: '503012', name: 'DualForm', imageAvailable: true, imagePath: 'assets/503012.png', voices: [] },
    ] }];
    viewer.dockCatalog = [
        { shipId: '50301', skinId: '503011', displayName: 'Cubism', folder: 'chien_wu' },
        { shipId: '50301', skinId: '503012', displayName: 'Spine', folder: 'spine-painting/jianwu_3', mode: 'spine', prefab: 'jianwu_3' },
    ];
    viewer.stopSpinePainting = () => {};
    const transitions = [];
    viewer.loadCharacter = () => Promise.reject(new Error('missing model'));
    viewer.loadStaticShipSkin = (_ship, skin) => transitions.push(['static', skin.skinId]);
    viewer.currentViewerShipId = '50301'; viewer.currentUnifiedSkinId = '503011';
    assert.equal(viewer.selectDualFormMode('live2d'), true);
    await Promise.resolve(); await Promise.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(viewer.currentDualFormMode, 'static');
    assert.equal(storage.get('dualFormMode_50301_503011'), 'static');
    assert.equal(nodes.get('dualFormModeSelect').value, 'static');
    assert.deepEqual(transitions, [['static', '503011']]);
});

test('stale Live2D failure cannot override a newer Static selection', async () => {
    const { viewer, storage } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '50301', skins: [
        { skinId: '503011', name: 'DualForm', imageAvailable: true, imagePath: 'assets/503011.png', voices: [] },
        { skinId: '503012', name: 'DualForm', imageAvailable: true, imagePath: 'assets/503012.png', voices: [] },
    ] }];
    viewer.dockCatalog = [
        { shipId: '50301', skinId: '503011', displayName: 'Cubism', folder: 'chien_wu' },
        { shipId: '50301', skinId: '503012', displayName: 'Spine', folder: 'spine-painting/jianwu_3', mode: 'spine', prefab: 'jianwu_3' },
    ];
    viewer.stopSpinePainting = () => {};
    let rejectLive2d;
    const transitions = [];
    viewer.loadCharacter = () => new Promise((_resolve, reject) => { rejectLive2d = reject; });
    viewer.loadStaticShipSkin = (_ship, skin) => transitions.push(['static', skin.skinId]);
    viewer.currentViewerShipId = '50301'; viewer.currentUnifiedSkinId = '503011';
    viewer.selectDualFormMode('live2d');
    viewer.selectDualFormMode('static');
    rejectLive2d(new Error('late failure'));
    await Promise.resolve(); await Promise.resolve();
    assert.equal(viewer.currentDualFormMode, 'static');
    assert.equal(storage.get('dualFormMode_50301_503011'), 'static');
    assert.deepEqual(transitions, [['static', '503011']]);
});

test('a rapid Dynamic to Static switch invalidates the stale Dynamic completion', async () => {
    const { viewer, Viewer, nodes, storage } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '50301', skins: [{
        skinId: '503011', name: 'Chien Wu', isDefault: true, imageAvailable: true,
        imagePath: 'assets/static-skins/images/jianwu_2.png', voices: [],
    }] }];
    viewer.dockCatalog = [{ shipId: '50301', skinId: '503011', displayName: 'Chien Wu', folder: 'chien_wu' }];
    viewer.currentViewerShipId = '50301';
    viewer.currentUnifiedSkinId = '503011';
    viewer.stopStaticViewerPlayback = () => {};
    viewer.clearModelForStaticView = () => {};
    viewer.setSpineAnimationEnabled = Viewer.prototype.setSpineAnimationEnabled;
    const transitions = [];
    let resolveDynamic;
    viewer.loadCharacter = folder => {
        transitions.push(['dynamic-start', folder]);
        return new Promise(resolve => { resolveDynamic = resolve; });
    };
    viewer.loadStaticShipSkin = (shipId, skin) => transitions.push(['static', shipId, skin.skinId]);

    viewer.setSpineAnimationEnabled(true);
    viewer.setSpineAnimationEnabled(false);
    assert.deepEqual(transitions, [['dynamic-start', 'chien_wu'], ['static', '50301', '503011']]);
    resolveDynamic();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(transitions, [['dynamic-start', 'chien_wu'], ['static', '50301', '503011']]);
    assert.equal(storage.get('spineAnimationEnabled_503011'), 'false');
    assert.equal(nodes.get('spineAnimationCheckbox').checked, false);
});

test('imports a Spine skin from Dock through the package catalog and keeps its quote data', () => {
    const { viewer } = makeViewer();
    viewer.staticSkinCatalog = [{ shipId: '60306', skins: [
        { skinId: '603062', name: 'Gorizia test', imagePath: 'gorizia.png' },
    ] }];
    viewer.staticQuotes = () => [{ key: 'main_1' }];
    viewer.dockCatalog = [{ shipId: '60306', skinId: '603062', displayName: 'Gorizia test',
        folder: 'spine-painting/geliqiya_3', mode: 'spine', prefab: 'geliqiya_3' }];
    const skin = viewer.unifiedSkinsForShip('60306')[0];
    assert.equal(skin.mode, 'spine');
    assert.equal(skin.prefab, 'geliqiya_3');
    assert.deepEqual(skin.voices.map(voice => voice.key), ['main_1']);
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

test('Golden Hind performs a real ON to OFF to ON cycle on the same skin', async () => {
    const { viewer, nodes, canvasHost } = makeDualViewer();
    viewer.setSpineAnimationEnabled(true);
    await Promise.resolve();
    assert.equal(viewer.spinePainting?.assetRoot, './assets/spine-probe/jinluhao_4/');
    assert.equal(nodes.get('spineAnimationCheckbox').checked, true);

    viewer.setSpineAnimationEnabled(false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(viewer.spinePainting, null);
    assert.equal(nodes.get('spineAnimationControl').hidden, false);
    assert.equal(nodes.get('spineAnimationCheckbox').checked, false);

    viewer.setSpineAnimationEnabled(true);
    await Promise.resolve();
    assert.ok(viewer.spinePainting);
    assert.equal(canvasHost.children.filter(node => !node.removed).length, 1);
});

test('deferred saved ON cannot restart Dynamic after the user chooses OFF', async () => {
    const storage = new Map([['spineAnimationEnabled_9600032', 'true']]);
    const { viewer, nodes } = makeDualViewer(storage);
    let resolveLoad;
    viewer.loadCharacter = () => new Promise(resolve => { resolveLoad = resolve; });
    viewer.selectUnifiedSkin('960003', '9600032');
    viewer.setSpineAnimationEnabled(false);
    resolveLoad();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(viewer.spinePainting, null);
    assert.equal(nodes.get('spineAnimationCheckbox').checked, false);
    assert.equal(storage.get('spineAnimationEnabled_9600032'), 'false');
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
