const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { regressionScenarios } = require('./smoke-regression-scenarios.cjs');

function recoveredVoiceFixture(skin) {
    const voice = skin?.voices?.find(item => item.key === 'detail');
    if (!voice) return { status: 'SKIP', reason: 'recovered Skin/detail voice is absent from the local catalog' };
    if (voice.available !== true || voice.status !== 'mumu') {
        return { status: 'SKIP', reason: 'local catalog does not contain a validated MuMu recovery record' };
    }
    if (typeof voice.audioPath !== 'string' || !/^assets\/static-skins\/audio\/[\w-]+\/[\w-]+\.wav$/i.test(voice.audioPath)) {
        return { status: 'SKIP', reason: 'validated recovery record does not point to a safe WAV path' };
    }
    return { status: 'RUN', path: voice.audioPath };
}

async function smokeRecoveredSkin(page, shipId, skinId, mode) {
    const path = await page.evaluate(async ({ shipId, skinId, mode }) => {
        const viewer = window.viewerInstance;
        const skin = viewer.unifiedSkinsForShip(shipId).find(row => row.skinId === skinId);
        if (skin?.mode !== mode || (mode === 'spine' && (!skin.staticAvailable || !skin.imagePath))) {
            throw new Error('Unexpected recovered Skin mode ' + skinId);
        }
        viewer.selectUnifiedSkin(shipId, skinId);
        if (mode === 'spine' && !document.getElementById('spineAnimationCheckbox').checked) {
            document.getElementById('spineAnimationCheckbox').click();
        }
        await viewer.buildQuotesGrid();
        return skin.voices.find(row => row.key === 'detail' && row.available)?.audioPath;
    }, { shipId, skinId, mode });
    if (!path) throw new Error('Missing recovered detail ' + skinId);
    if (mode === 'spine') {
        await page.waitForFunction(() => window.viewerInstance.spinePaintingEnabled &&
            document.getElementById('spineAnimationStatus').textContent.includes('normal loop'));
    }
    await page.locator('[data-tab="tab-quotes"]').click();
    await page.locator('#quotesGrid .quote-card[data-voice="detail"]').first().click();
    await page.waitForFunction(path => {
        const audio = window.viewerInstance.currentAudio;
        return audio?.currentSrc.endsWith(path) && !audio.error && !audio.paused && audio.currentTime > 0;
    }, path, { timeout: 10000 });
    const audio = await page.evaluate(() => {
        const a = window.viewerInstance.currentAudio;
        return { currentTime: a.currentTime, readyState: a.readyState, error: a.error?.code ?? null };
    });
    return { skinId, mode, path, ...audio };
}

