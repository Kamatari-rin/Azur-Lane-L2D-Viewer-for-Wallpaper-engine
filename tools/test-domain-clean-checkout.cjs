const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repositoryRoot = path.resolve(__dirname, '..');
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alr089-clean-domain-'));
const files = [
    'package.json',
    'package-lock.json',
    'tsconfig.domain.json',
    'src/domain/contracts.ts',
    'src/domain/index.ts',
    'src/domain/legacy-catalogs.ts',
    'src/domain/repository.ts',
    'tests/domain-catalogs.test.cjs',
];

function runNpm(args) {
    const executable = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const result = spawnSync(executable, args, {
        cwd: temporaryRoot,
        encoding: 'utf8',
        env: process.env,
        shell: process.platform === 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(`npm ${args.join(' ')} failed with ${result.signal || `exit code ${result.status}`}`);
    }
}

try {
    for (const relativePath of files) {
        const sourcePath = path.join(repositoryRoot, relativePath);
        const destinationPath = path.join(temporaryRoot, relativePath);
        fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
        fs.copyFileSync(sourcePath, destinationPath);
    }

    if (fs.existsSync(path.join(temporaryRoot, 'assets'))) {
        throw new Error('clean-checkout fixture unexpectedly contains assets/');
    }

    runNpm(['ci']);

    const localTypeScript = path.join(temporaryRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    if (!fs.existsSync(localTypeScript)) {
        throw new Error('npm ci did not install the local TypeScript compiler');
    }
    process.stdout.write(`Using temporary local TypeScript: ${localTypeScript}\n`);

    runNpm(['run', 'test:domain']);
} catch (error) {
    process.stderr.write(`${error.stack || error}\n`);
    process.exitCode = 1;
} finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
}
