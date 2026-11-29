const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { needsInstall, needsElectron } = require('../build/ensure-deps.js');

test('installs when node_modules is missing or older than the lockfile, not when it is current', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-deps-'));
  const lock = path.join(root, 'package-lock.json'), marker = path.join(root, 'node_modules', '.package-lock.json');
  fs.writeFileSync(lock, '{}');
  assert.equal(needsInstall(root), true, 'no node_modules');
  fs.mkdirSync(path.dirname(marker));
  fs.writeFileSync(marker, '{}');
  fs.utimesSync(lock, new Date(), new Date(Date.now() + 60000)); // lockfile changed after the last install
  assert.equal(needsInstall(root), true, 'stale install');
  fs.utimesSync(marker, new Date(), new Date(Date.now() + 120000));
  assert.equal(needsInstall(root), false, 'current install');
  assert.equal(needsElectron(root), false, 'nothing to finish when the package is not there');
  const el = path.join(root, 'node_modules', 'electron'); fs.mkdirSync(el); fs.writeFileSync(path.join(el, 'install.js'), '');
  assert.equal(needsElectron(root), true, 'npm ci leaves Electron without its program');
  fs.writeFileSync(path.join(el, 'path.txt'), 'electron.exe');
  assert.equal(needsElectron(root), false, 'already downloaded');
  fs.rmSync(root, { recursive: true, force: true });
});
