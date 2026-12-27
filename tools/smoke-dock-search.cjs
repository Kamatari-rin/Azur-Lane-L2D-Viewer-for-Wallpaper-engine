const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function main() {
    const target = process.argv[2] || pathToFileURL(path.resolve('index.html')).href;
    const output = 'reports/alr105/' + (target.startsWith('file:') ? 'file' : 'http');
    fs.mkdirSync(output, { recursive: true });
    const browser = await chromium.launch({
        executablePath: process.env.EDGE_EXECUTABLE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        args: ['--allow-file-access-from-files'],
    });
    try {
        const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5 });
        const errors = [];
        const requests = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => {
            if (/catalog.*json|dock-.*json|ships\.json/.test(request.url())) requests.push(request.url());
        });
        await page.addInitScript(() => {
            localStorage.setItem('favoriteSkins', '["other"]');
            localStorage.setItem('viewerDefaultSkin_10103', '101031');
            localStorage.setItem('dockPortrait_10103', '101031');
        });
        await page.goto(target, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.getElementById('dockMatchCount')?.textContent === '916 / 916');
        const input = page.locator('#dockSearch');
        const clear = page.locator('#dockSearchClear');
        const grid = page.locator('#dockGrid');
        const original = await grid.evaluateHandle(el => [...el.children]);
        await grid.evaluate(el => {
            window.searchMutations = new MutationObserver(records => window.imageChanges += records.length);
            window.imageChanges = 0;
            window.searchMutations.observe(el, { subtree: true, attributes: true, attributeFilter: ['src', 'srcset'] });
        });
        const settings = () => page.evaluate(() => {
            const { dockState, ...otherSettings } = localStorage;
            return otherSettings;
        });
        const saved = await settings();
        const initialRequests = requests.length;
        const query = async term => {
            await input.fill(term);
            const ids = await grid.evaluate(el => [...el.children].filter(c => !c.hidden).map(c => c.dataset.shipId));
            assert.equal(await page.locator('#dockMatchCount').textContent(), ids.length + ' / 916');
            return ids;
        };
        const capture = async name => {
            await page.evaluate(async () => {
                await document.fonts.ready;
                await Promise.all([...document.querySelectorAll('#dockGrid .dock-card:not([hidden]) img[src]')]
                    .filter(img => img.getBoundingClientRect().top < innerHeight)
                    .map(img => img.decode()));
            });
            await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled' });
        };
        // Exercise the real input against every local identity before yielding to layout.
        const coverage = await page.evaluate(metadata => {
            const viewer = window.viewerInstance;
            const input = document.getElementById('dockSearch');
            const cards = new Map([...document.querySelectorAll('#dockGrid .dock-card')].map(c => [c.dataset.shipId, c]));
            const checks = { jp: 0, en: 0, ships: 0, skins: 0, legacy: 0 };
            const check = (key, term, id) => {
                if (!term) throw Error('Missing ' + key + ' for ' + id);
                input.value = term;
                input.dispatchEvent(new Event('input'));
                if (cards.get(id).hidden) throw Error(key + ' ' + term + ' did not match ' + id);
                if (['ships', 'skins', 'legacy'].includes(key) && document.getElementById('dockMatchCount').textContent !== '1 / 916')
                    throw Error('Unexpected extra result for ' + term);
                checks[key]++;
            };
            for (const [id, card] of cards) {
                check('ships', id, id);
                check('jp', card.querySelector('.dock-card-name').textContent, id);
                if (metadata[id]?.en) check('en', metadata[id].en, id);
                const keys = new Set(metadata[id]?.skins || []);
                for (const skin of viewer.staticSkinCatalog.find(ship => ship.shipId === id)?.skins || []) keys.add(skin.skinId);
                for (const row of viewer.dockCatalog) if (row.shipId === id) keys.add(row.skinId);
                for (const model of viewer.spineCatalogSource.models) {
                    for (const row of model.jpSkins) if (row.shipId === id) {
                        keys.add(row.skinId);
                        if (row.legacyJP) check('legacy', row.legacyJP.skinId, id);
                    }
                }
                for (const key of keys) check('skins', key, id);
            }
            return checks;
        }, require('../src/viewer/dock-search-data.json'));
        console.log(coverage);
        assert.deepEqual(coverage, { jp: 916, en: 907, ships: 916, skins: 2542, legacy: 6 });
        for (const [term, id] of [
            ['ニュージャージー', '10517'], ['ﾆｭｰｼﾞｬ', '10517'], ['  Ｎew　JerSEy ', '10517'],
            ['wjer', '10517'], ['10517', '10517'], ['１０１０３０', '10103'], // Static
            ['699021', '69902'], ['202102', '20210'], // Live2D, Dynamic
            ['503011', '50301'], ['503012', '50301'], // DualForm
            ['102139', '10213'], ['900457', '20210'], ['クオン', '1030001'], ['9900011', '990001'],
        ]) assert.deepEqual(await query(term), [id], term);
        for (const term of ['900001', '900330', '101121', '1051', 'not-a-ship']) {
            assert.deepEqual(await query(term), []);
            assert.ok(await page.locator('#dockNoResults').isVisible());
        }
        await clear.click();
        assert.equal(await input.inputValue(), '');
        assert.equal(await page.locator('#dockGrid .dock-card:visible').count(), 916);
        assert.equal(requests.length, initialRequests);
        assert.equal(await page.evaluate(() => {
            window.searchMutations.disconnect();
            return window.imageChanges;
        }), 0, 'search must not reassign images');
        assert.deepEqual(await settings(), saved);
        await query('101030');
        await page.locator('#dockGrid .dock-card:visible').click();
        await page.waitForFunction(() => window.viewerInstance.currentUnifiedSkinId === '101031');
        await page.locator('#dockBackBtn').click();
        assert.equal(await input.inputValue(), '101030');
        assert.deepEqual(await settings(), saved);
        const meta = await query('META');
        assert.ok(meta.length > 40);
        for (const density of ['compact', 'medium', 'large']) {
            await page.click('[data-dock-density="' + density + '"]');
            assert.deepEqual(await query('META'), meta);
            await capture(density);
            const first = page.locator('#dockGrid .dock-card:visible').first();
            const width = (await first.boundingBox()).width;
            await query('699021');
            assert.ok(Math.abs((await first.boundingBox()).width - width) < 1);
            if (density === 'compact') await capture('skin-id');
            await query('META');
        }
        const dock = page.locator('#dockView');
        await dock.evaluate(el => el.scrollTop = 500);
        const visible = page.locator('#dockGrid .dock-card:visible').nth(12);
        await visible.scrollIntoViewIfNeeded();
        const top = await dock.evaluate(el => el.scrollTop);
        assert.ok(top > 0);
        await visible.click();
        await page.locator('#dockBackBtn').click();
        assert.equal(await input.inputValue(), 'META');
        assert.ok(Math.abs(await dock.evaluate(el => el.scrollTop) - top) < 1);
        assert.deepEqual(await settings(), { ...saved, dockDensity: 'large' });
        await clear.click();
        assert.ok(await grid.evaluate((el, cards) => cards.length === el.childElementCount &&
            cards.every((c, i) => c === el.children[i] && !c.hidden), original));
        for (const width of [620, 390, 320]) {
            await page.setViewportSize({ width, height: 800 });
            for (const density of ['compact', 'medium', 'large']) {
                await page.click('[data-dock-density="' + density + '"]');
                assert.ok((await query('ナポリ')).includes('69902'));
                assert.ok(await dock.evaluate(el => el.scrollWidth <= el.clientWidth));
            }
            await capture('jp-' + width);
        }
        await query('no such ship');
        await capture('empty');
        assert.deepEqual(errors, []);
        console.log(output, 'passed', meta.length, 'META results');
    } finally {
        await browser.close();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
