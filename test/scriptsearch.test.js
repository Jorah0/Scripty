/* Finding a script and giving it sounds. The network is a function in this file. */
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../src/core/scriptkit.js');
const S = require('../src/core/scriptsearch.js');

const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
const cues = t => S.scan(t).map(e => [e.kind, e.label]);

test('search: only Wikisource is asked, and only usable texts come back', async () => {
  const asked = [], hits = [{ pageid: 7, title: 'Night Sketches', wordcount: 2364, snippet: 'the <span class="searchmatch">rain</span>-drops &amp; more' }, { pageid: 8, title: 'x', wordcount: 3, snippet: '' }, { pageid: '9', title: 'x', wordcount: 900 }, { pageid: 10, title: '1911 Encyclopædia Britannica/Rain', wordcount: 900 }, null];
  const list = await S.find('rain "night"\n', async (u, o) => { asked.push([u, o]); return json({ query: { search: hits } }); });
  assert.deepEqual(list, [{ id: 7, title: 'Night Sketches', words: 2364, about: 'the rain-drops & more', page: 'https://en.wikisource.org/?curid=7' }]);
  const u = new URL(asked[0][0]); assert.equal(u.origin, 'https://en.wikisource.org'); assert.match(u.searchParams.get('srsearch'), /^rain night /); assert.equal(asked[0][1].redirect, 'error'); await S.find('w'.repeat(900), async u => { assert.ok(new URL(u).searchParams.get('srsearch').length <= 300); return json({}); });
  await assert.rejects(S.find('  ', () => assert.fail('asked')), /Type what/);
  for (const id of ['7', 0, -1, 1.5, null, '../x']) await assert.rejects(S.get(id, () => assert.fail('asked')), /Unknown/);
  assert.equal((await S.get(7, async () => json({ parse: { title: 'T', text: '<p>x</p>' } }))).html, '<p>x</p>');
});
test('search: what goes wrong is said', async () => {
  await assert.rejects(S.find('x', async () => { throw new TypeError('fetch failed'); }), /internet/); await assert.rejects(S.find('x', async () => json({}, 429)), /busy/); await assert.rejects(S.find('x', async () => json({}, 500)), /500/);
  await assert.rejects(S.find('x', async () => new Response('<html>')), /could not read/); await assert.rejects(S.get(5, async () => json({ error: { code: 'nosuchpageid' } })), /no longer/); assert.deepEqual(await S.find('x', async () => json({})), []);
});
test('search: the links for the browser are https, hold the words safely, and leave adult scripts out when asked', () => {
  for (const safe of [true, false]) for (const l of S.links('rain & "storm" #1', 'F4A', safe)) { const u = new URL(l.url); assert.equal(u.protocol, 'https:'); assert.match(decodeURIComponent(u.search.replace(/\+/g, ' ')), /rain & storm #1/); assert.match(u.search, /F4A/); assert.equal(u.hash, ''); }
  const safe = Object.fromEntries(S.links('x', '', true).map(l => [l.id, l.url])); assert.match(safe.reddit, /nsfw%3Ano/); assert.match(safe.web, /kp=1/); assert.match(safe.scriptbin, /kp=1/); assert.match(safe.ao3, /rating_ids%5D=10/);
  assert.doesNotMatch(S.links('x', '<b>', false).map(l => l.url).join(), /kp=1|nsfw|rating|%3Cb/);
});

test('scan: every sound it can propose plays the sound that is meant', () => {
  for (const s of S.SOUNDS) { const m = K.matchSound(s.cue, [], K.BUILTIN_SOUNDS); assert.ok(m && m.id === s.id, s.cue + ' plays ' + (m && m.id)); }
});
test('scan: directions in the author’s own way of writing become cues that play', () => {
  assert.deepEqual(cues('(door opens)\nCome in.\n*footsteps*\n[soft rain outside]\n{someone knocking}\n(long pause)\n(pause)'),
    [['note', 'door opens'], ['note', 'footsteps'], ['note', 'soft rain outside'], ['note', 'someone knocking'], ['note', 'Pause'], ['note', 'Pause']]);
  assert.equal(S.apply('Hello. (long pause) Sit. (a short pause)', S.scan('Hello. (long pause) Sit. (a short pause)')), 'Hello. [PAUSE 4s] Sit. [PAUSE 1s]');
  assert.deepEqual(cues('I *love* the *rain*, you know. (she smiles warmly)\n[F4A] [Rain] [Comfort] Title\n[Rain] [Comfort] [Sleep]\n[SFX: rain]\n[PAUSE 2s]\n**rain**'), [], 'stress, moods, tags and cues that are there stay as they are');
});
test('scan: a direction that says more than the sound stays, with the cue after it', () => {
  const t = 'Close your eyes. (leans in close while slowly brushing your cheek) There.'; assert.equal(S.apply(t, S.scan(t)), 'Close your eyes. (leans in close while slowly brushing your cheek) [SFX: Soft brushing] There.');
  const u = 'WREN (over the wind): Come in.'; assert.equal(S.apply(u, S.scan(u)), u, 'how a line is said belongs to its speaker');
  for (const p of ['He went home (for it rained that night) and slept.', 'The house (rain or shine) was open.', '(The rain had stopped.) He left.', 'Rain (“The rain is lisping at our blue umbrella”)', 'We sat by the window (the soft rain) and spoke.']) {
    const done = S.apply(p, S.scan(p)); assert.equal(done.replace(/ \[SFX: [^\]]*\]/g, ''), p, 'prose in brackets is never taken out: ' + done); }
});
/** The text with every cue that went in taken out again, and what is spoken and by whom. */
const heard = t => { const a = K.analyzeScript(t, 95); return [a.spokenWords, a.speakers]; };
const without = t => t.replace(/ \[SFX: [^\]]*\]|\n\[PAUSE 2s\]/g, '');
test('scan: what is spoken, and who speaks, is the same before and after', () => {
  const same = ['I love *silence*.', 'There is nothing like *silence* in the morning.', 'My heart skipped a *beat*.', 'All was (silence) and night.', '*Silence* is golden.', '*Listen to the rain.* Good.', '*Listen to the rain*', 'Good girl. *Come closer to the fire.* Rest now.', '*Turn the page*, darling.',
    '*Feel my heartbeat.* Slow, so slow.', '**WREN (knocking)**: Come in, love.', 'WREN (knocks)\nHello? Anyone home?', 'WREN (at the door)\nHello there.', 'WREN\nHello, the rain is falling.', 'The door opened at 3.30 in the night.', 'And all the night (O bitter wind)\nI lay awake and wept.', 'He went out (into the wind)!',
    'She sang to me (a song of birds) – softly.', '[Footnote 1: see page 12]', '[Rain sounds](https://example.com/rain)', '“Is it raining?” he said.', 'I hear (I hear the rain. It is late) you.', 'VISUAL: a fire burning in the hearth', 'He said "I knocked on the door." Then *we* left.', '(door opens) Listen: the rain is here.', '(pause) Okay: deep breath in.', '[silence] Remember: you are safe.'];
  for (const t of same) { const done = S.apply(t, S.scan(t)); assert.equal(without(done), t, done); assert.deepEqual(heard(done), heard(t), done); }
  const pieces = [...same, 'WREN: Listen to the rain.', 'TOM (softly): I knocked on the door of Mr. Smith.', '(door opens)', '[SFX: rain]', '# Part one', 'Rest. (thunder rolls) Now.', '*brushes your hair*', ''];
  let x = 7; const rnd = n => (x = (x * 48271) % 2147483647) % n;
  for (let i = 0; i < 1500; i++) { const t = Array.from({ length: 1 + rnd(6) }, () => pieces[rnd(pieces.length)]).join(rnd(2) ? '\n' : '\n\n'), done = S.apply(t, [...S.scan(t), ...S.pauses(t)]); assert.deepEqual(heard(done), heard(t), JSON.stringify([t, done])); }
});
test('scan: a cue goes after a whole sentence', () => {
  assert.equal(S.apply('(door opens) Listen: the rain is here.', S.scan('(door opens) Listen: the rain is here.')), '(door opens) [SFX: Door creak] Listen: the rain is here.');
  for (const [i, o] of [['*knocks* Hello?', '*knocks* [SFX: Soft knock] Hello?'], ['Hey... *soft knock* ...are you awake?', 'Hey... *soft knock* [SFX: Soft knock] ...are you awake?'], ['WREN: *knocks* Hello.', 'WREN: *knocks* [SFX: Soft knock] Hello.'], ['*Soft rain*', '*Soft rain* [SFX: Gentle rain]'], ['*knock* *knock*', '*knock* [SFX: Soft knock] *knock*']]) assert.equal(S.apply(i, S.scan(i)), i === o ? i : o);
  for (const t of ['(Book the First)', '(Glass, 1992)', '(Walks in Rome)', '(Continued from page 3)', 'He left. (The Wind in the Willows)', 'Tags: [Rain] [Comfort]', '[Rain] [Sleep aid]', 'Hi everyone! (this is my first script, 2 pages)', 'It was the door of Lt. Brown, he knocked.', '“Come! I knocked on the door. Sit!” Then sat.']) assert.deepEqual(S.scan(t), [], t);
  assert.equal(S.apply('You came back. (Like the waves.)', S.scan('You came back. (Like the waves.)')), 'You came back. (Like the waves.) [SFX: Ocean waves]');
  const put = t => S.apply(t, S.scan(t));
  assert.equal(put('The door opened at 3.30 in the night. Then rest.'), 'The door opened at 3.30 in the night. [SFX: Door creak] Then rest.'); assert.equal(put('I knocked on the door of Mr. Smith. He slept.'), 'I knocked on the door of Mr. Smith. [SFX: Soft knock] He slept.');
  assert.equal(put('*Listen to the rain.* Good.'), '*Listen to the rain.* [SFX: Gentle rain] Good.'); assert.equal(put('I just (pause) wanted to say it.'), 'I just [PAUSE 2s] wanted to say it.');
  assert.deepEqual(cues('(the rain stops)\n(no rain)\n(footsteps stop)\n(thunder fades away)\n(birds go quiet)\n[rain gets quieter]\n[water turned off]'), [], 'a sound that ends is not started'); assert.ok(S.scan('(O bitter wind)').every(e => e.start === e.end), 'a call to someone stays'); assert.deepEqual(cues('(the rain stops)\n(rain fades in)').map(c => c[1]), ['rain fades in']);
  const long = ('a '.repeat(S.MAX_TEXT / 2 - 13) + 'listen to the rainbow tonight and so on. ').repeat(2); assert.ok(S.scan(long).every(e => /\s/.test(long[e.start] || ' ')), 'never inside a word');
});
test('scan: sounds are found in what is said, not in every mention of a word', () => {
  assert.deepEqual(cues('Let me pour you some tea. Listen to the rain. Now I will brush your hair, slowly.').map(x => x[1]), ['Pouring water', 'Gentle rain', 'Soft brushing']);
  assert.deepEqual(cues('You look tired. I will write soon. Call me. That rings true. She was the wind beneath it. What a fire sale. Take a brush with you.'), []);
  const t = 'It was raining. The rain fell. It was raining again.'; assert.equal(S.scan(t).length, 1, 'a sound that goes on is set once'); assert.equal(S.scan('[SFX: rain]\n' + t).length, 0, 'and not when it is there');
  const knock = 'He knocked on the door. '; assert.equal(S.scan(knock + knock).length, 1); assert.equal(S.scan(knock + 'Word '.repeat(130) + '. ' + knock).length, 2, 'a short one may come again later');
  assert.equal(S.scan('[SFX: soft knock]\n' + knock).length, 0, 'not right after one that is there');
});
test('scan: far into a long paragraph a sound is not given twice, in one scan or in the next', () => {
  const put = t => S.apply(t, S.scan(t)), words = n => 'Word ' + 'word '.repeat(n) + 'on. ', knock = 'He knocked on the door. ', count = t => t.split('[SFX: ').length - 1;
  for (const t of [words(170) + knock + 'Fine.', words(170) + '(knocks on the door) ' + knock + 'Fine.', words(170) + '(leans in while brushing your cheek) There.', words(5) + 'He knocked on the door and ' + words(170) + 'Fine.']) { const one = put(t); assert.equal(count(one), 1, one); assert.deepEqual(S.scan(one), [], 'the second scan finds nothing new: ' + one); }
  const late = knock + words(170) + knock + '[SFX: Soft knock] Fine.', done = put(late); assert.ok(done.startsWith('He knocked on the door. [SFX: Soft knock] Word') && count(done) === 2, 'a cue late in a paragraph does not keep an early place without one: ' + done);
  assert.deepEqual(cues('He knocked [SFX: Soft knock] on the door and ' + words(170)), [], 'one inside the sentence counts');
});
test('scan: the words of the author are never changed', () => {
  const text = '# The Night\n\nWREN: Listen to the rain… “It is raining,” he said. Let me pour you a cup of tea.\r\n\nTOM (softly): I knocked on the door! (thunder rolls) And then?\n\nLast line';
  const all = [...S.scan(text), ...S.pauses(text), ...S.parse('5: [SFX: soft hum]\n7: [SFX: kettle hiss]', text)], done = S.apply(text, all);
  assert.ok(done.includes('[SFX: thunder rolls]') && done.includes('cup of tea. [SFX: Pouring water]') && done.includes('[SFX: kettle hiss]') && done.includes('[PAUSE 2s]'), done);
  // every edit either adds (start = end) or takes the place of one direction in brackets; with the edits taken back, the text is the same to the letter
  for (const e of all) assert.ok(e.start === e.end || /^[([{*].*[)\]}*]$/.test(text.slice(e.start, e.end))); assert.equal(S.apply(text, all.map(e => ({ ...e, text: text.slice(e.start, e.end) }))), text); assert.equal(S.apply(text, []), text);
  assert.equal(S.apply('abcdef', [{ start: 1, end: 4, text: 'X' }, { start: 2, end: 3, text: 'Y' }]), 'aXef', 'edits that touch each other');
});
test('scan: quiet is put between paragraphs only when a text has none', () => {
  assert.equal(S.apply('One two.\n\nThree.\n\nFour.', S.pauses('One two.\n\nThree.\n\nFour.')), 'One two.\n[PAUSE 2s]\n\nThree.\n[PAUSE 2s]\n\nFour.');
  assert.deepEqual(S.pauses('One.\n[PAUSE 3s]\n\nTwo.'), []); assert.deepEqual(S.pauses(''), []); assert.equal(S.pauses('a b c\nd e f\ng\n').length, 0, 'lines of a poem are not torn apart');
});
test('AI: only a sound cue for a line that exists gets through', () => {
  const text = '# Night\nSit down by me.\n\nAnd rest. [SFX: rain]\nSleep now.';
  const got = S.parse('Sure!\n2: [SFX: chair creaks softly]\n[5] [SFX: blanket rustle]\n5: [SFX: twice]\n1: [SFX: on a heading]\n4: [SFX: has one]\n99: [SFX: nowhere]\n3: [SFX: empty line]\n2: And then she said something new.\n5: [MUSIC: pad]\n5: [SFX: x] and more words', text);
  assert.deepEqual(got.map(e => e.label), ['chair creaks softly', 'blanket rustle']); assert.deepEqual(S.parse('1: [SFX: kettle]\n2: [SFX: kettle]', 'WREN\nHello there my dear.').map(e => e.start), [25], 'not after a name'); assert.equal(S.apply(text, got), '# Night\nSit down by me. [SFX: chair creaks softly]\n\nAnd rest. [SFX: rain]\nSleep now. [SFX: blanket rustle]');
  const p = S.prompt(text); assert.match(p.user, /^\[1\] # Night\n\[2\] Sit/); assert.ok(!p.user.includes('[3]'));
});
test('what the author says about use is shown, and adult scripts are named', () => {
  assert.deepEqual(S.terms('Title\nFree to use, please credit me!\nHello there.\nDo not paywall this.\nFree to use, please credit me!'), ['Free to use, please credit me!', 'Do not paywall this.']);
  assert.deepEqual([S.adult('[NSFW] x'), S.adult('18+ only'), S.adult('An explicitly kind story, aged 180')], [true, true, false]); assert.equal(S.titleOf('\n# [F4A] A Rainy Night [Comfort]\nHi'), 'A Rainy Night');
});
test('a very long text does not hold the window up', () => {
  const t0 = Date.now(), t = ('(' + '*['.repeat(20) + 'the rain fell and he knocked on the door ').repeat(8000); S.scan(t); S.pauses(t); S.terms(t); S.scan('('.repeat(300000)); S.scan('rain '.repeat(80000)); S.scan('pour you '.repeat(40000)); S.scan('hi (soft thing) '.repeat(25000)); S.scan('x [SFX: a] (door) '.repeat(20000)); S.scan('.'.repeat(300000) + 'x'); S.titleOf('['.repeat(300000)); assert.ok(Date.now() - t0 < 6000, Date.now() - t0 + ' ms');
});
