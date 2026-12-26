const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const facts = require('../src/viewer/dock-facets.json');
const names = require('../src/viewer/dock-search-data.json');

async function main() {
    const url = process.argv[2] || pathToFileURL(path.resolve('index.html')).href;
    const out = 'reports/alr106/' + new URL(url).protocol.slice(0, -1);
    fs.mkdirSync(out, { recursive: true });
    const browser = await chromium.launch({
        executablePath: process.env.EDGE_EXECUTABLE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        args: ['--allow-file-access-from-files'],
    });
    try {
        const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5 });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.addInitScript(() => {
            localStorage.setItem('favoriteSkins', JSON.stringify(['napoli_dreamy_night']));
            localStorage.setItem('viewerDefaultSkin_10103', '101031');
            localStorage.setItem('dockPortrait_10103', '101031');
        });
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.getElementById('dockMatchCount')?.textContent === '916 / 916');
        const grid = page.locator('#dockGrid');
        const cards = await grid.evaluateHandle(el => [...el.children]);
        const ids = () => grid.evaluate(el => [...el.children].filter(c => !c.hidden).map(c => c.dataset.shipId));
        const original = await ids();
        assert.equal(original.length, 916);
        assert.ok(original.every(id => facts[id] && !['900330', '900001'].includes(id)));
        const settings = () => page.evaluate(() => ({ ...localStorage }));
        const saved = await settings();
        const pick = (key, value) => page.click('[data-facet="' + key + '"][data-value="' + value + '"]');
        const reset = () => page.click('#dockReset');
        const sort = value => page.selectOption('#dockSort', value);
        const toggle = () => page.click('#dockFiltersToggle');
        const capture = async name => {
            await page.mouse.move(0, 0);
            await page.evaluate(async () => {
                document.getElementById('dockView').scrollTop = 0;
                await document.fonts.ready;
                await Promise.all([...document.querySelectorAll('#dockGrid .dock-card:not([hidden]) img[src]')]
                    .filter(img => img.getBoundingClientRect().top < innerHeight)
                    .map(img => img.decode()));
            });
            await page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });
        };
        await grid.evaluate(el => {
            window.changes = 0;
            new MutationObserver(list => window.changes += list.length)
                .observe(el, { subtree: true, attributes: true, attributeFilter: ['src', 'srcset'] });
        });
        await toggle();
        await pick('category', 'Research');
        await pick('rarity', '6');
        assert.equal((await ids()).length, 15);
        await pick('rarity', '5');
        assert.equal((await ids()).length, 47);
        await sort('rarity');
        await page.click('#dockDirection');
        assert.deepEqual(await ids(), original.filter(id => facts[id].category === 'Research')
            .sort((a, b) => facts[b].rarity - facts[a].rarity));
        await capture('research');
        await pick('faction', '6');
        await pick('hull', '3');
        await page.fill('#dockSearch', '699021');
        assert.deepEqual(await ids(), ['69902']);
        assert.equal(await page.locator('#dockFiltersToggle').textContent(), 'Filters (5)');
        await page.locator('#dockChips button').first().click();
        assert.equal(await page.locator('#dockChips button').count(), 4);
        await reset();
        assert.deepEqual(await ids(), original);
        assert.equal(await page.inputValue('#dockSearch'), '');
        assert.equal(await page.inputValue('#dockSort'), 'default');
        assert.equal(await page.getAttribute('#dockDirection', 'aria-pressed'), 'false');
        for (const [key, val, expected] of [
            ['category', 'Collaboration', 93], ['category', 'Ordinary', 704], ['category', 'Special', 3],
            ['rarity', 'Unknown', 3], ['faction', 'Unknown', 3], ['hull', 'Unknown', 3],
            ['types', 'DualForm', 7], ['types', 'Dynamic', 179], ['types', 'Live2D', 175], ['types', 'Static', 885],
            ['local', 'DualForm', 7], ['local', 'Live2D', 172], ['local', 'Dynamic', 173],
        ]) {
            await pick(key, val);
            assert.equal((await ids()).length, expected, key + ' ' + val);
            await reset();
        }
        await pick('types', 'Live2D');
        await pick('local', 'None');
        assert.ok((await ids()).includes('31702'));
        await reset();
        await pick('favorite', 'Yes');
        assert.deepEqual(await ids(), ['69902']);
        await pick('preferred', 'Yes');
        assert.deepEqual(await ids(), []);
        assert.ok(await page.isVisible('#dockNoResults'));
        await pick('favorite', 'Yes');
        assert.deepEqual(await ids(), ['10103']);
        await reset();
        for (const key of ['rarity', 'hull', 'faction', 'en']) {
            await sort(key);
            const missing = id => key === 'en' ? !names[id]?.en : !facts[id][key];
            const tail = original.filter(missing);
            assert.deepEqual((await ids()).slice(-tail.length), tail);
            await page.click('#dockDirection');
            assert.deepEqual((await ids()).slice(-tail.length), tail);
            await page.click('#dockDirection');
        }
        await sort('jp');
        await sort('count');
        await pick('category', 'META');
        await page.fill('#dockSearch', 'meta');
        await sort('id');
        await page.click('#dockDirection');
        const result = await ids();
        assert.equal(result.length, 69);
        assert.deepEqual(result, result.slice().sort((a, b) => Number(b) - Number(a)));
        await toggle();
        assert.deepEqual(await settings(), saved);
        assert.equal(await page.evaluate(() => window.changes), 0);
        const density = value => page.click('[data-dock-density="' + value + '"]');
        for (const value of ['compact', 'medium', 'large']) {
            await density(value);
            await capture(value);
            assert.deepEqual(await ids(), result);
        }
        const dock = page.locator('#dockView');
        const target = page.locator('#dockGrid .dock-card:visible').nth(30);
        await target.scrollIntoViewIfNeeded();
        const top = await dock.evaluate(el => el.scrollTop);
        assert.ok(top > 0);
        await target.click();
        await page.click('#dockBackBtn');
        assert.ok(Math.abs(await dock.evaluate(el => el.scrollTop) - top) < 1);
        assert.deepEqual(await ids(), result);
        assert.equal(await page.inputValue('#dockSearch'), 'meta');
        assert.equal(await page.inputValue('#dockSort'), 'id');
        assert.deepEqual(await settings(), { ...saved, dockDensity: 'large' });
        await reset();
        assert.ok(await grid.evaluate((el, nodes) => nodes.every((node, i) => el.children[i] === node), cards));
        await toggle();
        await pick('category', 'Research');
        for (const width of [620, 390, 320]) {
            await page.setViewportSize({ width, height: 800 });
            for (const value of ['compact', 'medium', 'large']) {
                await density(value);
                assert.ok(await dock.evaluate(el => el.scrollWidth <= el.clientWidth));
                assert.equal((await ids()).length, 47);
            }
            await capture('narrow-' + width);
        }
        assert.deepEqual(errors, []);
        console.log(out, 'passed');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
