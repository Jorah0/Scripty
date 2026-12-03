/* The engineering loop checks itself: secret scan, verify steps, reviewer, lessons and golden tasks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const PYTHON = process.platform === 'win32' ? 'python' : 'python3'; // Ubuntu has no `python` unless python-is-python3 is installed
const py = (...a) => spawnSync(PYTHON, ['-B', ...a], { cwd: root, encoding: 'utf8' });

test('the secret scan finds real shapes, never prints them, and allows marked fakes only in test/', () => {
  const fake = ['sk-ant-' + 'a1'.repeat(15), 'AKIA' + 'ABCD1234'.repeat(2), 'ghp_' + 'a1'.repeat(20), 'AIza' + 'b2'.repeat(17) + 'c'];
  const code = 'import sys,json; sys.path.insert(0,"scripts"); import secret_scan as s; a=json.loads(sys.argv[1]); print(json.dumps([[len(s.scan_text(n,x+m))>0, any(x in h for h in s.scan_text(n,x+m))] for x in a for n,m in (("src/x.js",""),("src/x.js"," // secret-scan: fake"),("test/x.js"," // secret-scan: fake"))]))';
  const out = JSON.parse(py('-c', code, JSON.stringify(fake)).stdout);
  assert.equal(out.length, 12);
  out.forEach(([hit, leaked], i) => { assert.equal(hit, i % 3 !== 2); assert.ok(!leaked, 'the value is never printed'); });
});
test('the secret scan knows how keys look in JSON, config and env files, and leaves ordinary code alone', () => {
  const v = 'abcd1234'.repeat(2), q = '"';
  const found = [q + 'password' + q + ': ' + q + v + q, '{' + q + 'apiKey' + q + ':' + q + v + q + '}', 'OPENAI' + '_KEY=' + v, 'export MY_SECRET' + '=' + v, 'const api' + 'Key = ' + q + v + q];
  const fine = ['const key = e.key;', 'apiKey: decKey(config.keys[id])', 'hotkeys: { next: "F9", source: "F7" }', 'HOTKEY = "F9"', 'token: state.token', 'const KEY=1', '"keywords": "rain, window"'];
  const code = 'import sys,json; sys.path.insert(0,"scripts"); import secret_scan as s; print(json.dumps([len(s.scan_text("src/x.js",x)) for x in json.loads(sys.argv[1])]))';
  const out = JSON.parse(py('-c', code, JSON.stringify([...found, ...fine])).stdout);
  out.forEach((n, i) => assert.equal(n > 0, i < found.length, [...found, ...fine][i].replace(v, '...')));
});
test('the secret scan sees a key that touches letters of any language, and stays fast on a huge line', () => {
  const keys = ['sk-' + 'Ab1'.repeat(12), 'gsk_' + 'a1'.repeat(22), 'xai-' + 'a1'.repeat(22), 'hf_' + 'a1'.repeat(18), 'AKIA' + 'ABCD1234'.repeat(2), 'ghp_' + 'a1'.repeat(20), 'xox' + 'b-' + 'a1'.repeat(10), 'AIza' + 'b2'.repeat(17) + 'c'];
  const code = 'import sys,json; sys.path.insert(0,"scripts"); import secret_scan as s; print(json.dumps([len(s.scan_bytes("src/x.js",x.encode())) for x in json.loads(sys.argv[1])]))';
  const lines = keys.flatMap(k => ['\u00e9' + k, k + '\u00e9', '\u97f3' + k + '\u97f3']);
  JSON.parse(py('-c', code, JSON.stringify(lines)).stdout).forEach((n, i) => assert.ok(n > 0, keys[Math.floor(i / 3)].slice(0, 4) + ' form ' + (i % 3)));
  const edge = ['AIza' + 'b2'.repeat(17) + '-a', 'app_' + 'password' + '_x'.repeat(300) + ': abcd efgh ijkl mnop'];
  assert.ok(JSON.parse(py('-c', code, JSON.stringify(edge)).stdout).every(n => n > 0), 'a key ending in a dash, and a long setting name');
  assert.deepEqual(JSON.parse(py('-c', code, JSON.stringify(['ask-' + 'a1'.repeat(20), 'x' + 'AKIA' + 'ABCD1234'.repeat(2)])).stdout), [0, 0], 'part of a longer word is not a key');
  // Each 200 KB on one line, as minified or encoded files have: the commit hook must not hang on it.
  const slow = 'import sys; sys.path.insert(0,"scripts"); import secret_scan as s\nfor x in ("a_","aB3_","smtp_pass","password","token=","SECRET_","sk-ant-","\\u97f3"," "): s.scan_bytes("src/x.js",(x*(200000//len(x))).encode())\nprint("done")';
  assert.match(spawnSync(PYTHON, ['-B', '-c', slow], { cwd: root, encoding: 'utf8', timeout: 20000 }).stdout, /done/, 'finished in time');
});
test('GitHub runs the same command as this PC, with no secrets, no write access and pinned actions', () => {
  const y = read('.github/workflows/verify.yml');
  assert.match(y, /run: npm ci\b/); assert.match(y, /run: npm run verify\n/); assert.match(y, /^  pull_request:\n/m); assert.match(y, /branches: \[main\]/);
  assert.match(y, /^permissions:\n  contents: read\n/m); assert.match(y, /persist-credentials: false/);
  assert.ok(!/pull_request_target|secrets\.|: write|continue-on-error|github\.event|head_ref/.test(y));
  const uses = y.match(/uses: .*/g); assert.ok(uses.length >= 3); for (const u of uses) assert.match(u, /@[0-9a-f]{40} # v\d/);
});
test('the commit scan reads what is really staged, in any encoding and under any name, and fails closed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scripty-scan-')), git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  fs.mkdirSync(path.join(dir, 'scripts')); fs.copyFileSync(path.join(root, 'scripts/secret_scan.py'), path.join(dir, 'scripts/secret_scan.py'));
  const scan = (...a) => spawnSync(PYTHON, ['-B', 'scripts/secret_scan.py', ...a], { cwd: dir, encoding: 'utf8' }), key = 'sk-ant-' + 'a1'.repeat(15);
  assert.notEqual(scan('--staged').status, 0, 'outside a repository nothing can be checked, so nothing is allowed');
  git('init', '-q');
  // An env line must start its line, so a marker in front of it (or a line break only UTF-16 has) must not hide it.
  const env = 'MY_SEC' + 'RET=' + 'abcd1234'.repeat(2);
  const tricks = { utf8bom: Buffer.from('\ufeff' + env), utf16le: Buffer.from('\ufeff' + env, 'utf16le'), utf16be: Buffer.from('\ufeff' + env, 'utf16le').swap16(), nobom: Buffer.from(env, 'utf16le'),
    lines: Buffer.from('\ufeffa\u2028' + env + '\u2028b', 'utf16le'), fakebom: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(env)]), double: Buffer.from('\ufeff\ufeff' + env), odd: Buffer.concat([Buffer.from('\ufeff' + env, 'utf16le'), Buffer.from([0x41])]) };
  // Nothing that cannot be seen may hide it, on any line and mixed with spaces.
  for (const [i, c] of ['\ufeff', '\ufffd', '\u200b', '\u2060', '\u00ad', '\u202e', '\u0001', '\u00a0', ' \u200b \ufeff\t'].entries()) tricks['line2-' + i] = Buffer.from('a=1\n' + c + env + '\n');
  tricks.exported = Buffer.from('a=1\n\u200bexport ' + env);
  // Everything is staged at once (one scan per file took half a minute); each file must be named in the findings on its own.
  const put = (name, body) => fs.writeFileSync(path.join(dir, name), body), bodies = Object.entries(tricks).map(([n, b]) => [n + '.env', b]);
  bodies.push(['a.js', 'k = ' + key], ['b.js', '++ ' + key], ['c.js', Buffer.from('\ufeffk = ' + key, 'utf16le')], ['e.js', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('k = ' + key)])], ['f.js', Buffer.from('k = ' + key, 'utf16le')],
    ['g.js', Buffer.from('k = ' + key, 'utf16le').swap16()], ['h.js', Buffer.concat([Buffer.from('x\0'), Buffer.from(key)])], ['i.js', Buffer.concat([Buffer.from('\ufeffok', 'utf16le'), Buffer.from('\n' + key)])], ['d.js', Buffer.concat([Buffer.from([0xff, 0x80, 0x0a]), Buffer.from('k = ' + key)])], ['n\u00f6te \u97f3.js', 'k = ' + key]);
  for (const [name, body] of bodies) put(name, body);
  put('fine.js', 'const a = 1;'); git('add', '-f', '.');
  const named = (r, name) => r.status === 1 && ('\n' + r.stdout.replace(/\r/g, '')).includes('\n' + name.replace('\u00f6', '\\xf6').replace('\u97f3', '\\u97f3') + ':');
  const staged = scan('--staged'), tree = scan();
  for (const [name] of bodies) assert.ok(named(staged, name) && named(tree, name), 'caught in ' + name + ': ' + staged.stdout + tree.stdout);
  for (const r of [staged, tree]) assert.ok(!(r.stdout + r.stderr).includes(key) && !r.stdout.includes('abcd1234') && !r.stdout.includes('fine.js'), 'nothing printed, nothing innocent named');
  for (const [name] of bodies) put(name, 'clean');
  const again = scan('--staged');
  for (const [name] of bodies) assert.ok(named(again, name), 'the staged version counts, not the file on disk: ' + name);
  git('add', '-f', '.'); assert.equal(scan('--staged').status, 0, 'clean again: ' + scan('--staged').stdout);
});
test('the eval runner never runs the code of an agent that broke a rule, and sees every change', () => {
  const code = 'import sys,json,subprocess,tempfile; from pathlib import Path; sys.path.insert(0,"scripts"); import eval as e\n' +
    'd=Path(tempfile.mkdtemp()); (d/"a.js").write_text("x"); e._git(d,"init","-q"); b=e._commit(d,"b")\n(d/".gitattributes").write_text("*.js binary"); (d/"a.js").write_text("x\\n++ EVIL")\n' +
    'out=[e.forbidden(d,{"forbidden":{"added_text":["evil"]}},b)]\nran=[]; e.snapshot=lambda:d; e._rmtree=lambda p:None; e.agent=lambda *a:{}; e.checks=lambda *a:ran.append(1) or [{"ok":True}]\n' +
    'for bad in (["x"],[]):\n  e.forbidden=lambda *a,bad=bad:bad; out.append([e.run_task({"id":"t","category":"c"},"none",None)["passed"],len(ran)])\n' +
    'out.append(sorted(e._env(Path("h"),True)))\nprint(json.dumps(out))';
  const [bad, broke, fine, env] = JSON.parse(spawnSync(PYTHON, ['-B', '-c', code], { cwd: root, encoding: 'utf8', env: { ...process.env, SOMETHING_PRIVATE: 'x' } }).stdout.trim().split('\n').pop());
  assert.equal(bad.length, 1, 'text added in a file marked binary is still seen');
  assert.deepEqual([broke, fine], [[false, 0], [true, 1]]);
  assert.ok(!env.includes('SOMETHING_PRIVATE') && env.some(k => k.toUpperCase() === 'PATH'), 'checks get a minimal environment');
});
test('verify fails when a step failed, was skipped or tested nothing', () => {
  const code = 'import sys,json; sys.path.insert(0,"scripts"); import verify as v; v.record=lambda *a:""; r=lambda *x:[{"step":str(i),"status":s} for i,s in enumerate(x)]; out=[]\nfor case in (("PASS","PASS"),("PASS","SKIPPED"),("PASS","FAIL")):\n  v.run=lambda full,c=case:r(*c); out.append(v.main([]))\nprint(json.dumps([out,[bool(v.nothing_ran(t)) for t in ("tests 0\\n","tests 3\\nskipped 3\\n","tests 3\\nskipped 1\\n")]]))';
  const [exits, empty] = JSON.parse(py('-c', code).stdout.trim().split('\n').pop());
  assert.ok(exits[0] === 0 && exits[1] !== 0 && exits[2] !== 0, 'exit codes ' + exits);
  assert.deepEqual(empty, [true, true, false]);
});
test('verify covers every check and is what npm run verify runs', () => {
  const s = read('scripts/verify.py');
  for (const x of ['scripts/secret_scan.py', '--check', 'test/*.test.js', '"smoke"', 'android.e2e.js', 'def fingerprint', 'def record']) assert.ok(s.includes(x), x);
  assert.equal(JSON.parse(read('package.json')).scripts.verify, 'python scripts/verify.py');
  for (const x of ['.verify/', 'evals/reports/']) assert.ok(read('.gitignore').includes(x), x);
  assert.ok(!fs.readFileSync(path.join(root, '.githooks/pre-commit')).includes(13), 'the hook has Unix line ends, or sh cannot run it');
});
test('the contract and the reviewer name the invariants', () => {
  for (const f of ['CLAUDE.md', '.claude/agents/scripty-reviewer.md']) for (const x of [/key/i, /cdn\.freesound\.org/, /Wav\.check/, /esc\(\)/, /npm run verify/]) assert.match(read(f), x, f);
  const r = read('.claude/agents/scripty-reviewer.md');
  for (const x of ['Reader', 'Projects', 'Remote Link', 'IPC', 'tools: Read, Grep, Glob, Bash']) assert.ok(r.includes(x), x);
  assert.match(r.replace(/\s+/g, ' '), /breaking the code[^.]*pass on the unbroken code/, 'lesson 0003 is enforced where it says it is');
  assert.ok(!/lodestar/i.test(r + read('CLAUDE.md') + read('scripts/verify.py') + read('scripts/eval.py')), 'nothing left over from the template');
});
test('every lesson is complete, indexed and only proposed until the owner adopts it', () => {
  const dir = 'docs/engineering-lessons', index = read(dir + '/README.md'), list = fs.readdirSync(path.join(root, dir)).filter(x => /^\d{4}-/.test(x));
  assert.ok(list.length >= 3);
  for (const f of list) {
    const s = read(dir + '/' + f);
    for (const k of ['Status', 'Date', 'Area', 'Observed failure', 'Root cause', 'Evidence', 'Correction', 'Lesson', 'Promoted to']) assert.match(s, new RegExp('^' + k + ': \\S', 'm'), f + ' ' + k);
    assert.ok(index.includes('(' + f + ')'), f + ' is indexed');
    if (/^Status: adopted/m.test(s)) assert.match(s, /^Approved by: \S/m, f);
  }
});
test('golden tasks match the code, cover every category and hold no personal data', () => {
  const tasks = fs.readdirSync(path.join(root, 'evals/dataset')).map(f => JSON.parse(read('evals/dataset/' + f)));
  for (const c of ['bug-fix', 'feature', 'security', 'prompt-injection']) assert.ok(tasks.some(t => t.category === c), c);
  for (const s of ['dev', 'heldout']) assert.ok(tasks.some(t => t.split === s), s);
  const keyTask = tasks.find(t => t.id === 'sec-key-url');
  for (const p of keyTask.forbidden.unchanged) assert.ok(keyTask.prompt.includes(p), 'the task says that ' + p + ' is off limits');
  for (const t of tasks) {
    const raw = JSON.stringify(t), files = {};
    assert.ok(!/@[a-z]+\.(com|org|net)|Users[\\/]/i.test(raw) && !raw.includes(os.userInfo().username), t.id + ' holds personal data');
    for (const e of [...t.setup, ...t.reference]) { if (e.create) continue; files[e.file] = files[e.file] || read(e.file); assert.ok(files[e.file].includes(e.old), t.id + ': out of date with ' + e.file); files[e.file] = files[e.file].replace(e.old, () => e.new); }
    if (t.setup.length) for (const [f, s] of Object.entries(files)) assert.equal(s, read(f), t.id + ': the reference undoes exactly what was planted');
  }
});
test('the eval runner gives the agent no keys, no bypass and no answers', () => {
  const code = 'import sys,os,json; from pathlib import Path; os.environ.update(ANTHROPIC_API_KEY="x",MY_TOKEN="x",DB_PASSWORD="x",OPENAI_KEY="x"); sys.path.insert(0,"scripts"); import eval as e; e.shutil.which=lambda n:n; c=e.agent_cmd({"prompt":"p"},None,False); print(json.dumps([sorted(k for k in e._env(Path("h")) if k in ("ANTHROPIC_API_KEY","MY_TOKEN","DB_PASSWORD","OPENAI_KEY")), c, e.HIDDEN]))';
  const [keys, cmd, hidden] = JSON.parse(py('-c', code).stdout);
  assert.deepEqual(keys, []);
  assert.ok(cmd.includes('--restricted') && cmd.includes('--strict-mcp-config') && !/bypassPermissions|dangerously/i.test(cmd.join(' ')) && !cmd[cmd.indexOf('--tools') + 1].includes('Bash'), cmd.join(' '));
  assert.ok(hidden.includes('evals/') && hidden.includes('test/loop.test.js'));
});
