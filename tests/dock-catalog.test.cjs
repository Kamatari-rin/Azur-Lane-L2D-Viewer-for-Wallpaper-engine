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
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this, name); }
        classListAdd(name) { this.className += ' ' + name; }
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
        fetch: async url => ({ ok: true, json: async () => url.includes('dock-catalog-full') ? [] : catalog }),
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

test('static full-catalog ships render offline cards and do not load a Live2D model', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.classList = { add: name => { this.className += ' ' + name; } }; }
        appendChild(item) { item.parentNode = this; this.children.push(item); }
        append(...items) { items.forEach(item => this.appendChild(item)); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    const controls = { querySelectorAll: () => [] };
    const values = new Map();
    const installed = [{ shipId: '1', skinId: '11', displayName: 'Ship - Skin', folder: 'ship' }];
    const full = [
        { shipId: '1', modelAvailable: true, displayName: 'Stale installed flag', portraitPath: 'assets/dock-full/portraits/1.png' },
        { shipId: '2', modelAvailable: false, displayName: '静的な艦', portraitPath: 'assets/dock-full/portraits/2.png' },
        { shipId: '3', modelAvailable: true, displayName: 'Stale static row', portraitPath: 'assets/dock-full/portraits/3.png' },
    ];
    const context = {
        window: { addEventListener() {}, DockCatalog, location: { search: '' } },
        document: {
            getElementById: id => ({ dockGrid: grid, dockSummary: summary, dockView: { dataset: {} }, dockDensityControls: controls }[id] || null),
            createElement: tag => new Element(tag),
        },
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
        fetch: async url => ({ ok: true, json: async () => url.includes('static-skin-catalog') ? { ships: [{ shipId: '1', name: '既存艦', skins: [] }, { shipId: '2', name: '静的な艦', skins: [{ skinId: '20', name: '通常', imagePath: 'assets/static.png', voices: [{ key: 'main_1', text: '声', audioPath: 'assets/voice.ogg' }] }] }] } : url.includes('dock-catalog-full') ? full : url.includes('dock-catalog') ? installed : url.includes('dock-full-names') ? { '2': '静的な艦' } : url.includes('dock-full-decorations') ? { '2': { background: 'assets/bg.png', frame: 'assets/frame.png', classIcon: 'assets/class.png', factionIcon: 'assets/faction.png', rarity: 'assets/rarity.png' }, '3': { frame: 'assets/frame3.png' } } : {} }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const calls = [];
    Object.assign(viewer, { dockCatalog: [], hideDock() { calls.push('hide'); }, loadCharacter(folder) { calls.push(folder); }, openStaticSkinViewer(id) { calls.push('viewer:' + id); } });
    await viewer.buildDockCatalog();
    assert.equal(grid.children.length, 3);
    const liveCard = grid.children[0];
    const liveButton = liveCard.children[0].children.find(child => child.className === 'dock-card-skins');
    liveCard.listeners.keydown({ target: liveButton, key: 'Enter', preventDefault() {} });
    liveCard.listeners.keydown({ target: liveButton, key: ' ', preventDefault() {} });
    assert.deepEqual(calls, []);
    liveButton.listeners.click({ stopPropagation() {} });
    assert.deepEqual(calls, ['viewer:1']);
    liveCard.listeners.keydown({ target: liveCard, key: 'Enter', preventDefault() {} });
    assert.deepEqual(calls, ['viewer:1', 'hide', 'ship']);
    calls.length = 0;
    const staticCard = grid.children[1];
    assert.equal(staticCard.role, 'group');
    assert.equal(staticCard.className, 'dock-card dock-card-static dock-card-decorated');
    assert.equal(staticCard.children[0].children[0].loading, 'lazy');
    assert.deepEqual(staticCard.children[0].children.map(child => child.className), [
        'dock-layer-background', 'dock-card-portrait', 'dock-layer-frame', 'dock-layer-class', 'dock-layer-faction',
        'dock-card-name', 'dock-card-skins',
    ]);
    assert.equal(staticCard.children[0].children.find(child => child.className === 'dock-card-name').textContent, '静的な艦');
    assert.equal(staticCard.children[0].children.some(child => child.className === 'dock-card-model-status'), false);
    assert.equal(staticCard.children[0].children.some(child => child.className === 'dock-layer-rarity'), false);
    assert.equal(grid.children[2].className, 'dock-card dock-card-static dock-card-decorated');
    staticCard.listeners.click();
    assert.deepEqual(calls, ['viewer:2']);
    assert.equal(summary.textContent, '3 JP ships · 1 local Live2D skins');
});

test('full JP Dock renders when installed Live2D catalog is empty', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.classList = { add(name) { this.owner.className += ' ' + name; } }; this.classList.owner = this; }
        appendChild(item) { item.parentNode = this; this.children.push(item); }
        append(...items) { items.forEach(item => this.appendChild(item)); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    const values = new Map();
    const context = {
        window: { addEventListener() {}, DockCatalog, location: { search: '' } },
        document: { getElementById: id => ({ dockGrid: grid, dockSummary: summary, dockView: { dataset: {} }, dockDensityControls: { querySelectorAll: () => [] } }[id] || null), createElement: tag => new Element(tag) },
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
        fetch: async url => ({ ok: true, json: async () => url.includes('dock-catalog-full') ? [{ shipId: '9', displayName: '静的艦', modelAvailable: true, portraitPath: 'assets/static.png' }] : url.includes('dock-catalog') ? [] : {} }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const calls = [];
    Object.assign(viewer, { dockCatalog: [], loadCharacter: folder => calls.push(folder) });
    await viewer.buildDockCatalog();
    assert.equal(grid.children.length, 1);
    assert.equal(grid.children[0].className, 'dock-card dock-card-static');
    assert.equal(calls.length, 0);
    assert.equal(summary.textContent, '1 JP ships · 0 local Live2D skins');
});

test('static skin viewer switches images, verifies local voices, and stops playback on close', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.listeners = {}; this.value = ''; this.hidden = false; }
        appendChild(item) { this.children.push(item); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        removeAttribute(name) { delete this[name]; }
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this, name); }
        pause() { this.paused = true; }
        load() { this.loaded = true; }
        play() { this.played = true; return Promise.resolve(); }
    }
    const elements = Object.fromEntries(['staticSkinViewer', 'dockView', 'staticSkinTitle', 'staticSkinImage', 'staticSkinImageStatus', 'staticSkinSelect', 'staticSkinVoiceList', 'staticSkinVoiceStatus', 'staticSkinAudio'].map(id => [id, new Element(id)]));
    const values = new Map();
    const context = {
        window: { addEventListener() {}, DockCatalog, location: { search: '' } },
        document: { getElementById: id => elements[id] || null, createElement: tag => new Element(tag) },
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
        fetch: async () => ({ ok: true, headers: { get: () => '10' } }),
        AbortController,
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    viewer.staticSkinCatalog = [{ shipId: '7', name: '試験艦', skins: [
        { skinId: '71', name: '通常', imagePath: 'assets/static-skins/images/static.png', imageAvailable: true, kind: 'static', voices: [{ key: 'main_1', text: '日本語の台詞', audioPath: 'assets/static-skins/audio/voices/cue.ogg', available: true }] },
        { skinId: '72', name: '別衣装', imagePath: 'assets/static-skins/images/second.png', imageAvailable: true, kind: 'static', voices: [{ key: 'detail', text: '二番目', audioPath: 'assets/static-skins/audio/detail.ogg', available: true }] },
        { skinId: '73', name: '画像なし', imagePath: '', imageAvailable: false, kind: 'static', voices: [{ key: 'missing', audioPath: 'assets/static-skins/audio/missing.ogg' }] },
    ] }];
    assert.equal(viewer.openStaticSkinViewer('7'), true);
    assert.equal(elements.dockView.hidden, true);
    assert.equal(elements.staticSkinViewer.hidden, false);
    assert.equal(elements.staticSkinTitle.textContent, '試験艦');
    assert.equal(elements.staticSkinImage.src, './assets/static-skins/images/static.png');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements.staticSkinVoiceList.children.length, 1);
    elements.staticSkinVoiceList.children[0].listeners.click();
    assert.equal(elements.staticSkinAudio.src, './assets/static-skins/audio/voices/cue.ogg');
    assert.equal(elements.staticSkinAudio.played, true);
    elements.staticSkinSelect.value = '72';
    elements.staticSkinSelect.onchange();
    assert.equal(elements.staticSkinAudio.paused, true);
    assert.equal(elements.staticSkinAudio.hasAttribute('src'), false);
    assert.equal(values.get('staticSkin_7'), '72');
    assert.equal(elements.staticSkinImage.src, './assets/static-skins/images/second.png');
    await new Promise(resolve => setImmediate(resolve));
    elements.staticSkinAudio.paused = false;
    viewer.staticSkinCatalog.push({ shipId: '8', name: '別の艦', skins: [{ skinId: '81', name: '標準', imagePath: 'assets/static-skins/images/other.png', imageAvailable: true, voices: [] }] });
    viewer.openStaticSkinViewer('8');
    assert.equal(elements.staticSkinAudio.paused, true);
    assert.equal(elements.staticSkinAudio.hasAttribute('src'), false);
    elements.staticSkinAudio.paused = false;
    viewer.buildDockCatalog = async () => {};
    viewer.showDock();
    assert.equal(elements.staticSkinAudio.paused, true);
    assert.equal(elements.staticSkinAudio.hasAttribute('src'), false);
    viewer.openStaticSkinViewer('7');
    await new Promise(resolve => setImmediate(resolve));
    elements.staticSkinVoiceList.children[0].listeners.click();
    elements.staticSkinAudio.onerror();
    assert.equal(elements.staticSkinVoiceStatus.textContent, 'Cannot play this local voice. Check the audio file and browser permissions.');
    assert.equal(elements.staticSkinVoiceList.children[0].disabled, true);
    viewer.closeStaticSkinViewer();
    assert.equal(elements.staticSkinViewer.hidden, true);
    assert.equal(elements.staticSkinAudio.paused, true);
    elements.staticSkinSelect.value = '73';
    elements.staticSkinSelect.onchange();
    assert.equal(elements.staticSkinImage.hidden, true);
    assert.equal(elements.staticSkinImageStatus.hidden, false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements.staticSkinVoiceList.children.length, 0);
    assert.match(elements.staticSkinVoiceStatus.textContent, /No confirmed local/);
});

