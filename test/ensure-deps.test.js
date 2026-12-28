const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { needsInstall } = require('../build/ensure-deps.js');

test('installs when node_modules is missing or older than the lockfile, not when it is current', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-deps-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const lock = path.join(root, 'package-lock.json'), marker = path.join(root, 'node_modules', '.package-lock.json');
  fs.writeFileSync(lock, '{}');
  assert.equal(needsInstall(root), true, 'no node_modules');
  fs.mkdirSync(path.dirname(marker));
  fs.writeFileSync(marker, '{}');
  fs.utimesSync(lock, new Date(), new Date(Date.now() + 60000)); // lockfile changed after the last install
  assert.equal(needsInstall(root), true, 'stale install');
  fs.utimesSync(marker, new Date(), new Date(Date.now() + 120000));
  assert.equal(needsInstall(root), false, 'current install');
  fs.mkdirSync(path.join(root, 'build')); fs.copyFileSync(path.join(__dirname, '../build/ensure-deps.js'), path.join(root, 'build/ensure-deps.js'));
  const run = () => spawnSync(process.execPath, [path.join(root, 'build/ensure-deps.js')], { encoding: 'utf8' }).status;
  assert.equal(run(), 0, 'no Electron package: nothing to finish');
  const el = path.join(root, 'node_modules', 'electron'), done = path.join(el, 'done'); fs.mkdirSync(el);
  fs.writeFileSync(path.join(el, 'install.js'), "require('fs').writeFileSync(require('path').join(__dirname, 'done'), '')");
  for (const left of [[], ['path.txt']]) { // Electron's own script decides what is missing: npm ci leaves everything, a broken download leaves part
    for (const f of left) fs.writeFileSync(path.join(el, f), 'electron.exe');
    fs.rmSync(done, { force: true }); assert.equal(run(), 0); assert.ok(fs.existsSync(done), 'Electron can finish its download with ' + (left[0] || 'nothing') + ' there');
  }
  fs.writeFileSync(path.join(el, 'install.js'), 'process.exit(1)'); assert.notEqual(run(), 0, 'a failed download is not ignored');
});
