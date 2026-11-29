/* The engineering loop checks itself: secret scan, verify steps, reviewer, lessons and golden tasks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const py = (...a) => spawnSync('python', ['-B', ...a], { cwd: root, encoding: 'utf8' });

test('the secret scan finds real shapes, never prints them, and allows marked fakes only in test/', () => {
  const fake = ['sk-ant-' + 'a1'.repeat(15), 'AKIA' + 'ABCD1234'.repeat(2), 'ghp_' + 'a1'.repeat(20), 'AIza' + 'b2'.repeat(17) + 'c'];
  const code = 'import sys,json; sys.path.insert(0,"scripts"); import secret_scan as s; a=json.loads(sys.argv[1]); print(json.dumps([[len(s.scan_text(n,x+m))>0, any(x in h for h in s.scan_text(n,x+m))] for x in a for n,m in (("src/x.js",""),("src/x.js"," // secret-scan: fake"),("test/x.js"," // secret-scan: fake"))]))';
  const out = JSON.parse(py('-c', code, JSON.stringify(fake)).stdout);
  assert.equal(out.length, 12);
  out.forEach(([hit, leaked], i) => { assert.equal(hit, i % 3 !== 2); assert.ok(!leaked, 'the value is never printed'); });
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
  for (const t of tasks) {
    const raw = JSON.stringify(t), files = {};
    assert.ok(!/@[a-z]+\.(com|org|net)|Users[\\/]/i.test(raw) && !raw.includes(os.userInfo().username), t.id + ' holds personal data');
    for (const e of [...t.setup, ...t.reference]) { if (e.create) continue; files[e.file] = files[e.file] || read(e.file); assert.ok(files[e.file].includes(e.old), t.id + ': out of date with ' + e.file); files[e.file] = files[e.file].replace(e.old, () => e.new); }
    if (t.setup.length) for (const [f, s] of Object.entries(files)) assert.equal(s, read(f), t.id + ': the reference undoes exactly what was planted');
  }
});
test('the eval runner gives the agent no keys, no bypass and no answers', () => {
  const code = 'import sys,os,json; from pathlib import Path; os.environ.update(ANTHROPIC_API_KEY="x",MY_TOKEN="x",DB_PASSWORD="x"); sys.path.insert(0,"scripts"); import eval as e; e.shutil.which=lambda n:n; c=e.agent_cmd({"prompt":"p"},None,False); print(json.dumps([sorted(k for k in e._env(Path("h")) if k in ("ANTHROPIC_API_KEY","MY_TOKEN","DB_PASSWORD")), c, e.HIDDEN]))';
  const [keys, cmd, hidden] = JSON.parse(py('-c', code).stdout);
  assert.deepEqual(keys, []);
  assert.ok(cmd.includes('--restricted') && cmd.includes('--strict-mcp-config') && !/bypassPermissions|dangerously/i.test(cmd.join(' ')) && !cmd[cmd.indexOf('--tools') + 1].includes('Bash'), cmd.join(' '));
  assert.ok(hidden.includes('evals/') && hidden.includes('test/loop.test.js'));
});
