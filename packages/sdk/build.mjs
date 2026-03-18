import * as esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const shared = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  sourcemap: true,
  minify: true,
  treeShaking: true,
  target: ['es2020'],
  // rrweb is bundled in (no external)
  logLevel: 'info',
};

const esmBuild = {
  ...shared,
  format: 'esm',
  outfile: 'dist/galacha.esm.js',
};

const umdBuild = {
  ...shared,
  format: 'iife',
  globalName: 'Galacha',
  outfile: 'dist/galacha.umd.js',
  footer: {
    // Make the IIFE export work as a UMD module
    js: `if(typeof module==="object"&&module.exports){module.exports=Galacha}`,
  },
};

async function build() {
  if (isWatch) {
    const esmCtx = await esbuild.context(esmBuild);
    const umdCtx = await esbuild.context(umdBuild);
    await Promise.all([esmCtx.watch(), umdCtx.watch()]);
    console.log('Watching for changes...');
  } else {
    await Promise.all([esbuild.build(esmBuild), esbuild.build(umdBuild)]);
  }
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
