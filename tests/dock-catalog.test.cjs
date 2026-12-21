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
        window: { addEventListener() {}, DockCatalog, location: { search: '' } },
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


test('ship-page portrait selector updates its preference without changing selected skin', () => {
    const store = new Map([['selectedSkin_1', 'a']]);
    const localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value),
    };
    const controls = new Map();
    for (const id of ['shipSkinSelect', 'dockPortraitSelect']) {
        const select = {
            options: [], value: '',
            replaceChildren() { this.options = []; },
            appendChild(option) { this.options.push(option); if (option.selected) this.value = option.value; },
        };
        controls.set(id, select);
    }
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: { getElementById: id => controls.get(id), createElement: () => ({}) },
        localStorage,
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    Object.assign(viewer, { dockCatalog: catalog, currentCharFolder: 'a', loadCharacter: folder => store.set('loaded', folder) });
    viewer.populateShipSkinSelect('1');
    const portraitSelect = controls.get('dockPortraitSelect');
    portraitSelect.value = 'a2';
    portraitSelect.onchange();
    assert.equal(store.get('dockPortrait_1'), 'a2');
    assert.equal(store.get('selectedSkin_1'), 'a');
    assert.equal(store.has('loaded'), false);
    const skinSelect = controls.get('shipSkinSelect');
    skinSelect.value = 'a2';
    skinSelect.onchange();
    assert.equal(store.get('loaded'), 'a2');
});


