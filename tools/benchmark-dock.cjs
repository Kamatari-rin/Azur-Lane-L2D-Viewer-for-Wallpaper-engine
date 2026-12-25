const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const mode = process.argv[2] || 'current';
const baselineCommit = 'b6e5c3cdfe857b127551e04e8baabf0a90589d78';
const executablePath = process.env.EDGE_EXECUTABLE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function runOnce(browser) {
    const page = await browser.newPage({ viewport: { width: 3840, height: 2160 } });
    const portraitFailures = [];
    let pageErrors = 0;
    page.on('pageerror', () => pageErrors += 1);
    page.on('requestfailed', request => {
        if (/\/assets\/.*(?:icon\.(?:png|webp|jpg|jpeg)|dock-icons\/)/i.test(request.url())) portraitFailures.push(request.url());
    });
    page.on('response', response => {
        if (response.status() >= 400 && /\/assets\/.*(?:icon\.(?:png|webp|jpg|jpeg)|dock-icons\/)/i.test(response.url())) portraitFailures.push(response.url());
    });
    if (mode === 'baseline') {
        const baselineBundle = execFileSync('git', ['show', `${baselineCommit}:js/viewer-runtime.js`], { encoding: 'utf8' });
        await page.route('**/js/viewer-runtime.js', route => route.fulfill({
            status: 200,
            contentType: 'text/javascript',
            body: baselineBundle,
        }));
    }

    const start = Date.now();
    await page.goto(pathToFileURL(path.resolve('index.html')).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('#dockGrid .dock-card').length >= 900, null, { timeout: 60000 });
    const ready = await page.evaluate(() => ({
        readyMs: performance.now(),
        cards: document.querySelectorAll('#dockGrid .dock-card').length,
        domNodes: document.querySelectorAll('#dockGrid *').length,
        repositoryShips: window.viewerInstance.domainRepository.ships.length,
        missingPortraits: window.viewerInstance.getDockPortraitDiagnostics?.().length || 0,
        layoutShift: performance.getEntriesByType('layout-shift').reduce((sum, entry) => sum + (entry.hadRecentInput ? 0 : entry.value), 0),
        dock: document.getElementById('dockView'),
    }));
    const clickResults = await page.evaluate(async () => {
        const dock = document.getElementById('dockView');
        const cards = [...document.querySelectorAll('#dockGrid .dock-card')];
        const results = [];
        for (const index of [0, 80, 180, 360, 540, 720, 900]) {
            const card = cards[index];
            if (!card) continue;
            dock.scrollTop = Math.max(0, card.offsetTop - 120);
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const expectedShipId = card.dataset.shipId;
            const started = performance.now();
            card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            results.push({ expectedShipId, selectedShipId: String(window.viewerInstance.currentViewerShipId || ''), handlerMs: performance.now() - started });
            dock.hidden = false;
            await new Promise(resolve => requestAnimationFrame(resolve));
        }
        return results;
    });
    await new Promise(resolve => setTimeout(resolve, 1200));
    const result = {
        mode,
        totalMs: Date.now() - start,
        readyMs: ready.readyMs,
        cards: ready.cards,
        domNodes: ready.domNodes,
        repositoryShips: ready.repositoryShips,
        missingPortraits: ready.missingPortraits,
        layoutShift: ready.layoutShift,
        portraitFailures: portraitFailures.length,
        scrollClickHandlerMedianMs: clickResults.map(item => item.handlerMs).sort((a, b) => a - b)[Math.floor(clickResults.length / 2)] || 0,
        clickIdentityFailures: clickResults.filter(item => item.expectedShipId !== item.selectedShipId),
        pageErrors,
    };
    await page.close();
    return result;
}

async function main() {
    const browser = await chromium.launch({ executablePath, headless: true, args: ['--allow-file-access-from-files'] });
    try {
        const runs = [];
        for (let index = 0; index < 3; index += 1) runs.push(await runOnce(browser));
        console.log(JSON.stringify(runs));
        if (runs.some(run => run.pageErrors || run.clickIdentityFailures.length)) process.exitCode = 1;
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
