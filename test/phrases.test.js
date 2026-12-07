/* The phrase designer: what is asked, how a reply is read, and that no generation is ever lost. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Ph = require('../src/core/phrases.js');
const set = (id, at, more) => ({ id: 'set-' + id + '-00', at, ai: 'X', kind: 'flirt', level: 2, length: 'one', count: 5, lines: ['Hi ' + id], ...more });

test('every kind asks for itself, and every strength for its own', () => {
  const said = new Set();
  for (const kind of Object.keys(Ph.KINDS)) for (const level of [0, 1, 2, 3, 4, 5]) {
    const p = Ph.buildPrompt({ kind, level, custom: 'smug' });
    said.add(p.user); assert.ok(p.user.includes(kind === 'custom' ? 'smug' : Ph.KINDS[kind][2]) && p.user.includes(Ph.KINDS[kind][4]), kind);
    assert.equal(/evenly from 1 to 5/.test(p.user), level === 0); assert.equal(p.user.includes('at ' + level + ' of 5'), level > 0);
  }
  assert.equal(said.size, Object.keys(Ph.KINDS).length * 6);
  for (const k of ['praise', 'degrade', 'flirt', 'affection']) assert.ok(Ph.KINDS[k], k);
});
test('the details reach the prompt only when there are any', () => {
  const full = Ph.buildPrompt({ kind: 'praise', by: 'Sam', about: 'a tired friend', length: 'few', count: 20 }, { language: 'French', rating: 'Teen', avoid: ['Old one'] }).user;
  for (const x of ['20 different', 'Spoken by: Sam', 'a tired friend', '2 to 5 words', 'Language: French', 'Content rating: Teen', '- Old one']) assert.ok(full.includes(x), x);
  const bare = Ph.buildPrompt({ kind: 'praise' }).user; for (const x of ['Spoken by', 'To whom', 'Language', 'rating', 'repeat']) assert.ok(!bare.includes(x), x);
});
test('junk options fall back, good ones stay', () => {
  const d = Ph.options(); for (const bad of [null, 5, 'x', { kind: 'constructor', level: 9, length: '__proto__', count: 1e9, by: {}, about: 7 }, { level: '3' }]) assert.deepEqual(Ph.options(bad), d);
  const good = { kind: 'degrade', kinds: ['degrade', 'flirt'], mode: 'emote', level: 0, length: 'two', count: 20, custom: 'c', by: 'b', about: 'a', forms: [{ name: 'Q', how: '' }] }; assert.deepEqual(Ph.options(good), good);
  for (const bad of [{ mode: 'constructor' }, { mode: 'EMOTE' }, { mode: 1 }]) assert.equal(Ph.options(bad).mode, 'say');
});
test('several kinds: kept in the order picked, once each; the first is the kind; settings from before kinds still read', () => {
  assert.deepEqual(Ph.options({ kinds: ['tease', 'x', 'constructor', 'praise', 'tease'] }).kinds, ['tease', 'praise']); assert.equal(Ph.options({ kinds: ['tease', 'praise'] }).kind, 'tease');
  assert.deepEqual(Ph.options({ kind: 'flirt' }).kinds, ['flirt'], 'only kind: from an older version, or a stored set');
  for (const bad of [{ kinds: [] }, { kinds: 'praise' }, { kinds: ['nope'] }]) assert.deepEqual(Ph.options(bad).kinds, ['praise']);
  assert.deepEqual(Ph.cleanSet(set('k', 1)).kinds, ['flirt']); assert.deepEqual(Ph.cleanSet(set('k', 1, { kinds: ['praise', 'tease', 'scold'] })).kinds, ['flirt'], 'a stored set is one kind, so More makes one'); assert.equal(Ph.cleanSet(set('k', 1)).mode, 'say', 'a set from before modes was said aloud');
});
test('emotes: asked for as actions, read back bare, named on the set', () => {
  const say = Ph.buildPrompt({ kind: 'flirt', by: 'Sam' }), emote = Ph.buildPrompt({ kind: 'flirt', by: 'Sam', mode: 'emote' });
  assert.match(emote.user, /^Write 10 different emotes: things the speaker does, not words they say\. In each, the speaker flirts with the listener\./); assert.match(emote.user, /Done by: Sam/);
  assert.match(emote.system, /roleplay/); assert.match(emote.system, /no numbers, bullets, asterisks/); assert.ok(!/say aloud|Spoken by/.test(emote.system + emote.user));
  assert.match(say.user, /^Write 10 different phrases\./); assert.match(say.system, /say aloud/); assert.ok(!/emote/.test(say.system + say.user), 'control: said aloud is as before');
  assert.deepEqual(Ph.parse('*leans in*\n(smiles)\n[sighs softly]\n- *grins* wide\n1. bites her lip\n*leans in*', 9, false, true), ['leans in', 'smiles', 'sighs softly', 'grins wide', 'bites her lip']);
  assert.deepEqual(Ph.parse('_tilts head_\n__nods__', 9, false, true), ['tilts head', 'nods'], 'italics too');
  assert.deepEqual(Ph.parse('(smiles) then (winks)', 9, false, true), ['(smiles) then (winks)'], 'only one bracket around the whole line is taken off');
  assert.deepEqual(Ph.parse('*whispers* come here\n(laughs)', 9), ['*whispers* come here', '(laughs)'], 'control: said aloud keeps them');
  assert.equal(Ph.label(Ph.options({ kind: 'flirt', level: 1, mode: 'emote' })), 'Flirt · Gentle · Emote');
  assert.equal(Ph.filter([Ph.cleanSet(set('e', 1, { mode: 'emote' })), set('s', 2)], 'emote').length, 1, 'found by it');
  assert.equal(Ph.options({ about: 'a\nb'.padEnd(900, 'x') }).about.length, 400); assert.ok(!/\n/.test(Ph.options({ by: 'a\nb' }).by));
});
test('forms: none, one, or several mixed, each with how it goes', () => {
  const ask = forms => Ph.buildPrompt({ kind: 'flirt', forms }).user;
  assert.ok(!/Form|Mix these/.test(ask([])), 'none: no form is asked for');
  assert.match(ask([Ph.FORMS[0]]), /\nForm of each: Question: a question to the listener\.$/m);
  const two = ask([Ph.FORMS[1], { name: 'Rhyme', how: 'two lines that rhyme' }, { name: 'Haiku' }]);
  assert.match(two, /Mix these forms, about as many of each:\n- Order: an instruction or order\n- Rhyme: two lines that rhyme\n- Haiku(\n|$)/); assert.ok(two.includes('flirts with the listener'), 'the kind stays');
  assert.equal(Ph.label(Ph.options({ kind: 'flirt', level: 1, forms: [{ name: 'A' }, { name: 'B' }] })), 'Flirt · Gentle · A / B'); assert.equal(Ph.label(Ph.options({ kind: 'flirt', level: 1 })), 'Flirt · Gentle');
  assert.equal(Ph.filter([Ph.cleanSet(set('f', 1, { forms: [{ name: 'Rhyme' }] })), set('g', 2)], 'rhyme').length, 1, 'found by its form');
});
test('forms are checked: named, once, short, and never too many', () => {
  const junk = [null, 'x', 7, {}, { name: '' }, { name: {} }, { name: '  ' }, { name: 'A', how: 5 }, { name: 'a' }, { name: 'B\nC', how: 'x'.repeat(900) }, { name: 'n'.repeat(99) }];
  assert.deepEqual(Ph.cleanForms(junk).map(f => [f.name.length, f.how.length]), [[1, 0], [3, 200], [40, 0]]); assert.equal(Ph.cleanForms(junk)[1].name, 'B C');
  for (const bad of [null, 'x', { 0: { name: 'A' } }]) assert.deepEqual(Ph.cleanForms(bad), []);
  const many = Array.from({ length: 60 }, (_, i) => ({ name: 'F' + i }));
  assert.equal(Ph.cleanForms(many).length, Ph.MAX_OWN); assert.equal(Ph.MAX_OWN, 50);
  assert.deepEqual(Ph.cleanForms([{ name: 'question', how: 'mine' }, { name: 'Mine' }]).map(f => f.name), ['Mine'], 'a given name is taken: theirs would never be sent'); assert.equal(Ph.options({ forms: many }).forms.length, Ph.MAX_FORMS);
  assert.ok(Ph.FORMS.length <= Ph.MAX_FORMS && Ph.options({ forms: Ph.FORMS }).forms.length === Ph.FORMS.length, 'every given form can be picked at once');
  assert.deepEqual(Ph.cleanSet(set('old', 1)).forms, [], 'a set from before forms reads as none');
});
test('no repeats: a lean asked for when given, and lines made before are dropped', () => {
  const p = Ph.buildPrompt({ kind: 'praise' }, { angle: Ph.ANGLES[2], avoid: ['Old one'] }).user;
  assert.match(p, /This batch leans on unexpected comparisons\. Avoid the most obvious lines/); assert.match(p, /do not repeat these, nor reword them closely:\n- Old one/);
  assert.ok(!/leans on/.test(Ph.buildPrompt({ kind: 'praise' }).user), 'control: none when none is given'); assert.ok(Ph.ANGLES.length > 5 && new Set(Ph.ANGLES).size === Ph.ANGLES.length);
  const sets = [set('a', 1, { lines: ['Good girl.', 'Well done.'] }), set('b', 2, { lines: ['Yes.'] })];
  assert.deepEqual(Ph.unseen(['GOOD GIRL.', 'New.', 'yes.', 'Also new.'], sets), ['New.', 'Also new.']); assert.deepEqual(Ph.unseen(['A.'], []), ['A.']);
  assert.deepEqual(Ph.unseen(['GOOD GIRL.', 'New.', 'yes.', 'Also new.'], Ph.seenOf(sets)), ['New.', 'Also new.'], 'built once, it answers the same');
});
test('a reply is read however it is dressed up', () => {
  for (const [r, want] of [
    ['Good girl.\nWell done.', ['Good girl.', 'Well done.']], ['Here are 2:\r\n\r\n1. "One."\r\n2) “Two.”', ['One.', 'Two.']], ['- **Bold**\n• dot\n* star\n(3) paren', ['Bold', 'dot', 'star', 'paren']],
    ['## Gentle\n```\nA\n```\n---\nB', ['A', 'B']], ['<think>plan\nmore</think>\nReal.', ['Real.']], ['<think>still thinking\nand', []], ['reasoning first\nmore\n</think>\nReal.', ['Real.']], ['They want two.</think>Good girl.\nWell done.', ['Good girl.', 'Well done.']], ['Sure!\n<think>plan it</think>\nGood girl.', ['Sure!', 'Good girl.']], ['Same.\nsame.\nOther.', ['Same.', 'Other.']],
    ['3 times I said no.', ['3 times I said no.']], ['*whispers* come here', ['*whispers* come here']], ['"Yes," they said, "now"', ['"Yes," they said, "now"']], ['2024. What a year.', ['2024. What a year.']], ['おやすみ。', ['おやすみ。']], ['…\n!!!', []], ['', []], [null, []],
  ]) assert.deepEqual(Ph.parse(r, 20), want, JSON.stringify(r));
  assert.equal(Ph.parse('a\nb\nc\nd', 3).length, 3);
});
test('a reply that was cut never gives half a phrase', () => {
  assert.deepEqual(Ph.parse('Whole.\nHal', 9, true), ['Whole.']); assert.deepEqual(Ph.parse('Hal', 9, true), []);
  assert.deepEqual(Ph.parse('Whole.\nHal', 9), ['Whole.', 'Hal'], 'control: a complete reply is all there');
});
test('what is stored is checked', () => {
  for (const bad of [null, 'x', {}, set('a', 1, { id: '../x' }), set('a', 1, { id: undefined }), set('a', 1, { lines: 'x' }), set('a', 1, { lines: [] }), set('a', 1, { lines: [5, {}, ' '] })]) assert.equal(Ph.cleanSet(bad), null);
  const s = Ph.cleanSet(set('a', 1, { extra: 'x', text: 'raw', lines: ['ok', 7, 'y'.repeat(900)] })); assert.ok(!('extra' in s) && !('text' in s)); assert.deepEqual(s.lines.map(l => l.length), [2, 400]);
});
test('generations are added newest first, once, and none is dropped', () => {
  let l = []; for (let i = 0; i < 600; i++) l = Ph.addSets(l, [set('n' + i, i)]);
  assert.equal(l.length, 600); assert.equal(l[0].at, 599); assert.equal(Ph.addSets(l, [set('n5', 9e9, { lines: ['changed'] })]).find(s => s.id === 'set-n5-00').lines[0], 'Hi n5');
  assert.deepEqual(Ph.addSets([set('b', 1), set('a', 3)], [set('c', 2), set('c', 2)]).map(s => s.at), [3, 2, 1]);
});
test('the search looks at the kind, the strength, the speaker and the phrases', () => {
  const l = [set('a', 1, { by: 'Sam' }), set('b', 2, { kind: 'custom', custom: 'smug' })];
  for (const [q, n] of [['', 2], ['  ', 2], ['SAM', 1], ['smug', 1], ['light', 2], ['hi b', 1], ['zzz', 0]]) assert.equal(Ph.filter(l, q).length, n, q);
});
