import { spawnSync } from 'node:child_process';

const files = [
  'tests/render.test.mjs',
  'tests/flow.test.mjs',
  'tests/features.test.mjs',
  'tests/gif.test.mjs',
  'tests/a11y.test.mjs',
  'tests/studio.test.mjs',
  'tests/templates-new.test.mjs',
  'tests/section13.test.mjs',
  'tests/assets.test.mjs',
  'tests/case-sensitivity.test.mjs',
  'tests/local-smoke.test.mjs',
  'tests/contrast.mjs',
];

let failed = 0;
for (const f of files) {
  console.log(`\n=== ${f} ===`);
  const r = spawnSync(process.execPath, [f], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}
console.log(failed ? `\n${failed} file tes GAGAL` : '\nSEMUA FILE TES LULUS');
process.exit(failed ? 1 : 0);
