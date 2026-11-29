/* ASMR scene + character lore in every prompt, and the word/time maths behind the paced reader. */
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../src/core/scriptkit.js');

const brief = o => ({ mode: 'create', type: 'asmr', title: 'T', people: 1, characters: [{ name: 'Wren', notes: 'soft-spoken', lore: 'Keeper of the LANTERN archive.\nOwes a debt to the sea.' }],
  length: { value: 10, unit: 'minutes' }, include: { sfx: true }, scene: { location: 'a LIGHTHOUSE in winter', describe: 'I want to feel SAFE during a storm', context: 'You were SHIPWRECKED last night' }, ...o });
const WORDS = ['LIGHTHOUSE', 'SAFE', 'SHIPWRECKED', 'LANTERN', 'Owes a debt', 'Wren'];
const all = p => p.system + '\n' + p.user;

test('scene and lore reach every kind of prompt', () => {
  const b = brief(), drafts = [{ name: 'a', text: 'x' }, { name: 'b', text: 'y' }];
  const prompts = { ...Object.fromEntries(Object.keys(K.MODES).map(m => [m, K.buildPrompt(brief({ mode: m, source: 'OLD' }))])),
    assist: K.buildAssistPrompt('rewrite', 'p', b, 'whole'), tool: K.buildToolPrompt('titles', 's', b),
    merge: K.synthesisPrompt(drafts, b), judge: K.judgePrompt(drafts, b),
    ...Object.fromEntries(K.RELAY_STAGES.map(s => ['relay ' + s.id, s.make(b, 'prev', { draft: 'd' })])) };
  for (const [name, p] of Object.entries(prompts)) for (const w of WORDS) assert.ok(all(p).includes(w), name + ' is missing ' + w);
  assert.match(all(prompts.create), /canon/i);
});

test('any one field is enough: the writer is told to invent the rest', () => {
  for (const scene of [{ location: 'LIGHTHOUSE' }, { describe: 'LIGHTHOUSE' }, { context: 'LIGHTHOUSE' }]) {
    const p = all(K.buildPrompt(brief({ scene, characters: [] })));
    assert.ok(p.includes('LIGHTHOUSE') && /invent/i.test(p), JSON.stringify(scene));
  }
  assert.ok(/invent/i.test(all(K.buildPrompt(brief({ scene: {} })))), 'lore alone counts');
});

test('lore of an unnamed narrator is kept; people beyond the cast size are not sent', () => {
  const p = all(K.buildPrompt(brief({ characters: [{ name: '', notes: 'NOTED', lore: 'NAMELESS' }] })));
  assert.ok(p.includes('NAMELESS') && p.includes('NOTED') && p.includes('Speaker 1'));
  const two = brief({ people: 1, characters: [{ name: 'Wren', lore: 'A' }, { name: 'GHOST', lore: 'HIDDEN' }] });
  for (const x of [K.buildPrompt(two), K.buildAssistPrompt('r', 'p', two), K.buildToolPrompt('t', 's', two)]) assert.ok(!/GHOST|HIDDEN/.test(all(x)));
});

test('other script types never see it, and an empty scene adds nothing', () => {
  for (const p of [K.buildPrompt(brief({ type: 'youtube' })), K.buildAssistPrompt('r', 'p', brief({ type: 'youtube' }))]) assert.ok(!/LIGHTHOUSE|LANTERN|canon/i.test(all(p)));
  for (const scene of [undefined, null, {}, 'junk', { location: '  ', describe: null, context: '' }])
    assert.ok(!/canon/i.test(all(K.buildPrompt(brief({ scene, characters: [{ name: 'Wren', notes: '' }] })))), JSON.stringify(scene));
  assert.ok(K.SCENE_LOCATIONS.length >= 8);
});

test('spokenWords finds what is said aloud and skips directions and cues', () => {
  const t = "(whispering) Don't move, (she leans in) it's 3.5 [laughs] well-known **steps** {x y} away.";
  const w = K.spokenWords(t).map(x => t.slice(x.start, x.end));
  assert.deepEqual(w, ["Don't", 'move', "it's", '3.5', 'well', 'known', 'steps', 'away']);
  assert.deepEqual(K.spokenWords('(only a direction) [SFX: rain] …'), []);
  assert.ok(K.spokenWords('静かな夜です').length >= 3, 'languages without spaces are paced too');
  assert.deepEqual(K.spokenWords(null), []);
});

test('timeLeft follows the words-per-minute and the reading position', () => {
  const seq = [{ type: 'speech', text: 'one two three four' }, { type: 'sfx', label: 'rain' }, { type: 'pause', seconds: 5 }, { type: 'speech', text: 'five six' }];
  assert.equal(K.timeLeft(seq, 60, 0, 0), 4 + 5 + 2);
  assert.equal(K.timeLeft(seq, 120, 0, 0), 2 + 5 + 1);
  assert.equal(K.timeLeft(seq, 60, 0, 3), 1 + 5 + 2);
  assert.equal(K.timeLeft(seq, 60, 3, 1), 1);
  assert.equal(K.timeLeft(seq, 60, 4, 0), 0);
  // the same clock as the runtime estimate shown while writing
  const text = 'Hello there, close your eyes.\n[PAUSE 4s]\nBreathe in slowly.';
  const parsed = [{ type: 'speech', text: 'Hello there, close your eyes.' }, { type: 'pause', seconds: 4 }, { type: 'speech', text: 'Breathe in slowly.' }];
  assert.equal(Math.round(K.timeLeft(parsed, 95, 0, 0)), K.analyzeScript(text, 95).seconds);
});

test('soundsFor lists every sound that fits a cue, best first, your library before the built-in ones', () => {
  const lib = [{ id: 'a', name: 'A', keywords: ['door'] }, { id: 'b', name: 'B', keywords: ['door knock', 'knock'] }, { id: 'c', name: 'C', keywords: ['cat'] }];
  const ids = K.soundsFor('loud door knock', lib, K.BUILTIN_SOUNDS).map(s => s.id);
  assert.deepEqual(ids.slice(0, 2), ['b', 'a']);
  assert.ok(ids.includes('knock') && !ids.includes('c'));
  for (const l of ['loud door knock', 'rain on window', 'zzqx', '']) assert.equal((K.soundsFor(l, lib, K.BUILTIN_SOUNDS)[0] || null), K.matchSound(l, lib, K.BUILTIN_SOUNDS));
});

test('clampWpm keeps the pace usable', () => {
  assert.deepEqual([1, 39, 40, 95, 320, 9999].map(n => K.clampWpm(n)), [40, 40, 40, 95, 320, 320]);
  assert.equal(K.clampWpm('abc'), 150);
});