async function smokeDockPortraits(page, monitor) {
    await require('./smoke-preferred-skins.cjs')(page, monitor);
    return page.evaluate(async () => {
        const viewer = window.viewerInstance;
        const card = id => document.querySelector('#dockGrid .dock-card[data-ship-id="' + id + '"]');
        const image = id => card(id).querySelector('.dock-card-portrait');
        async function check(id, skinId) {
            const img = image(id);
            img.loading = 'eager';
            await img.decode();
            const row = viewer.unifiedSkinsForShip(id).find(s => s.skinId === skinId);
            if (img.dataset.skinId !== skinId || img.dataset.shipId !== id ||
                !row?.dockPortraitAvailable || !viewer.isCompactPortraitPath(row.dockPortraitPath) ||
                !img.currentSrc.endsWith(row.dockPortraitPath) || img.naturalWidth !== 216 || img.naturalHeight !== 288) {
                throw new Error('Unexpected Dock portrait ' + skinId);
            }
            return img.dataset.skinId;
        }
        const spine = await check('10517', '105170');
        const missing = image('10504');
        if (missing.hasAttribute('src') || missing.parentElement.dataset.portraitUnavailable !== 'true') {
            throw new Error('Expected compact portrait placeholder');
        }
        const favorite = await check('10156', '101561');
        const invalid = [...document.querySelectorAll('#dockGrid .dock-card-portrait[src]')]
            .some(img => !viewer.isCompactPortraitPath(img.getAttribute('src').replace(/^\.\//, '')));
        if (invalid || viewer.currentViewerShipId !== '10156' || viewer.currentUnifiedSkinId !== favorite ||
                localStorage.getItem('dockPortrait_10156') !== favorite ||
                localStorage.getItem('viewerDefaultSkin_10156') !== favorite) {
            throw new Error('Dock selection or compact path regression');
        }
        return { spine, favorite, placeholder: '10504', openedShip: viewer.currentViewerShipId };
    });
}

async function main() {
    const executablePath = process.env.EDGE_EXECUTABLE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const target = process.argv[2] || pathToFileURL(path.resolve('index.html')).href;
    const browser = await chromium.launch({ executablePath, headless: true, args: ['--allow-file-access-from-files'] });
    const page = await browser.newPage();
    const pageErrors = [];
    const resourceErrors = [];
    const failedRequests = [];
    const catalogResponses = [];
    async function monitor(targetPage, phase) {
        targetPage.on('pageerror', error => {
            const trace = phase + ': ' + (error.stack || error.message);
            console.error(trace);
            pageErrors.push(trace);
        });
        await targetPage.addInitScript(() => { Error.stackTraceLimit = Infinity; });
    }
    await monitor(page, 'dock');
    page.on('requestfailed', request => failedRequests.push({ url: request.url(), failure: request.failure()?.errorText }));
    page.on('response', response => {
        if (response.url().includes('static-skin-catalog') || response.url().includes('dock-catalog.json')) {
            catalogResponses.push({ url: response.url(), status: response.status() });
        }
    });
    page.on('console', message => {
        if (message.type() === 'error') resourceErrors.push(message.text());
    });

    try {
        await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(() => Boolean(window.viewerInstance?.app), null, { timeout: 15000 });
        try {
            await page.waitForFunction(() => window.viewerInstance.domainRepository?.ships.length >= 900 &&
                document.querySelectorAll('#dockGrid .dock-card').length >= 400, null, { timeout: 30000 });
        } catch (error) {
            const state = await page.evaluate(() => ({
                viewer: Boolean(window.viewerInstance),
                repositoryShips: window.viewerInstance?.domainRepository?.ships.length || 0,
                dockRows: window.viewerInstance?.dockCatalog?.length || 0,
                dockCards: document.querySelectorAll('#dockGrid .dock-card').length,
                portraits: document.querySelectorAll('#dockGrid .dock-card-portrait').length,
            }));
            throw new Error(`Dock startup timed out: ${JSON.stringify({ state, pageErrors, resourceErrors, failedRequests, catalogResponses, error: error.message })}`);
        }
        const portraits = process.env.ALR101_SMOKE === '1' ? await smokeDockPortraits(page, monitor) : null;
        const workflow = await page.evaluate(async () => {
            const viewer = window.viewerInstance;
            const generationBeforeRace = viewer.viewerGeneration;
            const volume = document.getElementById('voiceVolumeSlider');
            volume.value = '42';
            volume.dispatchEvent(new Event('input'));
            const firstLoad = viewer.loadCharacter('nabulesi_3');
            const secondLoad = viewer.loadCharacter('nabulesi_3');
            await Promise.allSettled([firstLoad, secondLoad]);
            return {
                voiceVolume: viewer.voiceVolume,
                generationAdvanced: viewer.viewerGeneration > generationBeforeRace,
                selectedCharacter: viewer.currentCharFolder,
            };
        });
        const diagnosticsLink = await page.evaluate(() => {
            window.__diagnosticsLink = null;
            window.viewerInstance.recordResourceRuntimeError({ action: 'smoke-failure', resourcePath: 'assets/smoke/example.ogg', stage: 'decode', errorCode: 4 }, { shipId: 'smoke-ship', skinId: 'smoke-skin', mode: 'static' });
            const nativeClick = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function () {
                if (this.download === 'viewer-resource-diagnostics.json') {
                    const prefix = 'data:application/json;charset=utf-8,';
                    window.__diagnosticsLink = { href: this.href, download: this.download, payload: JSON.parse(decodeURIComponent(this.href.slice(prefix.length))) };
                }
                return nativeClick.call(this);
            };
            return true;
        });
        await page.evaluate(() => document.getElementById('exportResourceDiagnosticsButton').click());
        const diagnosticsExport = await page.evaluate(() => window.__diagnosticsLink);
        const modePage = await browser.newPage();
        await monitor(modePage, 'mode');
        await modePage.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await modePage.waitForFunction(() => window.viewerInstance?.domainRepository?.ships.length >= 900 &&
            document.querySelectorAll('#dockGrid .dock-card').length >= 400, null, { timeout: 30000 });
        const dualForm = await modePage.evaluate(() => {
            const viewer = window.viewerInstance;
            const dual = viewer.unifiedSkinsForShip('50301').find(skin => skin.mode === 'dualform');
            if (!dual) return null;
            viewer.selectUnifiedSkin('50301', dual.spineSkinId);
            viewer.selectDualFormMode('static');
            return {
                skinId: dual.skinId,
                sourceSkinIds: dual.sourceSkinIds,
                currentMode: viewer.currentDualFormMode,
                staticView: document.body.classList.contains('static-viewer-mode'),
            };
        });
        await modePage.close();
        const result = await page.evaluate(() => ({
            viewer: Boolean(window.viewerInstance),
            app: Boolean(window.app),
            legacyEntrypoints: typeof window.selectBG === 'function' && typeof window.reloadAnimation === 'function',
            domainRepository: Boolean(window.viewerInstance.domainRepository),
            domainShipCount: window.viewerInstance.domainRepository?.ships.length || 0,
            repositoryDiagnostics: window.viewerInstance.domainRepository?.diagnostics.length || 0,
            domainInputDiagnostics: window.viewerInstance.domainInputDiagnostics || [],
            dockCatalogRows: window.viewerInstance.dockCatalog?.length || 0,
            staticShips: window.viewerInstance.staticSkinCatalog?.length || 0,
            staticSourceShips: window.viewerInstance.staticSkinCatalogSource?.ships?.length || 0,
            sourceJsonState: window.viewerInstance.staticSkinCatalogSource ? 'loaded' : 'missing',
            dockCardCount: document.querySelectorAll('#dockGrid .dock-card').length,
            dualFormAvailable: Boolean(window.viewerInstance.domainRepository?.resolvePresentation({ shipId: '50301', skinId: '503012' })),
            dockGridPresent: Boolean(document.getElementById('dockGrid')),
            viewerScript: Array.from(document.scripts).some(script => script.src.endsWith('/js/viewer-runtime.js')),
            diagnosticsExport: window.__diagnosticsLink?.download,
            diagnosticsExportDataUri: window.__diagnosticsLink?.href.startsWith('data:application/json'),
            diagnosticsExportError: window.__diagnosticsLink?.payload.resourceRuntimeErrors?.find(error => error.action === 'smoke-failure'),
        }));
        if (pageErrors.length) throw new Error(`Browser errors: ${pageErrors.join(' | ')}`);
        if (!result.viewer || !result.app || !result.legacyEntrypoints || !result.domainRepository || result.domainShipCount < 900 ||
            result.dockCardCount < 400 || !result.dualFormAvailable || !result.dockGridPresent || !result.viewerScript || result.diagnosticsExport !== 'viewer-resource-diagnostics.json' || !result.diagnosticsExportDataUri ||
            result.diagnosticsExportError?.shipId !== 'smoke-ship' || result.diagnosticsExportError?.skinId !== 'smoke-skin') {
            throw new Error(`Viewer startup checks failed: ${JSON.stringify({ result, workflow, pageErrors, resourceErrors, failedRequests, catalogResponses })}`);
        }
        if (!dualForm || dualForm.sourceSkinIds.length !== 2 || dualForm.currentMode !== 'static' ||
            !dualForm.staticView || workflow.voiceVolume !== 0.42 ||
            !workflow.generationAdvanced || workflow.selectedCharacter !== 'nabulesi_3') {
            throw new Error(`Viewer workflow checks failed: ${JSON.stringify({ workflow, dualForm })}`);
        }
        const audioPage = await browser.newPage();
        await monitor(audioPage, 'audio');
        await audioPage.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await audioPage.waitForFunction(() => window.viewerInstance?.domainRepository?.ships.length >= 900 &&
            document.querySelectorAll('#dockGrid .dock-card').length >= 400, null, { timeout: 30000 });
        const targetVoiceResponses = [];
        audioPage.on('response', async response => {
            if (!response.url().includes('admiral_zenker_fun_with_interrogations/voice-index.json') &&
                !response.url().includes('/assets/static-skins/audio/cv-40407/detail_1.ogg') &&
                !response.url().includes('/assets/static-skins/audio/cv-10720/detail.wav')) return;
            targetVoiceResponses.push({ url: response.url(), status: response.status(), contentType: response.headers()['content-type'] || '' });
        });
        const voicePrepared = await audioPage.evaluate(async () => {
            const viewer = window.viewerInstance;
            const skin = viewer.unifiedSkinsForShip('10000').find(row => row.skinId === '100000');
            if (!skin || !skin.voices.some(voice => voice.key === 'detail' && voice.available && voice.audioPath)) return null;
            viewer.loadStaticShipSkin('10000', skin);
            await viewer.buildQuotesGrid();
            return {
                shipId: viewer.currentStaticShipId,
                skinId: viewer.currentStaticSkin?.skinId,
                audioPath: viewer.currentStaticSkin?.voices.find(voice => voice.key === 'detail')?.audioPath,
                button: Boolean(document.querySelector('#quotesGrid .quote-card[data-voice="detail"]')),
            };
        });
        if (voicePrepared?.button) {
            await audioPage.locator('[data-tab="tab-quotes"]').click();
            await audioPage.locator('#quotesGrid .quote-card[data-voice="detail"]').first().click();
            await audioPage.waitForFunction(() => Boolean(window.viewerInstance.currentAudio &&
                !window.viewerInstance.currentAudio.paused && window.viewerInstance.currentAudio.currentTime > 0), null, { timeout: 10000 });
        }
        const voicePlayback = await audioPage.evaluate(() => ({
            prepared: Boolean(window.viewerInstance.currentStaticSkin?.skinId === '100000'),
            source: window.viewerInstance.currentAudio?.currentSrc || '',
            playbackAdvanced: Boolean(window.viewerInstance.currentAudio && window.viewerInstance.currentAudio.currentTime > 0),
        }));
        const targetVoicePrepared = await audioPage.evaluate(async () => {
            const viewer = window.viewerInstance;
            const skin = viewer.unifiedSkinsForShip('40407').find(item => item.skinId === '404071');
            if (!skin) return null;
            viewer.currentViewerShipId = '40407';
            viewer.currentUnifiedSkinId = '404071';
            viewer.currentCharFolder = skin.folder;
            viewer.currentStaticSkin = null;
            viewer.voiceIndex = await viewer.loadActionVoiceIndex(skin.folder, { shipId: '40407', skinId: '404071', mode: 'dynamic' });
            const detail = skin.voices.find(voice => voice.key === 'detail');
            viewer.playActionVoice('detail');
            return { folder: skin.folder, voiceIndexKeys: Object.keys(viewer.voiceIndex), staticAudioPath: detail?.audioPath || '' };
        });
        if (targetVoicePrepared?.staticAudioPath) {
            await audioPage.waitForFunction(() => Boolean(window.viewerInstance.currentAudio &&
                !window.viewerInstance.currentAudio.paused && window.viewerInstance.currentAudio.currentTime > 0), null, { timeout: 10000 });
        }
        const targetVoicePlayback = await audioPage.evaluate(() => ({
            currentSrc: window.viewerInstance.currentAudio?.currentSrc || '',
            currentTime: window.viewerInstance.currentAudio?.currentTime || 0,
            paused: window.viewerInstance.currentAudio?.paused ?? true,
            readyState: window.viewerInstance.currentAudio?.readyState ?? 0,
            networkState: window.viewerInstance.currentAudio?.networkState ?? 0,
            duration: window.viewerInstance.currentAudio?.duration ?? 0,
            audioErrorCode: window.viewerInstance.currentAudio?.error?.code ?? null,
            resourceErrors: window.viewerInstance.resourceRuntimeDiagnostics.export().filter(item => item.shipId === '40407' && item.skinId === '404071'),
        }));
        const recoveredVoicePrepared = await audioPage.evaluate(() => {
            const viewer = window.viewerInstance;
            const skin = viewer.unifiedSkinsForShip('10720').find(item => item.skinId === '107200');
            const voice = skin?.voices?.find(item => item.key === 'detail');
            const fixture = !voice ? { status: 'SKIP', reason: 'recovered Skin/detail voice is absent from the local catalog' } :
                voice.available !== true || voice.status !== 'mumu' ? { status: 'SKIP', reason: 'local catalog does not contain a validated MuMu recovery record' } :
                typeof voice.audioPath !== 'string' || !/^assets\/static-skins\/audio\/[\w-]+\/[\w-]+\.wav$/i.test(voice.audioPath)
                    ? { status: 'SKIP', reason: 'validated recovery record does not point to a safe WAV path' }
                    : { status: 'RUN', path: voice.audioPath };
            if (fixture.status === 'SKIP') return fixture;
            viewer.currentViewerShipId = '10720';
            viewer.currentUnifiedSkinId = '107200';
            viewer.currentCharFolder = skin.folder;
            viewer.currentStaticSkin = null;
            viewer.voiceIndex = {};
            viewer.playActionVoice('detail');
            return { ...fixture, fixtureStatus: fixture.status, audioPath: voice.audioPath, available: voice.available === true, voiceStatus: voice.status };
        });
        if (recoveredVoicePrepared?.fixtureStatus === 'RUN') {
            await audioPage.waitForFunction(() => Boolean(window.viewerInstance.currentAudio &&
                !window.viewerInstance.currentAudio.paused && window.viewerInstance.currentAudio.currentTime > 0), null, { timeout: 10000 });
        }
        const recoveredVoicePlayback = recoveredVoicePrepared?.fixtureStatus === 'RUN' ? await audioPage.evaluate(() => ({
            currentSrc: window.viewerInstance.currentAudio?.currentSrc || '',
            currentTime: window.viewerInstance.currentAudio?.currentTime || 0,
            paused: window.viewerInstance.currentAudio?.paused ?? true,
            readyState: window.viewerInstance.currentAudio?.readyState ?? 0,
            audioErrorCode: window.viewerInstance.currentAudio?.error?.code ?? null,
        })) : { status: 'SKIP', reason: recoveredVoicePrepared?.reason || 'recovered fixture unavailable' };
        const recovery = [];
        if (process.env.ALR100_SMOKE === '1') {
            recovery.push(await smokeRecoveredSkin(audioPage, '10156', '101560', 'static'));
            recovery.push(await smokeRecoveredSkin(audioPage, '10517', '105170', 'spine'));
        }
        await audioPage.close();

        if (process.env.ALR112_SMOKE === '1') {
            const regressionPage = await browser.newPage({
                viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5,
            });
            await monitor(regressionPage, 'ALR-112');
            await regressionPage.goto(target, { waitUntil: 'domcontentloaded' });
            await regressionPage.waitForFunction(() =>
                document.getElementById('dockMatchCount')?.textContent.endsWith('/ 916'));
            await regressionScenarios(regressionPage);
            await regressionPage.close();
        }
        // run_local.py generates the missing JP index. Static HTTP and file:// exercise fallback.
        const indexFailed = targetVoicePlayback.resourceErrors.some(item => item.action === 'voice-index' && item.errorCode);
        const expectedVoice = process.argv.includes('--run-local')
            ? targetVoicePrepared?.voiceIndexKeys.includes('detail') && !indexFailed &&
                targetVoicePlayback.currentSrc.endsWith('/assets/admiral_zenker_fun_with_interrogations/sounds/detail.ogg')
            : targetVoicePrepared?.voiceIndexKeys.length === 0 && indexFailed &&
                targetVoicePlayback.currentSrc.includes('/assets/static-skins/audio/cv-40407/detail_1.');
        if (!voicePrepared?.button || !voicePlayback.playbackAdvanced || targetVoicePrepared?.folder !== 'admiral_zenker_fun_with_interrogations' ||
            !expectedVoice || targetVoicePlayback.currentTime <= 0 || targetVoicePlayback.paused || targetVoicePlayback.audioErrorCode !== null ||
            (recoveredVoicePrepared?.fixtureStatus === 'RUN' && (recoveredVoicePrepared.audioPath !== 'assets/static-skins/audio/cv-10720/detail.wav' ||
            !recoveredVoicePrepared.available || recoveredVoicePrepared.voiceStatus !== 'mumu' ||
            !recoveredVoicePlayback.currentSrc.includes('/assets/static-skins/audio/cv-10720/detail.wav') ||
            recoveredVoicePlayback.currentTime <= 0 || recoveredVoicePlayback.paused || recoveredVoicePlayback.audioErrorCode !== null))) {
            throw new Error(`Voice smoke failed: ${JSON.stringify({ voicePrepared, voicePlayback, targetVoicePrepared, targetVoicePlayback, recoveredVoicePrepared, recoveredVoicePlayback, targetVoiceResponses })}`);
        }
        if (pageErrors.length) throw new Error(pageErrors.join('\n'));
        console.log(JSON.stringify({ originClass: target.startsWith('file:') ? 'file' : 'loopback', ...result, workflow, dualForm, recovery, portraits, voicePrepared, voicePlayback, targetVoicePrepared, targetVoicePlayback, recoveredVoicePrepared, recoveredVoicePlayback, targetVoiceResponses, pageErrors, resourceErrors }));
    } finally {
        await browser.close();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
}

module.exports = { recoveredVoiceFixture };
