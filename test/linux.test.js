/* What Scripty does differently on Linux. Each branch is asked for both OSes, so Windows keeps doing what it did. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const D = require('../src/core/desktop.js');
const L = require('../src/core/modellab.js');
const root = path.join(__dirname, '..'), pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('Linux turns on the speech-dispatcher voices the table read speaks with; Windows gets no extra switch', () => {
  assert.deepEqual(D.switches('linux'), ['enable-speech-dispatcher']);
  assert.deepEqual(D.switches('win32'), []);
});

test('start at sign-in on Linux is one desktop entry that runs this program, and turning it off removes it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-autostart-')), f = path.join(dir, 'autostart', 'scripty.desktop');
  try {
    D.setAutostart(f, '/opt/My Apps/Scripty "x" $HOME `y` 100%\\.AppImage');
    const text = fs.readFileSync(f, 'utf8');
    assert.match(text, /^\[Desktop Entry\]\nType=Application\nName=Scripty\n/);
    // quoted per argument (\" \$ \` \\), then the string escape doubles each backslash, and % is %%
    assert.ok(text.includes('\nExec="/opt/My Apps/Scripty \\\\"x\\\\" \\\\$HOME \\\\`y\\\\` 100%%\\\\\\\\.AppImage" --autostart\n'), text);
    D.setAutostart(f, '');
    assert.ok(!fs.existsSync(f), 'off removes the entry');
    D.setAutostart(f, ''); // already off: nothing to do, no error
    assert.throws(() => D.setAutostart(f, '/opt/a\nExec=evil'), /line break/);
    assert.ok(!fs.existsSync(f), 'a refused path writes nothing');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('npm start and the self-check start Electron on any OS; Linux has its own package and Windows keeps its own', () => {
  for (const s of ['start', 'smoke']) assert.ok(!/\bset /.test(pkg.scripts[s]) && pkg.scripts[s].startsWith('node build/electron.js .'), s + ': ' + pkg.scripts[s]);
  assert.equal(pkg.scripts['dist:linux'], 'electron-builder --linux AppImage');
  assert.equal(pkg.scripts['predist:linux'], pkg.scripts.predist, 'dependencies are checked before the Linux build too');
  assert.deepEqual(pkg.build.linux.target, ['AppImage']);
  assert.equal(pkg.scripts.dist, 'electron-builder --win nsis portable');
});

test('the Electron starter clears ELECTRON_RUN_AS_NODE, as `set ELECTRON_RUN_AS_NODE=` did in cmd', { skip: !fs.existsSync(path.join(root, 'node_modules', 'electron', 'dist')) && 'Electron is not installed (npm ci, then node node_modules/electron/install.js)' }, () => {
  const r = spawnSync(process.execPath, ['build/electron.js', '--version'], { cwd: root, encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'v' + require('electron/package.json').version, 'Electron itself answered, not Node');
});

test('the training kit on Linux is a bash script that stops at the first failure; Windows keeps run.ps1', () => {
  const kits = [L.trainingKit({ mode: 'scratch', design: L.PRESETS.proof, name: 'p', platform: 'linux' }), L.trainingKit({ mode: 'lora', base: 'a/b', name: 'p', platform: 'linux' })];
  for (const kit of kits) {
    assert.ok(kit['run.sh'] && !kit['run.ps1']);
    assert.match(kit['run.sh'], /^#!\/usr\/bin\/env bash\nset -euo pipefail\n/);
    assert.ok(kit['run.sh'].includes('ollama create scripty-p -f Modelfile') && kit['run.sh'].includes('.venv/bin/python') && kit['run.sh'].includes('whl/cu128'));
    assert.ok(kit['run.sh'].includes('[ -x .venv/bin/pip ] || python3 -m venv --clear .venv'), 'a .venv left without pip by a first try is made again');
    assert.ok(!/\.exe|powershell|\$env:/i.test(kit['run.sh'] + kit['README.md']), 'nothing of Windows in the Linux kit');
    assert.ok(kit['README.md'].includes('bash run.sh') && kit['README.md'].includes('export LLAMA_CPP='));
    for (const [f, body] of Object.entries(kit)) assert.ok(!/__[A-Z]+__/.test(body), f + ' has an unfilled placeholder');
    if (process.platform !== 'win32') {
      const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sh-')), 'run.sh');
      fs.writeFileSync(f, kit['run.sh']);
      const r = spawnSync('bash', ['-n', f], { encoding: 'utf8' });
      assert.equal(r.status, 0, 'bash parse errors: ' + r.stderr);
    }
  }
  for (const platform of ['win32', undefined]) {
    const kit = L.trainingKit({ mode: 'scratch', design: L.PRESETS.proof, name: 'p', platform });
    assert.ok(kit['run.ps1'] && !kit['run.sh'] && kit['README.md'].includes('powershell -ExecutionPolicy Bypass -File run.ps1'), String(platform));
  }
});
