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
        await page.waitForFunction(() => window.viewerInstance.domainRepository?.ships.length >= 900 &&
            document.querySelectorAll('#dockGrid .dock-card').length >= 400, null, { timeout: 30000 });
        const workflow = await page.evaluate(async () => {
            const viewer = window.viewerInstance;
            const dual = viewer.unifiedSkinsForShip('50301').find(skin => skin.mode === 'dualform');
            if (dual) {
                localStorage.setItem(`dualFormMode_50301_${dual.skinId}`, 'static');
                viewer.selectUnifiedSkin('50301', dual.spineSkinId);
            }
            const dualForm = dual ? {
                skinId: dual.skinId,
                sourceSkinIds: dual.sourceSkinIds,
                currentMode: viewer.currentDualFormMode,
                staticView: document.body.classList.contains('static-viewer-mode'),
            } : null;
            viewer.setQaMode(true);
            const qaMoved = viewer.qaNavigate(1);
            const generationBeforeRace = viewer.viewerGeneration;
            localStorage.setItem('voiceVolume', '0.42');
            viewer.voiceVolume = Number(localStorage.getItem('voiceVolume'));
            const firstLoad = viewer.loadCharacter('nabulesi_3');
            const secondLoad = viewer.loadCharacter('nabulesi_3');
            await Promise.allSettled([firstLoad, secondLoad]);
            return {
                dualForm,
                qaEnabled: viewer.qaModeEnabled,
                qaMoved,
                voiceVolume: viewer.voiceVolume,
                generationAdvanced: viewer.viewerGeneration > generationBeforeRace,
                selectedCharacter: localStorage.getItem('selectedCharacter'),
            };
        });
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
        }));
        if (pageErrors.length) throw new Error(`Browser errors: ${pageErrors.join(' | ')}`);
        if (!result.viewer || !result.app || !result.legacyEntrypoints || !result.domainRepository || result.domainShipCount < 900 ||
            result.dockCardCount < 400 || !result.dualFormAvailable || !result.dockGridPresent || !result.viewerScript) {
            throw new Error(`Viewer startup checks failed: ${JSON.stringify({ result, workflow, pageErrors, resourceErrors, failedRequests, catalogResponses })}`);
        }
        if (!workflow.dualForm || workflow.dualForm.sourceSkinIds.length !== 2 || workflow.dualForm.currentMode !== 'static' ||
            !workflow.dualForm.staticView || !workflow.qaEnabled || !workflow.qaMoved || workflow.voiceVolume !== 0.42 ||
            !workflow.generationAdvanced || workflow.selectedCharacter !== 'nabulesi_3') {
            throw new Error(`Viewer workflow checks failed: ${JSON.stringify(workflow)}`);
        }
        console.log(JSON.stringify({ originClass: target.startsWith('file:') ? 'file' : 'loopback', ...result, workflow, pageErrors, resourceErrors }));
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