test('Dock cards contain no portrait selector and open the saved skin', async () => {
    class Element {
        constructor(tag) {
            this.tagName = tag;
            this.children = [];
            this.listeners = {};
            this.dataset = {};
            this.style = {};
        }
        append(...items) { this.children.push(...items); }
        appendChild(item) { this.children.push(item); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
        remove() {
            if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this);
            this.removed = true;
        }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    const values = new Map([['selectedSkin_1', 'a2']]);
    const localStorage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
    };
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: {
            getElementById: id => id === 'dockGrid' ? grid : id === 'dockSummary' ? summary : null,
            createElement: tag => new Element(tag),
        },
        localStorage,
        fetch: async () => ({ ok: true, json: async () => catalog }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const calls = [];
    Object.assign(viewer, { dockCatalog: [], hideDock() { calls.push('hide'); }, loadCharacter(folder) { calls.push(folder); } });
    await viewer.buildDockCatalog();
    assert.equal(grid.children.length, 2);
    const shipA = grid.children.find(card => card.children[0].children.at(-1).textContent === 'Ship A');
    assert.equal(shipA.children.length, 1);
    assert.equal(shipA.children[0].children.at(-1).className, 'dock-card-name');
    const portrait = shipA.children[0].children[0];
    for (let i = 0; i < 4; i += 1) portrait.onerror();
    assert.equal(portrait.alt, 'Portrait unavailable');
    assert.equal(shipA.children[0].dataset.portraitUnavailable, 'true');
    shipA.listeners.click();
    assert.deepEqual(calls, ['hide', 'a2']);
});

test('confirmed Dock decoration map is limited to Napoli and Golden Hind', () => {
    const napoli = DockCatalog.decorationForShip('69902');
    const hind = DockCatalog.decorationForShip('960003');
    assert.equal(napoli.frame, 'assets/dock-ui/69902/shipframe.png');
    assert.equal(hind.factionIcon, 'assets/dock-ui/960003/faction.png');
    assert.equal(DockCatalog.decorationForShip('10117'), null);
});

test('generated decoration metadata is accepted for any ship ID', () => {
    const decoration = DockCatalog.decorationForShip('101', {
        '101': { shipbg: 'assets/dock-ui/shared/bg.png', shipframe: 'assets/dock-ui/shared/frame.png', rarity: 'assets/dock-ui/shared/rarity.png', class: 'assets/dock-ui/shared/class.png', faction: 'assets/dock-ui/shared/faction.png' },
    });
    assert.deepEqual(decoration, {
        background: 'assets/dock-ui/shared/bg.png', frame: 'assets/dock-ui/shared/frame.png', rarity: 'assets/dock-ui/shared/rarity.png',
        classIcon: 'assets/dock-ui/shared/class.png', factionIcon: 'assets/dock-ui/shared/faction.png',
    });
});

test('missing local decoration files are optional', () => {
    const decoration = DockCatalog.decorationForShip('69902');
    assert.match(decoration.background, /^assets\/dock-ui\/69902\//);
});

test('decorated card layers stay inside the card and missing layers are removed', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.listeners = {}; this.dataset = {}; this.style = {}; this.classList = { add: name => { this.decorated = name; } }; }
        append(...items) { items.forEach(item => { item.parentNode = this; this.children.push(item); }); }
        appendChild(item) { item.parentNode = this; this.children.push(item); }
        replaceChildren(...items) { this.children = items; items.forEach(item => { item.parentNode = this; }); }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
        remove() { this.parentNode.children = this.parentNode.children.filter(child => child !== this); this.removed = true; }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    let fetchCount = 0;
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: { getElementById: id => id === 'dockGrid' ? grid : id === 'dockSummary' ? summary : null, createElement: tag => new Element(tag) },
        localStorage: { getItem: () => null, setItem() {} },
        fetch: async () => ({ ok: true, json: async () => {
            const request = fetchCount++;
            if (request === 0) return [
                { shipId: '69902', skinId: '1', displayName: 'Napoli - Skin', folder: 'napoli' },
                { shipId: '960003', skinId: '2', displayName: 'Golden Hind - Skin', folder: 'hind' },
                { shipId: '10117', skinId: '3', displayName: 'Plain - Skin', folder: 'plain' },
            ];
            if (request === 1) return { '69902': 'ナポリ', '960003': 'ゴールデン・ハインド' };
            return { '69902': { background: 'bg', frame: 'frame', rarity: 'rarity', classIcon: 'class', factionIcon: 'faction' }, '960003': { background: 'bg2', frame: 'frame2', rarity: 'rarity2', classIcon: 'class2', factionIcon: 'faction2' } };
        } }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    await viewer.buildDockCatalog();
    const decorated = grid.children[0].children[0];
    assert.deepEqual(decorated.children.map(layer => layer.className), [
        'dock-layer-background', 'dock-card-portrait', 'dock-layer-frame', 'dock-layer-class', 'dock-layer-faction',
        'dock-card-name',
    ]);
    const missing = decorated.children[0];
    missing.onerror();
    assert.equal(decorated.children.includes(missing), false);
    assert.equal(decorated.children.some(layer => layer.className === 'dock-card-portrait'), true);
    assert.equal(decorated.children.some(layer => layer.className === 'dock-layer-rarity'), false);
    assert.equal(decorated.children.at(-1).textContent, 'ナポリ');
    assert.equal(decorated.children.at(-1).className, 'dock-card-name');
    assert.equal(grid.children[2].decorated, undefined);
});

test('HD portrait preview is limited to the two experimental skins and preserves card layers', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.classList = { add() {} }; this.hidden = false; }
        set src(value) { this._src = new URL(value, 'http://127.0.0.1:8000/viewer/').href; }
        get src() { return this._src; }
        appendChild(item) { item.parentNode = this; this.children.push(item); }
        append(...items) { items.forEach(item => this.appendChild(item)); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute() {}
        querySelectorAll(selector) {
            const matches = [];
            const visit = node => {
                for (const child of node.children) {
                    if (selector === '.dock-card-portrait[data-hd-src]' && child.className === 'dock-card-portrait' && child.dataset.hdSrc) matches.push(child);
                    visit(child);
                }
            };
            visit(this);
            return matches;
        }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    const comparisonButton = new Element('button');
    const catalogRows = [
        { shipId: '69902', skinId: '699022', displayName: 'Napoli - Lost White Bird', folder: 'nabulesi_3' },
        { shipId: '69902', skinId: '699021', displayName: 'Napoli - Dreamy Night', folder: 'napoli_dreamy_night' },
        { shipId: '960003', skinId: '9600032', displayName: 'Golden Hind - The Pale Phantom', folder: 'golden_hind_the_pale_phantom_s_smile' },
        { shipId: '10145', skinId: '101451', displayName: 'Allen M. Sumner - Charming Rabbit', folder: 'allen_m_sumner_charming_rabbit' },
    ];
    const values = new Map();
    const context = {
        window: { addEventListener() {}, DockCatalog, location: { search: '?dockPortraitAB=1' } },
        document: {
            getElementById: id => id === 'dockGrid' ? grid : id === 'dockSummary' ? summary : id === 'dockPortraitABToggle' ? comparisonButton : null,
            createElement: tag => new Element(tag),
        },
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
        fetch: async url => ({ ok: true, json: async () => {
            if (url.includes('dock-catalog')) return catalogRows;
            if (url.includes('dock-decorations')) return {
                '69902': { background: 'bg', frame: 'frame', classIcon: 'class', factionIcon: 'faction' },
                '960003': { background: 'bg2', frame: 'frame2', classIcon: 'class2', factionIcon: 'faction2' },
            };
            return {};
        } }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    Object.assign(viewer, { dockCatalog: [], hideDock() {}, loadCharacter() {} });
    await viewer.buildDockCatalog();
    const portraitForShip = id => grid.children.find(card => card.children[0].children.at(-1).textContent.startsWith(id === '69902' ? 'Napoli' : id === '960003' ? 'Golden Hind' : 'Allen')).children[0].children.find(layer => layer.className === 'dock-card-portrait');
    const napoli = portraitForShip('69902');
    const hind = portraitForShip('960003');
    const other = portraitForShip('10145');
    assert.equal(comparisonButton.hidden, false);
    comparisonButton.onclick();
    assert.equal(napoli.src, 'http://127.0.0.1:8000/viewer/assets/hd-portrait-prototype/napoli-hd.png');
    assert.equal(hind.src, 'http://127.0.0.1:8000/viewer/assets/hd-portrait-prototype/golden-hind-hd.png');
    napoli.onerror();
    assert.equal(napoli.src, 'http://127.0.0.1:8000/viewer/assets/nabulesi_3/icon.png');
    assert.equal(comparisonButton.textContent, 'Portrait comparison: HD (some originals)');
    for (const extension of ['webp', 'jpg', 'jpeg']) {
        napoli.onerror();
        assert.equal(napoli.src, 'http://127.0.0.1:8000/viewer/assets/nabulesi_3/icon.' + extension);
    }
    comparisonButton.onclick();
    assert.equal(napoli.src, 'http://127.0.0.1:8000/viewer/assets/nabulesi_3/icon.png');
    assert.equal(hind.src, 'http://127.0.0.1:8000/viewer/assets/golden_hind_the_pale_phantom_s_smile/icon.png');
    assert.equal(other.src, 'http://127.0.0.1:8000/viewer/assets/allen_m_sumner_charming_rabbit/icon.png');
    const napoliLayers = grid.children[0].children[0].children.map(layer => layer.className);
    assert.deepEqual(napoliLayers, ['dock-layer-background', 'dock-card-portrait', 'dock-layer-frame', 'dock-layer-class', 'dock-layer-faction', 'dock-card-name']);
});

test('viewer rarity badge maps verified metadata and hides without data', () => {
    const badge = { hidden: true, textContent: '' };
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: { getElementById: id => id === 'shipRarityBadge' ? badge : null },
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    viewer.dockShipMeta = { '1': { rarity: 6 }, '2': { rarity: 3 } };
    viewer.updateRarityBadge('1');
    assert.equal(badge.textContent, 'UR');
    assert.equal(badge.hidden, false);
    viewer.updateRarityBadge('2');
    assert.equal(badge.textContent, 'R');
    viewer.updateRarityBadge('missing');
    assert.equal(badge.textContent, '');
    assert.equal(badge.hidden, true);
});
