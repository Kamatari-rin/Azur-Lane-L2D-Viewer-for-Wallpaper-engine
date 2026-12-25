const fs = require('node:fs');
const path = require('node:path');
const { adaptStaticSkinCatalog, adaptDockCatalog, adaptSpineCatalog, createShipSkinRepository, auditSkinResources } = require('../dist/domain/index.js');
const { auditVoiceRouting, writeReports: writeVoiceRoutingReports } = require('./voice-routing-audit.cjs');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'assets');
const outputJson = path.join(root, 'reports', 'resource-audit.json');
const outputMarkdown = path.join(root, 'reports', 'resource-audit.md');
const catalogs = [
    ['static', path.join(assets, 'static-skin-catalog.json')],
    ['dock', path.join(assets, 'dock-catalog.json')],
    ['spine', path.join(assets, 'spine-catalog.json')],
];
const inputs = Object.fromEntries(catalogs.map(([name, file]) => [name, fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null]));
const missingCatalogs = catalogs.filter(([name]) => inputs[name] === null).map(([name]) => name);
const staticShips = inputs.static ? adaptStaticSkinCatalog(inputs.static) : [];
const dockSkins = inputs.dock ? adaptDockCatalog(inputs.dock) : [];
const spineSkins = inputs.spine ? adaptSpineCatalog(inputs.spine) : [];
const repository = createShipSkinRepository({ staticShips, dockSkins, spineMappings: spineSkins });
const safePath = value => typeof value === 'string' && value.startsWith('assets/') && !value.includes('..') && !path.isAbsolute(value);
const report = auditSkinResources(repository, (value) => {
    if (!safePath(value)) return 'invalid';
    const full = path.join(root, value);
    if (!fs.existsSync(full)) return 'missing';
    return fs.statSync(full).isFile() && fs.statSync(full).size > 0 ? 'present' : 'invalid';
}, safePath);
const voiceRouting = auditVoiceRouting(repository, inputs.static, inputs.dock, root);
const voiceRoutingOutputs = writeVoiceRoutingReports(voiceRouting, root);
const counts = report.issues.reduce((result, item) => {
    const key = `${item.severity}:${item.status}`;
    result[key] = (result[key] || 0) + 1;
    return result;
}, {});
const unknownRequiredResourceFindings = report.issues.filter(item => item.status === 'unknown').length;
const catalogFilesPresent = catalogs.length - missingCatalogs.length;
const output = {
    schemaVersion: 1,
    policyVersion: report.policyVersion,
    scope: {
        catalogs: Object.fromEntries(catalogs.map(([name, file]) => [name, { path: path.relative(root, file).replaceAll('\\', '/'), present: inputs[name] !== null }])),
        expectedCatalogFiles: catalogs.length,
        catalogFilesPresent,
        missingCatalogs,
        catalogFilesComplete: missingCatalogs.length === 0,
        skinsAudited: report.skinsAudited,
        unknownRequiredResourceFindings,
        requiredResourceVerificationComplete: missingCatalogs.length === 0 && unknownRequiredResourceFindings === 0,
    },
    coverage: { skinsAudited: report.skinsAudited, issues: report.issues.length, counts },
    voiceRouting: {
        auditVersion: voiceRouting.auditVersion,
        scope: voiceRouting.scope,
        counts: voiceRouting.counts,
        groups: voiceRouting.groups,
    },
    voiceRoutingReports: Object.fromEntries(Object.entries(voiceRoutingOutputs).map(([key, value]) => [key, path.relative(root, value).replaceAll('\\', '/') ])),
    rules: { ...require('../dist/domain/resource-audit.js').RESOURCE_REQUIREMENTS, expressionsFutureRequired: true },
    issues: report.issues,
    catalogDiagnostics: repository.diagnostics,
};
fs.mkdirSync(path.dirname(outputJson), { recursive: true });
fs.writeFileSync(outputJson, `${JSON.stringify(output, null, 2)}\n`);
const lines = [
    '# Local Skin resource audit', '',
    `Policy version ${output.policyVersion}. Skins audited ${report.skinsAudited}.`,
    `Catalog files present ${catalogFilesPresent}/${catalogs.length}. ${missingCatalogs.length ? `Missing catalogs ${missingCatalogs.join(', ')}.` : 'All expected catalog files are present.'}`,
    `Skin identities audited ${report.skinsAudited}. Required-resource findings with unknown verification ${unknownRequiredResourceFindings}.`,
    '', '## Summary', '', ...Object.entries(counts).sort().map(([key, value]) => `- ${key}: ${value}`), '',
    '## Per-Skin findings', '',
    ...(report.issues.length ? report.issues.map(item => `- **${item.severity.toUpperCase()} ${item.code}** Ship ${item.shipId} / Skin ${item.skinId} — ${item.message}${item.location ? ` (${item.location})` : ''}`) : ['No policy findings.']), '',
    'Expressions are optional in policy v1 and absent expressions do not create errors. Future policy version will require expressions after support and extraction are implemented.',
    'Voice catalog entries with unknown availability are warnings. Catalog availability flags alone do not prove a file exists.',
    '', '## Voice routing', '',
    `Package indexes present ${voiceRouting.counts.packageIndexesValid}/${voiceRouting.counts.packageIndexesValid + voiceRouting.counts.packageIndexesMissing + voiceRouting.counts.packageIndexesInvalid}. Indexed OGG paths verified ${voiceRouting.counts.indexedActionsVerified}/${voiceRouting.counts.indexedActions}. Static fallback verified for ${voiceRouting.counts.staticFallbackSkinsVerified} Skins. ${voiceRouting.counts.noConfirmedVoiceSources} Skins have no confirmed voice source and ${voiceRouting.counts.unknownVoiceSources} have unknown voice coverage.`,
    `Detailed per-action report: ${path.relative(root, voiceRoutingOutputs.markdownPath).replaceAll('\\', '/')}.`,
];
fs.writeFileSync(outputMarkdown, `${lines.join('\n')}\n`);
console.log(JSON.stringify({ json: path.relative(root, outputJson), markdown: path.relative(root, outputMarkdown), skinsAudited: report.skinsAudited, issueCount: report.issues.length, missingCatalogs }, null, 2));
