const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

async function main() {
    const executablePath = process.env.EDGE_EXECUTABLE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const target = process.argv[2] || pathToFileURL(path.resolve('index.html')).href;
    const browser = await chromium.launch({ executablePath, headless: true, args: ['--allow-file-access-from-files'] });
    const page = await browser.newPage();
    const pageErrors = [];
    const resourceErrors = [];
    const failedRequests = [];
    const catalogResponses = [];
    page.on('pageerror', error => pageErrors.push(error.message));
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
        const workflow = await page.evaluate(async () => {
            const viewer = window.viewerInstance;
            const generationBeforeRace = viewer.viewerGeneration;
            localStorage.setItem('voiceVolume', '0.42');
            viewer.voiceVolume = Number(localStorage.getItem('voiceVolume'));
            const firstLoad = viewer.loadCharacter('nabulesi_3');
            const secondLoad = viewer.loadCharacter('nabulesi_3');
            await Promise.allSettled([firstLoad, secondLoad]);
            return {
                voiceVolume: viewer.voiceVolume,
                generationAdvanced: viewer.viewerGeneration > generationBeforeRace,
                selectedCharacter: localStorage.getItem('selectedCharacter'),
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
        await modePage.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await modePage.waitForFunction(() => window.viewerInstance?.domainRepository?.ships.length >= 900 &&
            document.querySelectorAll('#dockGrid .dock-card').length >= 400, null, { timeout: 30000 });
        const dualForm = await modePage.evaluate(() => {
            const viewer = window.viewerInstance;
            const dual = viewer.unifiedSkinsForShip('50301').find(skin => skin.mode === 'dualform');
            if (!dual) return null;
            localStorage.setItem(`dualFormMode_50301_${dual.skinId}`, 'static');
            viewer.selectUnifiedSkin('50301', dual.spineSkinId);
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
        await audioPage.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await audioPage.waitForFunction(() => window.viewerInstance?.domainRepository?.ships.length >= 900 &&
            document.querySelectorAll('#dockGrid .dock-card').length >= 400, null, { timeout: 30000 });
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
        await audioPage.close();
        if (!voicePrepared?.button || !voicePlayback.playbackAdvanced) throw new Error(`Voice smoke failed: ${JSON.stringify({ voicePrepared, voicePlayback })}`);
        console.log(JSON.stringify({ originClass: target.startsWith('file:') ? 'file' : 'loopback', ...result, workflow, dualForm, voicePrepared, voicePlayback, pageErrors, resourceErrors }));
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
