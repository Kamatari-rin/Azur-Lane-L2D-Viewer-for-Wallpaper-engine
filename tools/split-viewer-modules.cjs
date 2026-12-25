const fs = require('node:fs');
const runtime = fs.readFileSync('js/main.js', 'utf8');
const classStart = runtime.indexOf('class Viewer {');
const classEnd = runtime.indexOf('\n}\nfunction selectBG', classStart);
if (classStart < 0 || classEnd < 0) throw new Error('Viewer class was not found');

const beforeClass = runtime.slice(0, classStart);
const listenerStart = beforeClass.indexOf("window.addEventListener('DOMContentLoaded'");
const foundationSource = beforeClass.slice(0, listenerStart)
    .replace('const CONFIRMED_DUALFORM_PAIRS', 'export const CONFIRMED_DUALFORM_PAIRS')
    .replace('const DUALFORM_MODES', 'export const DUALFORM_MODES')
    .replace('function smoothDamp', 'export function smoothDamp')
    .replace('function applyParaRangeFocus', 'export function applyParaRangeFocus')
    .replace('class WriteDefaultsManager', 'export class WriteDefaultsManager')
    .replace('const QUOTE_BUTTONS', 'export const QUOTE_BUTTONS');

const groups = {
    controller: [],
    catalog: [],
    modes: [],
    selector: [],
    audio: [],
    interaction: [],
};
const controllerNames = new Set(['constructor', 'applyModelTransform', 'resetView', 'resetPose', 'initUI']);
const catalogNames = new Set([
    'buildDockCatalog', 'dockDecorationForShip', 'dockPortraitResolution', 'setDockPortraitImage', 'setDockDensity',
    'handleQaKeydown', 'qaShipIds', 'qaReports', 'setQaMode', 'updateQaControls', 'qaNavigate', 'qaNavigateSkin',
    'isQaShipOpen', 'qaOpenShip', 'qaAutoEnableSpine', 'toggleQaReportForm', 'saveQaReport', 'qaReferenceValues',
    'copyQaValue', 'renderQaReports', 'exportQaReports', 'initSkinRail', 'staticQuotes', 'populateShipSkinSelect',
    'unifiedSkinsForShip', 'dualFormModeForSkin',
]);
const modeNames = new Set([
    'openDockShip', 'selectUnifiedSkin', 'selectDualFormMode', 'showSpineAnimationControl',
    'setDualFormLegacyCheckboxHidden', 'stopSpinePainting', 'resolveGoldenHindFolder', 'setSpineAnimationEnabled',
    'fallbackSpinePainting', 'stopStaticViewerPlayback', 'clearModelForStaticView', 'loadStaticShipSkin',
    'loadDockPortraitFallback', 'updateStaticViewerTitle', 'hideDock', 'showDock', 'updateRarityBadge',
]);
const selectorNames = new Set([
    'filterCharacterListForCurrentShip', 'buildCharacterList', 'buildQuotesGrid', 'buildLocalVoiceGrid',
]);
const audioNames = new Set([
    'clearQuotePlayback', 'stopCurrentAudio', 'playAudioSource', 'playLocalVoice', 'playNapoliActionVoice', 'playActionVoice',
]);
const interactionNames = new Set([
    'loadCharacter', 'populateAnimationsList', 'updateHitboxOverlay', 'getHitAreasAt', 'findMatchingRule',
    'bindCanvasInteractions', 'applyStateRule', 'startAnimation', 'renderSubtitle',
]);

function groupFor(name) {
    for (const [group, names] of Object.entries({ controller: controllerNames, catalog: catalogNames, modes: modeNames, selector: selectorNames, audio: audioNames, interaction: interactionNames })) {
        if (names.has(name)) return group;
    }
    throw new Error(`No module group assigned for Viewer.${name}`);
}

const classBodyStart = classStart + 'class Viewer {'.length;
const classBody = runtime.slice(classBodyStart, classEnd);
const methodStarts = [...classBody.matchAll(/^    (?:async )?[A-Za-z_$][\w$]*\([^\n]*\)\s*\{/gm)];
for (let index = 0; index < methodStarts.length; index++) {
    const start = methodStarts[index].index;
    const end = methodStarts[index + 1]?.index ?? classBody.length;
    const methodSource = classBody.slice(start, end).trimEnd().replace(/(?:\r?\n)\s*\/\/[^\r\n]*\s*$/, '').replace(/\s+$/, '');
    const name = methodSource.match(/^    (?:async )?([A-Za-z_$][\w$]*)\(/)?.[1];
    if (!name) throw new Error(`Unable to read method name at ${start}`);
    groups[groupFor(name)].push({ name, methodSource: methodSource.replace(/^    /, '') });
}

const allController = groups.controller.map(method => method.methodSource).join('\n\n');
const viewerSource = `import { installCatalogMethods } from './catalog.js';
import { installModeMethods } from './modes.js';
import { installSelectorMethods } from './selector.js';
import { installAudioMethods } from './audio.js';
import { installInteractionMethods } from './interaction.js';

export class Viewer {
    [key: string]: any;

${allController.split('\n').map(line => `    ${line}`).join('\n')}
}

installCatalogMethods(Viewer);
installModeMethods(Viewer);
installSelectorMethods(Viewer);
installAudioMethods(Viewer);
installInteractionMethods(Viewer);
`;

function renderGroup(name, methods) {
    const methodText = methods.map(method => method.methodSource.split('\n').map(line => `        ${line}`).join('\n')).join(',\n\n');
    return `export function install${name[0].toUpperCase()}${name.slice(1)}Methods(ViewerClass) {
    Object.assign(ViewerClass.prototype, {
${methodText}
    });
}
`;
}

fs.mkdirSync('src/viewer', { recursive: true });
fs.writeFileSync('src/viewer/foundation.ts', `${foundationSource}
export const charData = (window as any).viewerRuntimeData?.charData || {};
export const backgroundData = (window as any).viewerRuntimeData?.backgroundData || [];

export function selectBG(id: string): void {
    const img = document.getElementById('backgroundImage') || document.querySelector('.backgroundimage') || document.querySelector('#backgroundImagePosition img');
    if (!img) return;
    if (id) {
        (img as HTMLImageElement).src = './assets/bg/' + id;
        img.setAttribute('alt', id);
        (img as HTMLElement).style.display = 'block';
    } else {
        img.removeAttribute('src');
        (img as HTMLElement).style.display = 'none';
    }
}

export function reloadAnimation(): void {
    location.reload();
}
`);
fs.writeFileSync('src/viewer/viewer.ts', viewerSource);
for (const group of ['catalog', 'modes', 'selector', 'audio', 'interaction']) {
    fs.writeFileSync(`src/viewer/${group}.ts`, renderGroup(group, groups[group]));
}
console.log(`Moved ${Object.values(groups).reduce((sum, methods) => sum + methods.length, 0)} Viewer methods into ${Object.keys(groups).length} modules.`);
