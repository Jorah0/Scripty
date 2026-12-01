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
  const good = { kind: 'degrade', level: 0, length: 'two', count: 20, custom: 'c', by: 'b', about: 'a' }; assert.deepEqual(Ph.options(good), good);
  assert.equal(Ph.options({ about: 'a\nb'.padEnd(900, 'x') }).about.length, 400); assert.ok(!/\n/.test(Ph.options({ by: 'a\nb' }).by));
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
