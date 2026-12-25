const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repositoryRoot = path.resolve(__dirname, '..');
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alr089-clean-domain-'));
const files = [
    'package.json',
    'tsconfig.domain.json',
    'src/domain/contracts.ts',
    'src/domain/index.ts',
    'src/domain/legacy-catalogs.ts',
    'tests/domain-catalogs.test.cjs',
];

try {
    for (const relativePath of files) {
        const sourcePath = path.join(repositoryRoot, relativePath);
        const destinationPath = path.join(temporaryRoot, relativePath);
        fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
        fs.copyFileSync(sourcePath, destinationPath);
    }

    const executable = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const result = spawnSync(executable, ['run', 'test:domain'], {
        cwd: temporaryRoot,
        encoding: 'utf8',
        env: process.env,
        shell: process.platform === 'win32',
    });
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = result.status || 1;
} finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
}