test('Dock density defaults to Compact and persists the selected mode', async () => {
    const dockView = { dataset: {} };
    const buttons = ['large', 'medium', 'compact'].map(density => ({
        dataset: { dockDensity: density },
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
    }));
    const controls = { querySelectorAll: () => buttons };
    const grid = { replaceChildren() {} };
    const values = new Map();
    const localStorage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
    };
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: { getElementById: id => ({ dockView, dockDensityControls: controls, dockGrid: grid }[id] || null) },
        localStorage,
        fetch: async () => ({ ok: true, json: async () => [] }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    await viewer.buildDockCatalog();
    assert.equal(dockView.dataset.density, 'compact');
    assert.equal(values.get('dockDensity'), 'compact');
    assert.equal(buttons[2].attributes['aria-pressed'], 'true');
    buttons[1].onclick();
    assert.equal(dockView.dataset.density, 'medium');
    assert.equal(values.get('dockDensity'), 'medium');
    assert.equal(buttons[1].attributes['aria-pressed'], 'true');
    await viewer.buildDockCatalog();
    assert.equal(dockView.dataset.density, 'medium');
    assert.equal(viewer.setDockDensity('unknown'), 'compact');
});

test('Dock CSS caps target columns and keeps narrow viewports adaptive', () => {
    const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
    const gridRule = html.match(/\.dock-grid\s*\{([^}]*)\}/);
    assert.ok(gridRule, 'Dock grid CSS rule exists');
    assert.match(gridRule[1], /repeat\(auto-fit,/);
    assert.match(gridRule[1], /max-width:\s*var\(--dock-grid-max/);
    assert.match(html, /\.dock-card\s*\{[^}]*container-type:\s*inline-size/);
    assert.match(html, /font-size:\s*clamp\(10px,\s*7cqw,\s*15px\)/);
    const densityValues = {};
    for (const density of ['large', 'medium', 'compact']) {
        const rule = html.match(new RegExp(`#dockView\\[data-density="${density}"\\]\\s*\\{([^}]*)\\}`));
        assert.ok(rule, `${density} CSS density rule exists`);
        const minimum = rule[1].match(/--dock-card-min:\s*(\d+)px/);
        const maximum = rule[1].match(/--dock-grid-max:\s*(\d+)px/);
        assert.ok(minimum && maximum, `${density} defines card and grid widths`);
        densityValues[density] = { minimum: Number(minimum[1]), maximum: Number(maximum[1]) };
    }
    const gapAt = width => Math.max(6, Math.min(width * 0.0035, 10));
    const columnsAt = (width, density, viewportWidth) => {
        const gap = gapAt(viewportWidth);
        return Math.floor((width + gap) / (density.minimum + gap));
    };
    for (const [density, columns] of [['large', 6], ['medium', 8], ['compact', 10]]) {
        assert.equal(columnsAt(densityValues[density].maximum, densityValues[density], 2560), columns);
    }
    assert.ok(columnsAt(densityValues.compact.maximum, densityValues.compact, 2560) <= 10, 'Compact cannot exceed ten columns at the target viewport');
    assert.equal(columnsAt(1366 - 20, densityValues.compact, 1366), 8, 'Compact reduces to eight columns at a 1366px viewport');
    assert.ok(densityValues.compact.maximum < 2560, 'Compact grid remains centered within a bounded width');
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
