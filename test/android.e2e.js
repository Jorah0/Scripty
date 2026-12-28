/* End-to-end test of the real Scripty Remote APK on an Android emulator against a real Remote Link server.
   Run: npm run test:android            (headless emulator, shut down afterwards)
        npm run test:android -- --show  (emulator window stays open so you can watch and keep using it)
   Needs android/dist/Scripty-Remote.apk (npm run android). Not part of npm test: it boots a whole phone. */
'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRemote } = require('../src/core/remote.js');

const SHOW = process.argv.includes('--show');
const ADB = path.join(process.env.LOCALAPPDATA || '', 'ScriptyToolchain', 'sdk', 'platform-tools', 'adb.exe');
const [maj, min, pat] = require('../package.json').version.split('.').map(Number);
const VERSION_CODE = maj * 10000 + min * 100 + pat; // same formula as android/app/build.gradle
const wait = ms => new Promise(r => setTimeout(r, ms));
let serial = '';
const adb = (...a) => execFileSync(ADB, ['-s', serial, ...a.map(String)], { encoding: 'utf8', timeout: 60000 });

async function until(fn, what, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('Timed out waiting for: ' + what);
    await wait(700);
  }
}
// The on-screen UI (native views and the WebView's page, via accessibility) as { label, x, y } nodes.
function screen() {
  adb('shell', 'rm', '-f', '/sdcard/ui.xml'); // a failed dump must not leave the previous screen to match against
  try { adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); } catch { return []; } // Android could not look just now (an animation, a restart of its own): ask again
  const xml = adb('exec-out', 'cat', '/sdcard/ui.xml');
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const get = k => ((n.match(new RegExp(' ' + k + '="([^"]*)"')) || [])[1] || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const b = (get('bounds').match(/\d+/g) || [0, 0, 0, 0]).map(Number);
    return { label: [get('text'), get('content-desc'), get('resource-id'), get('hint')].join(' | '), x: (b[0] + b[2]) >> 1, y: (b[1] + b[3]) >> 1 };
  });
}
const find = (re, ms) => until(() => screen().find(n => re.test(n.label)), 'on screen: ' + re, ms);
async function tap(re) { const n = await find(re); adb('shell', 'input', 'tap', n.x, n.y); return n; }

