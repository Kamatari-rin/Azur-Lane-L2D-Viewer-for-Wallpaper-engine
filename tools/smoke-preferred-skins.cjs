const assert = require('node:assert/strict');

module.exports = async function smokePreferredSkins(page) {
    const card = id => page.locator('#dockGrid .dock-card[data-ship-id="' + id + '"]');
    const portrait = id => card(id).locator('.dock-card-portrait');
    const star = skin => page.locator('.viewer-skin-choice[data-skin-id="' + skin + '"] + button');
    const back = () => page.locator('#dockBackBtn').click();
    async function open(id, expected) {
        await card(id).click();
        await page.waitForFunction(([ship, skin]) => {
            const v = window.viewerInstance;
            return v.currentViewerShipId === ship && v.currentUnifiedSkinId === skin &&
                document.querySelector('.viewer-skin-choice[aria-current="true"]')?.dataset.skinId === skin;
        }, [id, expected], { timeout: 6000 });
    }
    async function toggle(id, skin, selected) {
        if (await page.locator('#skinRailContent').isHidden()) await page.locator('#skinRailToggle').click();
        await star(skin).click({ timeout: 5000 });
        assert.equal(await star(skin).getAttribute('aria-pressed'), String(selected));
        assert.deepEqual(await page.evaluate(id => ['viewerDefaultSkin_', 'dockPortrait_']
            .map(key => localStorage.getItem(key + id)), id), selected ? [skin, skin] : [null, null]);
        if (selected) assert.equal(await portrait(id).getAttribute('data-skin-id'), skin);
    }
    await card('10156').waitFor();
    await portrait('10156').evaluate(async img => {
        img.loading = 'eager';
        await img.decode();
        if (img.dataset.skinId !== '101560' || img.naturalWidth !== 216 || img.naturalHeight !== 288)
            throw Error('Unexpected base portrait');
    });
    assert.equal(await page.locator('#dockGrid .dock-card').count(), 918);
    for (const old of ['900392', '900422', '900436', '900351', '900457', '900434'])
        assert.equal(await card(old).count(), 0);
    const cases = [
        ['10156', '101560', '101561'], ['20210', '202100', '202102'],
        ['40407', '404070', '404071'], ['30409', '304090', '304091'],
        ['20238', '202380', '202382'], ['10517', '105170', '105170'],
    ];
    for (const [id, original, chosen] of cases) {
        await open(id, original);
        await toggle(id, chosen, true);
        if (chosen === '202382') assert.equal(await portrait(id).getAttribute('src'), null);
        await back();
        await open(id, chosen);
        if (chosen === '404071') await page.waitForFunction(() => window.viewerInstance._nagamiTicker);
        await back();
    }
    await page.reload();
    for (const [id, original, chosen] of cases) {
        assert.equal(await portrait(id).getAttribute('data-skin-id'), chosen);
        await open(id, chosen);
        if (chosen === '404071') await page.waitForFunction(() => window.viewerInstance._nagamiTicker);
        await toggle(id, chosen, false);
        await back();
        await open(id, original);
        await back();
    }
    await page.reload();
    await open('10156', '101560');
    await toggle('10156', '101561', true);
    await back();
    await page.reload();
    await open('10156', '101561');

    // Isolated pre-upgrade profile. All changes to preferences under test use real UI clicks.
    const legacy = await page.context().browser().newPage();
    try {
        await legacy.addInitScript(() => {
            if (localStorage.getItem('fixture')) return;
            Object.entries({
                fixture: '1', viewerDefaultSkin_10156: '404071', dockPortrait_10156: '101561',
                viewerDefaultSkin_30409: '304092', dockPortrait_30409: '304090',
                viewerDefaultSkin_20238: 'stale', dockPortrait_20238: 'stale',
                viewerDefaultSkin_900457: '900457', spineAnimationEnabled_900457: 'false',
                favoriteSkins: '["other"]',
            }).forEach(([key, value]) => localStorage.setItem(key, value));
        });
        await legacy.goto(page.url());
        page = legacy;
        for (const [id, expected] of [['10156', '101561'], ['30409', '304091'],
            ['20238', '202380'], ['20210', '202102']]) {
            assert.equal(await portrait(id).getAttribute('data-skin-id'), expected);
            await open(id, expected);
            if (id === '20210') await toggle(id, expected, false);
            await back();
        }
        await page.reload();
        await open('20210', '202100');
        assert.deepEqual(await page.evaluate(() => ['favoriteSkins', 'spineAnimationEnabled_202102',
            'viewerDefaultSkin_900457'].map(k => localStorage.getItem(k))), ['["other"]', 'false', '900457']);
    } finally {
        await legacy.close();
    }
};
