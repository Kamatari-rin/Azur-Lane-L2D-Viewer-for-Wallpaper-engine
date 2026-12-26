const assert = require('node:assert/strict');

async function returnDuringMotion(page) {
    await page.waitForFunction(() => window.viewerInstance._nagamiTicker);
    await page.waitForTimeout(600); // Let the scheduled login start first.
    await page.evaluate(async () => {
        const viewer = window.viewerInstance;
        const model = viewer.model;
        const motion = model.motion.bind(model);
        let release, ready;
        const gate = new Promise(resolve => { release = resolve; });
        const entered = new Promise(resolve => { ready = resolve; });
        model.motion = async (...args) => {
            const ok = await motion(...args);
            ready(ok);
            await gate;
            return ok;
        };
        const action = viewer.startAnimation('login');
        const started = await Promise.race([entered, new Promise(resolve => setTimeout(() => resolve(false), 5000))]);
        viewer.showDock();
        release();
        await action;
        if (!started || viewer.model) throw Error('Expected a running login and immediate model detachment');
    });
}

module.exports = async function smokePreferredSkins(page, monitor) {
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
    assert.equal(await page.locator('#dockGrid .dock-card').count(), 916);
    assert.equal(await page.locator('#dockGrid .dock-layer-faction').count(), 0);
    const frames = {
        10103: 'normal', 10102: 'rare', 21304: 'elite', 40407: 'super-rare',
        10517: 'ultra-rare', 19903: 'priority', 69902: 'decisive',
        970101: 'meta-elite', 970404: 'meta-super-rare',
    };
    const metrics = await page.evaluate(ids => {
        const grid = document.getElementById('dockGrid');
        const style = getComputedStyle(grid);
        return {
            gap: parseFloat(style.columnGap),
            rowGap: parseFloat(style.rowGap),
            width: innerWidth,
            cards: ids.map(id => {
                const visual = grid.querySelector('[data-ship-id="' + id + '"] .dock-card-visual');
                const bounds = selector => visual.querySelector(selector).getBoundingClientRect();
                const frame = bounds('.dock-layer-frame');
                const bg = bounds('.dock-layer-background');
                const icon = bounds('.dock-layer-class');
                const strip = getComputedStyle(visual, '::before');
                return {
                    id,
                    frame: visual.dataset.frame,
                    iconRatio: icon.height / visual.getBoundingClientRect().height,
                    inset: bg.left > frame.left && bg.right < frame.right &&
                        bg.top > frame.top && bg.bottom < frame.bottom,
                    aligned: Math.abs(icon.top - visual.getBoundingClientRect().top - parseFloat(strip.top)) < 1,
                    strip: strip.backgroundColor,
                    fit: getComputedStyle(visual.querySelector('.dock-card-portrait')).objectFit,
                };
            }),
        };
    }, Object.keys(frames));
    assert.equal(metrics.gap, metrics.rowGap);
    assert.ok(Math.abs(metrics.gap - 1.45 * Math.max(6, Math.min(10, metrics.width * 0.0035))) < 0.05);
    for (const card of metrics.cards) {
        assert.equal(card.frame, frames[card.id]);
        assert.ok(Math.abs(card.iconRatio - 0.1) < 0.001, card.id);
        assert.ok(card.inset && card.aligned, card.id);
        assert.equal(card.strip, 'rgba(0, 0, 0, 0.48)');
        assert.equal(card.fit, 'cover');
    }
    for (const id of ['900001', '900330']) {
        assert.equal(await card(id).count(), 0);
        assert.ok(await page.evaluate(id => window.viewerInstance.unifiedSkinsForShip(id)
            .some(row => row.skinId === id), id));
    }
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
        if (chosen === '404071') await returnDuringMotion(page);
        else await back();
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
        await monitor(legacy, "legacy");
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
