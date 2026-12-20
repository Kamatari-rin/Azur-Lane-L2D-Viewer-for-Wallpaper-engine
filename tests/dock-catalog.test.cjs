const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const DockCatalog = require('../js/dock-catalog.js');

const catalog = [
    { shipId: '1', skinId: '101', displayName: 'Ship A - Default', folder: 'a' },
    { shipId: '1', skinId: '102', displayName: 'Ship A - Summer', folder: 'a2' },
    { shipId: '2', skinId: '201', displayName: 'Ship B', folder: 'b' },
    { shipId: '', skinId: '301', displayName: 'Invalid', folder: 'bad' },
];

test('groups skins by ship and filters missing identifiers', () => {
    const groups = DockCatalog.groupByShip(catalog);
    assert.equal(groups.size, 2);
    assert.deepEqual(DockCatalog.skinsForShip(catalog, '1').map(x => x.folder), ['a', 'a2']);
});

test('portrait and selected-skin preferences persist independently', () => {
    const values = new Map();
    const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    DockCatalog.setPreference(storage, 'dockPortrait_1', 'a2');
    DockCatalog.setPreference(storage, 'selectedSkin_1', 'a');
    assert.equal(DockCatalog.getPreference(storage, 'dockPortrait_1', 'a', ['a', 'a2']), 'a2');
    assert.equal(DockCatalog.getPreference(storage, 'selectedSkin_1', 'a2', ['a', 'a2']), 'a');
    assert.equal(DockCatalog.getPreference(storage, 'selectedSkin_1', 'a2', ['a2']), 'a2');
});

test('portrait fallbacks include all supported local formats', () => {
    assert.deepEqual(DockCatalog.portraitCandidates('ship'), [
        'assets/ship/icon.png', 'assets/ship/icon.webp',
        'assets/ship/icon.jpg', 'assets/ship/icon.jpeg',
    ]);
});

test('legacy ship-page modal hides every other ship', () => {
    const document = {
        getElementById: () => null,
    };
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document,
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const wraps = catalog.map(item => ({
        item,
        style: {},
        querySelector: () => ({ value: item.folder }),
    }));
    Object.assign(viewer, {
        currentCharFolder: 'a',
        dockCatalog: catalog,
        selectCharacter: { querySelectorAll: () => wraps },
    });
    viewer.filterCharacterListForCurrentShip();
    assert.deepEqual(wraps.map(item => item.style.display), ['flex', 'flex', 'none', 'none']);
});

