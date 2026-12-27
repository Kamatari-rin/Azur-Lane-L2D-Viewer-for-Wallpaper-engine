const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const viewMetrics = page => page.evaluate(() => ({
    viewport: [innerWidth, innerHeight],
    screen: [screen.width, screen.height],
    dpr: devicePixelRatio,
}));

async function selectSkin(page, ship, skin) {
    assert.equal(await page.evaluate(ids => window.viewerInstance.selectUnifiedSkin(...ids), [ship, skin]), true);
}

async function decodedPainting(page) {
    const painting = page.locator('#staticViewerPainting');
    await painting.waitFor({ state: 'visible' });
    await painting.evaluate(image => image.decode());
}

async function checkDockBackground(page) {
    const background = await page.locator('#dockView').evaluate(async dock => {
        const style = getComputedStyle(dock);
        const source = /^url\("(.*)"\)$/.exec(style.backgroundImage)?.[1];
        const image = new Image();
        if (source) {
            image.src = source;
            await image.decode();
        }
        return { source, size: style.backgroundSize, dimensions: [image.naturalWidth, image.naturalHeight] };
    });
    assert.match(background.source || '', /\/dock-background\/dockyard_bg\.png$/);
    assert.equal(background.size, 'cover');
    assert.ok(background.dimensions.every(size => size > 0));
    return background.dimensions;
}

async function checkSubtitleAndSkinChange(page) {
    await selectSkin(page, '10117', '101172');
    await decodedPainting(page);
    await page.locator('[data-tab="tab-quotes"]').click();
    const quote = page.locator('#quotesGrid .quote-card[data-voice="main_1"]');
    await quote.click();
    const audio = await page.waitForFunction(() => {
        const audio = window.viewerInstance.currentAudio;
        const subtitle = document.getElementById('l2d-subtitle');
        return audio?.currentTime > 0 && subtitle?.textContent.trim() && audio;
    }, null, { timeout: 8000 });
    if (await page.locator('#skinRailContent').isHidden()) await page.locator('#skinRailToggle').click();
    await page.locator('.viewer-skin-choice[data-skin-id="131171"]').click();
    assert.equal(await audio.evaluate(player => player.paused), true);
    await audio.dispose();
    assert.equal(await page.locator('#l2d-subtitle').textContent(), '');
    await decodedPainting(page);
    await page.locator('#dockBackBtn').click();
}

async function checkMissingPainting(page) {
    // Keep the catalog's available flag but use an absent file on the same host.
    // This also exercises file:// when no network request can be intercepted.
    assert.equal(await page.evaluate(missing => {
        const viewer = window.viewerInstance;
        const findSkins = viewer.unifiedSkinsForShip;
        viewer.unifiedSkinsForShip = function (ship) {
            return findSkins.call(this, ship).map(skin => skin.skinId === '131171'
                ? { ...skin, imagePath: missing } : skin);
        };
        try {
            return viewer.selectUnifiedSkin('10117', '131171');
        } finally {
            viewer.unifiedSkinsForShip = findSkins;
        }
    }, 'assets/alr112-missing-' + randomUUID() + '.png'), true);
    const notice = page.locator('#staticViewerNotice');
    await notice.waitFor({ state: 'visible', timeout: 8000 });
    assert.match(await notice.textContent(), /illustration is unavailable locally/);
    assert.equal(await page.locator('#staticViewerPainting').isHidden(), true);
    await page.locator('#dockBackBtn').click();
    await selectSkin(page, '10117', '131171');
    await decodedPainting(page);
    await page.locator('#dockBackBtn').click();
}

async function checkRendererSwitches(page) {
    const modes = page.locator('#dualFormModeSelect');
    const openDualForm = async () => {
        await page.fill('#dockSearch', '503012');
        await page.locator('#dockGrid .dock-card[data-ship-id="50301"]').click();
        await page.locator('[data-tab="tab-viewer"]').click();
        if (await page.locator('#skinRailContent').isHidden()) await page.locator('#skinRailToggle').click();
        const dual = page.locator('.viewer-skin-choice[data-skin-id="503011"]');
        if (await dual.getAttribute('aria-current') !== 'true') await dual.click();
    };
    for (let cycle = 0; cycle < 3; cycle++) {
        await openDualForm();
        await modes.selectOption('static');
        await decodedPainting(page);
        await modes.selectOption('spine');
        await page.waitForFunction(() => window.viewerInstance.spinePaintingEnabled &&
            document.getElementById('spineAnimationStatus').textContent.includes('normal loop'));
        await page.locator('#dockBackBtn').click();
        await openDualForm();
        await modes.selectOption('live2d');
        await page.waitForFunction(() => window.viewerInstance._nagamiTicker);
        // Start a real motion and switch back to Dock before its promise settles.
        await page.evaluate(async () => {
            const viewer = window.viewerInstance;
            const motion = viewer.startAnimation('login');
            document.getElementById('dockBackBtn').click();
            await motion;
        });
        assert.equal(await page.locator('#dockView').isVisible(), true);
        assert.equal(await page.evaluate(() => {
            const viewer = window.viewerInstance;
            return Boolean(viewer.model || viewer.spinePainting || viewer._nagamiTicker || viewer.currentAudio);
        }), false);
    }
}

async function regressionScenarios(page) {
    const errors = [];
    const onError = error => errors.push(error.stack || error.message);
    page.on('pageerror', onError);
    const origin = new URL(page.url()).origin;
    const foreign = url => url.protocol !== 'file:' && url.origin !== origin;
    const blocked = new Set();
    const blockExternal = route => {
        blocked.add(new URL(route.request().url()).origin);
        return route.abort('blockedbyclient');
    };
    await page.route(foreign, blockExternal);
    try {
        const background = await checkDockBackground(page);
        await checkSubtitleAndSkinChange(page);
        await checkMissingPainting(page);
        await checkRendererSwitches(page);
        assert.deepEqual(errors, []);
        console.log('ALR-112 scenarios:', {
            ...await viewMetrics(page), background, rendererCycles: 3, blockedOrigins: [...blocked],
        });
    } finally {
        await page.unroute(foreign, blockExternal);
        page.off('pageerror', onError);
    }
}

module.exports = { regressionScenarios, viewMetrics };
