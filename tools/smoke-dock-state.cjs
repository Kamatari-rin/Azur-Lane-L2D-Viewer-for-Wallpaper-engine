const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch, stop } = require('./smoke-user-profile.cjs');

const wide = { viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5 };
const api = '**/api/viewer-profile';
const ready = page => page.waitForFunction(() => !document.getElementById('dockSearch').disabled);
const status = (page, value) => page.waitForFunction(text =>
    document.getElementById('profileStatus').textContent.includes(text), value);
const density = (page, name) => page.click('[data-dock-density="' + name + '"]');
const panelOpen = page => page.getAttribute('#dockFiltersToggle', 'aria-expanded');
const getPosition = page => page.evaluate(() => {
    const dock = document.getElementById('dockView');
    const card = [...document.querySelectorAll('#dockGrid .dock-card:not([hidden])')].find(el => {
        const rect = el.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < dock.clientHeight;
    });
    return { top: dock.scrollTop, shipId: card?.dataset.shipId,
        offset: Math.round(card?.getBoundingClientRect().top || 0) };
});

async function main() {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dock-state-smoke-'));
    const file = path.join(directory, 'profile.json');
    const read = async () => JSON.parse(await fs.readFile(file, 'utf8'));
    const old = {
        schemaVersion: 1, revision: randomUUID().replaceAll('-', ''), legacyImportBlocked: false,
        preferences: { favoriteSkins: '["napoli_dreamy_night"]', viewerDefaultSkin_10103: '101031', voiceVolume: '0.42' },
    };
    const persistFixture = profile => fs.writeFile(file, JSON.stringify(profile));
    let browser, launcher;
    const errors = [];
    async function open(url, context = wide) {
        const page = await browser.newPage(context);
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(() => {
            const observer = new MutationObserver(() => {
                const grid = document.getElementById('dockGrid');
                if (!grid?.children.length) return;
                window.firstDockPaint = [...grid.children].filter(card => !card.hidden).length;
                observer.disconnect();
            });
            observer.observe(document, { childList: true, subtree: true });
        });
        await page.goto(url);
        await ready(page);
        return page;
    }
    const saved = page => status(page, 'Local profile · saved');
    const query = page => page.inputValue('#dockSearch');

    try {
        await persistFixture(old);
        browser = await chromium.launch({ channel: 'msedge', args: ['--allow-file-access-from-files'] });
        launcher = await launch(directory);
        const first = await open(launcher.url);
        assert.equal(await first.getAttribute('#dockView', 'data-density'), 'compact');
        assert.equal(await first.locator('#dockMatchCount').textContent(), '916 / 916');
        assert.deepEqual(await read(), old);

        await first.click('#dockFiltersToggle');
        for (const facet of ['rarity', 'category', 'faction', 'hull', 'types', 'local', 'favorite', 'preferred']) {
            await first.locator('[data-facet="' + facet + '"]').first().click();
        }
        await first.selectOption('#dockSort', 'id');
        await first.click('#dockDirection');
        await saved(first);
        let writes = 0;
        first.on('request', request => {
            if (request.url().endsWith('/api/viewer-profile') && request.postDataJSON()?.operation === 'save') writes++;
        });
        await first.locator('#dockSearch').evaluate(input => {
            for (const value of ['m', 'me', 'met', 'META']) {
                input.value = value;
                input.dispatchEvent(new Event('input'));
            }
        });
        await first.waitForFunction(() => document.getElementById('profileStatus').textContent.includes('saving'));
        await saved(first);
        assert.equal(writes, 1);
        assert.equal(Object.keys(JSON.parse((await read()).preferences.dockState).filters).length, 8);
        const filtered = await first.locator('#dockGrid .dock-card:visible').count();
        await first.reload();
        await ready(first);
        assert.equal(await first.evaluate(() => window.firstDockPaint), filtered);
        assert.equal(await query(first), 'META');
        assert.equal(await panelOpen(first), 'true');
        assert.equal(await first.locator('#dockChips button').count(), 8);
        await first.click('#dockSearchClear');
        assert.equal(await first.locator('#dockChips button').count(), 8);
        await first.fill('#dockSearch', 'META');
        await first.click('#dockResetFilters');
        assert.equal(await query(first), 'META');
        assert.equal(await first.inputValue('#dockSort'), 'id');
        assert.equal(await first.getAttribute('#dockDirection', 'aria-pressed'), 'true');
        assert.equal(await panelOpen(first), 'true');
        await first.click('[data-facet="category"][data-value="META"]');
        await first.click('#dockFiltersToggle');

        for (const name of ['compact', 'medium', 'large']) {
            await density(first, name);
            assert.equal(await first.getAttribute('#dockView', 'data-density'), name);
        }
        await saved(first);
        writes = 0;
        await first.locator('#dockView').evaluate(dock => {
            for (let y = 100; y <= 900; y += 50) {
                dock.scrollTop = y;
                dock.dispatchEvent(new Event('scroll'));
            }
        });
        await first.waitForFunction(() => document.getElementById('profileStatus').textContent.includes('saving'));
        await saved(first);
        assert.equal(writes, 1);
        const anchor = await getPosition(first);
        assert.ok(anchor.top > 0);
        const expected = JSON.parse((await read()).preferences.dockState);
        assert.equal(expected.anchor.shipId, anchor.shipId);
        await first.reload();
        await ready(first);
        const afterReload = await getPosition(first);
        assert.equal(afterReload.shipId, anchor.shipId);
        assert.ok(Math.abs(afterReload.top - anchor.top) <= 1);
        assert.ok(Math.abs(afterReload.offset - anchor.offset) <= 1);

        const card = first.locator('.dock-card[data-ship-id="' + anchor.shipId + '"]');
        await card.evaluate(element => element.click());
        await first.click('#dockBackBtn');
        assert.equal((await getPosition(first)).shipId, anchor.shipId);
        assert.equal(await query(first), 'META');
        await first.close();

        const previousUrl = launcher.url;
        await stop(launcher);
        launcher = await launch(directory);
        assert.notEqual(launcher.url, previousUrl);
        const narrow = await open(launcher.url, { viewport: { width: 390, height: 800 }, deviceScaleFactor: 1.5 });
        assert.equal((await getPosition(narrow)).shipId, anchor.shipId);
        assert.equal(await query(narrow), 'META');
        assert.equal(await narrow.getAttribute('#dockView', 'data-density'), 'large');
        for (const width of [620, 390, 320]) {
            await narrow.setViewportSize({ width, height: 800 });
            for (const name of ['compact', 'medium', 'large']) {
                // Narrow toolbars may scroll off-screen. Keep the synthetic click at the current position.
                await narrow.locator('[data-dock-density="' + name + '"]').evaluate(button => button.click());
                assert.equal(await narrow.getAttribute('#dockView', 'data-density'), name);
                assert.ok(await narrow.locator('#dockView').evaluate(dock => dock.scrollWidth <= dock.clientWidth));
            }
        }
        await saved(narrow);
        const stale = await open(launcher.url);
        await narrow.locator('#dockReset').evaluate(button => button.click());
        await saved(narrow);
        assert.equal(await query(narrow), '');
        assert.equal(await panelOpen(narrow), 'false');
        assert.equal((await getPosition(narrow)).top, 0);
        const reset = (await read()).preferences;
        assert.equal(reset.dockState, null);
        assert.equal(reset.dockDensity, null);
        for (const [key, val] of Object.entries(old.preferences)) assert.equal(reset[key], val);

        await stale.locator('#dockSearch').evaluate(input => {
            input.value = 'Napoli';
            input.dispatchEvent(new Event('input'));
        });
        await status(stale, 'Profile changed elsewhere');
        assert.match(await stale.locator('#dockProfileStatus').textContent(), /changed elsewhere/);
        assert.deepEqual((await read()).preferences, reset);
        await stale.close();
        await narrow.close();

        const blocked = await browser.newPage(wide);
        await blocked.route(api, route => route.fulfill({ status: 503 }));
        await blocked.goto(launcher.url);
        await blocked.locator('#profileUnavailable[open]').waitFor();
        assert.equal(await blocked.evaluate(() => !!window.viewerInstance), false);
        await blocked.unroute(api);
        await blocked.click('#profileOpenRetry');
        await ready(blocked);
        assert.equal(await query(blocked), '');
        await blocked.close();

        await stop(launcher);
        await persistFixture({ ...old, preferences: {
            ...old.preferences, dockState: JSON.stringify({ ...expected, sort: 'retired',
                filters: { category: ['META', 'Unavailable'], outdated: ['A'] }, panelOpen: true,
                anchor: { shipId: '00000', offset: -40 },
            }),
        } });
        launcher = await launch(directory);
        const obsolete = await open(launcher.url);
        assert.equal(await obsolete.inputValue('#dockSort'), 'default');
        assert.equal(await obsolete.getAttribute('#dockDirection', 'aria-pressed'), 'false');
        assert.equal(await obsolete.locator('#dockChips button').count(), 1);
        assert.match(await obsolete.locator('#dockFilters').textContent(), /saved filters are unavailable/);
        assert.equal((await getPosition(obsolete)).top, 0);
        await obsolete.selectOption('#dockSort', 'en');
        await saved(obsolete);
        assert.deepEqual(JSON.parse((await read()).preferences.dockState).filters,
            { category: ['Unavailable', 'META'], outdated: ['A'] });
        await obsolete.close();

        const direct = await open(pathToFileURL(path.resolve('index.html')).href);
        await direct.fill('#dockSearch', '699021');
        await direct.waitForFunction(() => JSON.parse(localStorage.getItem('dockState') || '{}').text === '699021');
        await direct.reload();
        await ready(direct);
        assert.equal(await direct.evaluate(() => window.firstDockPaint), 1);
        assert.equal(await query(direct), '699021');
        assert.deepEqual(errors, []);
        console.log('Dock state smoke passed on loopback and file: reload, launcher restart, filters, resets, anchor, stale values and conflicts.');
    } finally {
        if (browser) await browser.close();
        await stop(launcher);
        await fs.rm(directory, { recursive: true, force: true });
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