async function main() {
  assert.ok(fs.existsSync(ADB), 'Android toolchain missing: run npm run android, then npm run emulator once');
  const commands = [];
  let devices = [];
  const remote = createRemote({
    staticDir: path.join(__dirname, '..', 'src'),
    onCommand: c => commands.push(c.type),
    loadDevices: () => devices,
    saveDevices: d => { devices = d; },
  });
  remote.setState({ title: 'Emulator e2e', type: 'YouTube', seconds: 30, target: 60, words: 80, editorMode: 'edit', prompter: {} });
  const { port } = await remote.start(0);
  const host = '10.0.2.2:' + port; // the emulator's address for this PC
  const steps = [];
  const step = async (name, fn) => { process.stdout.write('  ' + name + ' ... '); await fn(); steps.push(name); console.log('ok'); };

  let started = false; // only an emulator this run booted is ever shut down
  try {
    console.log('Booting the emulator and installing the APK (first run can take a few minutes)...');
    const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, '..', 'android', 'emulator.ps1'),
      '-Url', 'http://' + host + '/?pair=' + remote.status().pairToken, '-Fresh', ...(SHOW ? [] : ['-Headless'])], { encoding: 'utf8', timeout: 15 * 60000, maxBuffer: 64 * 1024 * 1024 });
    const last = out.trim().split(/\r?\n/).pop();
    serial = (last.match(/^emulator-\d+/) || [])[0];
    started = / started$/.test(last); // emulator.ps1 shuts down its own emulator itself if setup fails
    assert.ok(serial, 'emulator.ps1 did not report a device:\n' + out);
    console.log('Testing on ' + serial);

    await step('links from a scanned pairing QR (deep link into the app)', () => until(() => devices.length === 1, 'device linked', 60000));
    await step('reports its app version to the desktop (native user agent)', () => until(() => devices[0].appVersion === VERSION_CODE, 'appVersion ' + VERSION_CODE));
    await step('holds a live connection', () => until(() => remote.status().online.includes(devices[0].id), 'device online'));
    await step('shows the desktop state', () => find(/Emulator e2e/));
    await step('a tap sends a command to the desktop', async () => { await tap(/Save snapshot/); await until(() => commands.includes('snapshot'), 'snapshot command'); });
    await step('the page sees the native app bridge', async () => { await tap(/Projects/); await find(new RegExp('version code ' + VERSION_CODE)); });
    await step('Back opens the native connect screen with the saved PC', async () => {
      adb('shell', 'input', 'keyevent', 4);
      await find(/PC address/);
      await find(new RegExp(host.replace(/\./g, '\\.')));
    });
    await step('Connect reopens the remote, still linked', async () => { await tap(/^Connect \|/); await find(/Emulator e2e|Projects/); });
    // After a recreation uiautomator's view of the page stays behind what is drawn in about 4 of 10 cases, so these steps go by what reaches the PC.
    await step('recreated by Android, it stays linked and works, with one connection and the same code', async () => {
      await tap(/Control/);
      const code = remote.status().code, save = await find(/Save snapshot/);
      for (const night of ['yes', 'no']) { // a change the app does not handle itself
        adb('shell', 'cmd', 'uimode', 'night', night);
        await wait(4000);
        await until(() => remote.status().clients === 1, 'one open connection, not ' + remote.status().clients);
        commands.length = 0;
        await until(async () => { adb('shell', 'input', 'tap', save.x, save.y); await wait(500); return commands.includes('snapshot'); }, 'a tap after being recreated');
      }
      assert.equal(devices.length, 1);
      assert.equal(remote.status().code, code, 'opening the old link again counted as guessing');
    });
    await step('relaunch remembers the PC and stays linked', async () => {
      adb('shell', 'am', 'force-stop', 'app.scripty.remote');
      await until(() => !remote.status().online.length, 'connection closed by force-stop');
      adb('shell', 'am', 'start', '-W', '-n', 'app.scripty.remote/.MainActivity');
      await until(() => remote.status().online.includes(devices[0].id), 'device back online', 45000);
    });
    await step('unlinking on the desktop sends the phone back to pairing', async () => { remote.revoke(devices[0].id); await find(/Link device/); });
    await step('links again by typing the 6-digit code', async () => {
      await tap(/pair-code/);
      adb('shell', 'input', 'text', remote.status().code);
      adb('shell', 'input', 'keyevent', 66); // Enter submits, like the Link button
      await until(() => devices.length === 1, 'device linked by code');
      await find(/Emulator e2e|Save snapshot/);
    });
    await step('recreated after changing to another PC, it stays with that PC', async () => {
      let asked = 0;
      const other = http.createServer((q, r) => { if (q.url === '/') asked++; r.end('<!doctype html><h1>Other PC</h1>'); });
      await new Promise(r => other.listen(0, '0.0.0.0', r));
      try {
        adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', "'http://" + host + '/?pair=' + remote.status().pairToken + "'", '-n', 'app.scripty.remote/.MainActivity');
        await until(() => remote.status().online.length, 'the scanned link opened');
        await wait(2000);
        await until(async () => { adb('shell', 'input', 'keyevent', 4); await wait(1500); return screen().some(n => /PC address/.test(n.label)); }, 'the connect screen');
        await tap(/10\.0\.2\.2:\d+/);
        adb('shell', 'input', 'keyevent', 123);
        for (let i = 0; i < 24; i++) adb('shell', 'input', 'keyevent', 67);
        adb('shell', 'input', 'text', '10.0.2.2:' + other.address().port);
        adb('shell', 'input', 'keyevent', 66);
        await until(() => asked && !remote.status().online.length, 'the other PC is asked for its page');
        const before = asked;
        adb('shell', 'cmd', 'uimode', 'night', 'yes');
        await until(() => asked > before || remote.status().online.length, 'the recreated app asks for a page');
        await wait(2000);
        assert.equal(remote.status().online.length, 0, 'it went back to the first PC');
        assert.ok(asked > before);
      } finally { other.closeAllConnections(); other.close(); }
    });
    await step('a link to another PC asks first, and Back never returns to the PC before it', async () => {
      let asked = 0, status = 200;
      const other = http.createServer((q, r) => { if (q.url.startsWith('/?')) asked++; r.statusCode = status; r.end('<!doctype html><h1>Other PC</h1>'); });
      await new Promise(r => other.listen(0, '0.0.0.0', r));
      const open = at => adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', "'http://" + at + "/?x=1'", '-n', 'app.scripty.remote/.MainActivity');
      const there = '10.0.2.2:' + other.address().port, gone = () => until(() => !screen().some(n => /Switch to/.test(n.label)), 'the question to go');
      try {
        open(host); await find(/Switch to/); await tap(/^switch \|/i); // the step before this one left it with another PC
        await until(() => remote.status().online.length, 'back at the first PC');
        open(there); await find(/Switch to/); assert.equal(asked, 0, 'opened before the answer'); assert.ok(remote.status().online.length);
        await tap(/^cancel \|/i); await gone();
        adb('shell', 'cmd', 'uimode', 'night', 'no'); await wait(4000);
        await until(() => remote.status().clients === 1, 'the recreated app is with the first PC');
        assert.equal(asked, 0); assert.ok(!screen().some(n => /Switch to/.test(n.label)), 'a refused link asks again');
        open(there); await tap(/^switch \|/i); await until(() => asked && !remote.status().online.length, 'the other PC is asked for its page');
        adb('shell', 'input', 'keyevent', 4); await find(/PC address/); await wait(2000);
        assert.equal(remote.status().online.length, 0, 'Back opened the first PC');
        status = 500; await tap(/^Connect \|/); await find(/answered, but not with Scripty Remote/);
      } finally { other.closeAllConnections(); other.close(); }
    });
    console.log('\nAndroid e2e passed: ' + steps.length + ' checks on the real APK.');
  } catch (e) {
    if (serial) {
      const shot = path.join(os.tmpdir(), 'scripty-android-e2e-failure.png');
      try { fs.writeFileSync(shot, execFileSync(ADB, ['-s', serial, 'exec-out', 'screencap', '-p'])); console.error('\nScreenshot of the failure: ' + shot); } catch (err) { console.error('No screenshot: ' + err.message); }
      try { console.error('On screen: ' + screen().map(n => n.label).filter(l => /[^ |]/.test(l)).join('; ').slice(0, 600)); } catch (err) { console.error('No view of the screen: ' + err.message); }
    }
    console.error('\nFAILED: ' + e.message);
    process.exitCode = 1;
  } finally {
    await remote.stop();
    if (started && !SHOW) { try { adb('emu', 'kill'); } catch { /* already gone */ } }
  }
}
main();
