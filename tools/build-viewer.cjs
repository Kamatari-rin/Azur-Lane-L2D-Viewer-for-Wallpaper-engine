const esbuild = require('esbuild');

esbuild.buildSync({
    entryPoints: ['src/viewer/bootstrap.ts'],
    outfile: 'js/viewer-runtime.js',
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    sourcemap: false,
    legalComments: 'none',
});
require('./dock-local-models.cjs')();
