/* Script files in and out: what an import must bring in, what it must leave out, and that an export comes back. */
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/core/scriptfile.js');
const K = require('../src/core/scriptkit.js');

test('a text file is read in the encoding it was saved in', () => {
  const s = 'ALEX: café “hi”', u16 = Buffer.from(s, 'utf16le');
  for (const [n, b] of [['utf-8', Buffer.from(s)], ['utf-8 with a mark', Buffer.from('\ufeff' + s)], ['utf-16', Buffer.concat([Buffer.from([0xff, 0xfe]), u16])],
    ['utf-16 big-endian', Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(u16).swap16()])], ['Windows', Buffer.from('ALEX: caf\xe9 \x93hi\x94', 'latin1')]]) assert.equal(F.decode(b), s, n);
  assert.equal(F.decode(Buffer.alloc(0)), '');
});
test('subtitles bring in what is said and nothing else', () => {
  const T = '00:00:01,000 --> 00:00:02,000';
  for (const [t, want] of [['1\r\n' + T + '\r\nHello <i>there</i>\r\n\r\n2\r\n' + T + '\r\n1984\r\nAgain\r\n', 'Hello there\n\n1984\nAgain'],
    ['WEBVTT - x\nKind: captions\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:02.000 align:start\nHello <00:01.500>you\n\nNOTE a comment\nover two lines\n\n00:03.000 --> 00:04.000\n<v Sam>Again &amp; again</v>\n', 'Hello you\n\nSam: Again & again'],
    ['1\n' + T + '\nHello\n\nWorld\n\n2\n' + T + '\nBye', 'Hello\n\nWorld\n\nBye'], ['1\n' + T + '\nHello\n2\n' + T + '\nBye', 'Hello\n\nBye'], [T + '\nHello\n' + T + '\nBye', 'Hello\n\nBye'],
    ['1\n' + T + '\nPress A --> B now\nok', 'Press A --> B now\nok'], ['1\n' + T + '\n1984\nFile --> Open', '1984\nFile --> Open'], [T + '\nHello\n\nWait\n' + T + '\nBye', 'Hello\n\nWait\n\nBye'],
    ['1\n' + T + '\nI <b and c> d, &quot;x&quot; &#39;y&#39;', 'I <b and c> d, "x" \'y\''], ['WEBVTT\n\n' + T + '\n<v Sam>one\ntwo</v>', 'Sam: one two'], ['WEBVTT\n\n' + T + '\n<v A>hi</v><v B>yo</v>', 'A: hi\nB: yo'],
    ['1\n00: 00: 01,000 --> 00: 00: 02,000\nHi', 'Hi'], ['1\n-00:00:01,000 --> 00:00:02,000\nHi', 'Hi'], ['1\n' + T + '\n<b style="x">Hi</b> <i class="a">x</i>', 'Hi x'],
    ['no times here\njust text', 'no times here\njust text'], ['1\n' + T + '\nNOTE to self', 'NOTE to self']]) assert.equal(F.fromSubtitles(t), want, t);
});
test('rich text is read with its letters, lines and braces', () => {
  const doc = b => '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil Calibri;}{\\f1\\fcharset204 Cyr;}}{\\colortbl;\\red0\\green0\\blue0;}{\\*\\generator Word}\\f0\\fs22 ' + b + '}';
  for (const [b, want] of [["ALEX: caf\\'e9 \\'93hi\\'94\\par SAM: two\\{x\\}\\par ", 'ALEX: café “hi”\nSAM: two{x}'], ['a \\u8212?ok\\uc0\\u233 !', 'a —oké!'], ['{\\b Bold} and \\i it\\i0  on', 'Bold and it on'],
    ['a\\tab b\\line c\\emdash d', 'a\tb\nc—d'], ['one\r\ntwo', 'onetwo'], ['x{\\pict 00ff}y', 'xy'], ['c:\\\\d', 'c:\\d'], ["\\u1055\\'cf\\u1088\\'f0", 'Пр'], ["{\\f1\\'cf\\'f0} \\'cf", 'Пр Ï'], ['a{\\footnote b}', 'a b'], ['a\\emspace b\\column c\\nestcell d\\nestrow e{\\xe idx}', 'a b\nc\td\ne'], ["\\f1\\'cf\\plain \\'cf", 'ПÏ']]) assert.equal(F.fromRtf(doc(b)), want, b);
  assert.equal(F.fromRtf("{\\rtf1\\ansi\\ansicpg1251 \\'cf\\'f0\\'e8}"), 'При'); assert.equal(F.fromRtf("{\\rtf1\\ansi\\ansicpg932 \\'82\\'a0}"), 'あ');
  assert.equal(F.fromRtf("{\\rtf1\\ansi\\ansicpg1251{\\fonttbl{\\f0\\fcharset0 A;}}\\f0\\'e9}"), 'é'); assert.equal(F.fromRtf("{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fcharset204 A;}}\\'cf}"), 'П');
  assert.equal(F.fromRtf("{\\rtf1\\ansi\\ansicpg932 \\'83e\\'83X\\'83g OK\\par \\'83\\{}"), 'テスト OK\n晢'.replace('晢', new TextDecoder('shift_jis').decode(new Uint8Array([0x83, 0x7b]))));
  assert.equal(F.fromRtf('plain text\nline two {x}'), 'plain text\nline two {x}', 'a text file that only has the name');
});
const SCRIPT = '## [00:00] Open\nALEX: Hello there.\n(whispering)\n[SFX: door knock]\nSam (softly): Second line.\nVISUAL: A lake.\nPlain narration.\nInt. kitchen - day\nELENA\n(tired)\nIt is late.\nCut it out.\nNow.\n\n.hidden\n小明：你好。\nFADE OUT.';
test('Fountain dialogue is a name with its line below, and the rest stays what it was', () => {
  const f = F.toFountain('My:\nScript', SCRIPT, '1/2/2026');
  assert.match(f, /^Title: My: Script\nCredit: Written with Scripty\nDraft date: 1\/2\/2026\n\n/);
  for (const x of ['\n\nALEX\nHello there.\n\n', '\n\nSAM\n(softly)\nSecond line.\n\n', '\n\n[SFX: door knock]\n\n', '\n\nVISUAL: A lake.\n\n', '\n\nInt. kitchen - day\n\n', '\n\nELENA\n(tired)\nIt is late.\nCut it out.\nNow.\n\n', '\n\n!.hidden\n', '\n\n@小明\n你好。\n', '\n\nFADE OUT.\n']) assert.ok(f.includes(x), JSON.stringify(x) + ' in ' + f);
});
test('a Fountain file comes in without its title page, and an export comes back with its speakers', () => {
  const back = F.fromFountain(F.toFountain('T', SCRIPT, 'd')), a = K.analyzeScript(back, 150), b = K.analyzeScript(SCRIPT, 150);
  assert.ok(!/Title:|Credit:|Draft date:/.test(back)); assert.deepEqual(a.cues.map(c => c.label), b.cues.map(c => c.label)); assert.equal(a.spokenWords, b.spokenWords, back);
  for (const n of ['ALEX', 'SAM', 'ELENA', '小明']) assert.equal(a.speakers[n], b.speakers[n], n);
  assert.equal(F.fromFountain('Title: X\n    A long\n\n.A HEADING\n\n@McCoy\nHi.\n\n> FADE OUT.\n\n/* cut\nthis */Then.'), 'A HEADING\n\nMcCoy: Hi.\n\nFADE OUT.\n\nThen.');
  assert.equal(F.fromFountain('INT. HALL\n\nTitle: not a title page'), 'INT. HALL\n\nTitle: not a title page'); assert.equal(F.fromFountain('Title: only'), '');
  assert.equal(F.fromFountain('ALEX\nLook at\n@bob_smith on twitter\nok'), 'ALEX\nLook at\n@bob_smith on twitter\nok'); assert.equal(F.fromFountain('@McCoy ^\nhello\n\nSAM ^\nhi'), 'McCoy: hello\n\nSAM\nhi');
});
test('no character that means something in Fountain is lost on the way out and back', () => {
  for (const l of ['.45 caliber', '> quoted line', '@sam look', '!important', '!@odd', '~sung', '= note', '...and then', 'a /* b */ c']) assert.equal(F.fromFountain(F.toFountain('T', l, 'd')), l, l);
  for (const l of ['.5 seconds', '@sam look', '> here', '/* hi */ there', '!no']) assert.equal(F.fromFountain(F.toFountain('T', 'ALEX: ' + l, 'd')), 'ALEX\n' + l, l);
});
test('a name with nothing below it is a line like any other', () => {
  for (const t of ['Follow me:\n\n@scripty\n\nBye', '@home tonight\n\nNext', 'The end\n\n@McCoy', 'A\n\n\n\n']) assert.equal(F.fromFountain(t), t.trim().replace(/\n{3,}/g, '\n\n'), t);
  for (const [t, want] of [['@McCoy (V.O.)\nHi', 'McCoy (V.O.): Hi'], ['ALEX (V.O.)\nHi', 'ALEX (V.O.)\nHi'], ['@ALEX\nHi', 'ALEX\nHi'], ['@McCoy\nOne.\n(beat)\nTwo.', 'McCoy: One. (beat) Two.'], ['@The Man In Black\nHi', 'THE MAN IN BLACK\nHi'], ['ELENA\nIt is late.\nALEX: Hello', 'ELENA\nIt is late.\nALEX: Hello']]) assert.equal(F.fromFountain(t), want, t);
});
test('every line below a name in a Fountain file belongs to that name', () => {
  for (const t of ['SCENE 1\nALEX: Hello.\nSAM: Hi.', 'INT. KITCHEN\nALEX\nHello.', 'ACT II\nALEX: hi', 'FADE OUT.\nALEX: hi', 'COLD OPEN\nALEX: Hello.\nSAM: Hi.', 'ELENA\nVISUAL: a lake.\nIt is late.']) assert.equal(F.fromFountain(t), t, 'as Scripty itself once exported it');
  for (const [t, want] of [['ALEX\nHello.\nSTOP\nRun now.', 'ALEX\nHello.\nALEX: STOP\nRun now.'], ['ALEX\nHello.\nScene 4 is mine.\nAnd more.', 'ALEX\nHello.\nALEX: Scene 4 is mine.\nAnd more.'], ['ALEX\nHello.\nNOTES\nMore.', 'ALEX\nHello.\nALEX: NOTES\nMore.'], ['ALEX\nHello.\nvisual: no\nMore.', 'ALEX\nHello.\nALEX: visual: no\nMore.'], ['MOM (O.S.) (CONT\'D)\nHi', 'MOM (O.S.) (CONT\'D)\nHi']]) assert.equal(F.fromFountain(t), want, t);
  const says = ['Hello there.', 'NO.', 'Note: read this.', 'Scene 4 is mine.', 'Remember: drink water.', 'FADE OUT.', 'NOTES', '小明', '.5 seconds', '@sam look', '(softly)'];
  for (const who of ['ALEX', 'O’BRIEN', 'HOST 2', '@小明', '@Q']) for (const a of says) for (const b of says) for (const c of ['', 'Bye now.']) {
    const t = [who, a, b, c].filter(Boolean).join('\n'), got = K.analyzeScript(F.fromFountain(t), 150), words = K.countWords([a, b, c].filter(x => x !== '(softly)').join('\n'));
    assert.deepEqual([got.speakers, got.scenes], [words ? { [who.replace('@', '')]: words } : {}, 0], t + '\n=>\n' + F.fromFountain(t));
  }
});
test('any script comes back from a Fountain file with the same speakers, words, cues and scenes', () => {
  const line = ['ALEX: Hello there.', 'Q: What is it?', 'A: A lamp.', 'X・Y: hi', 'FADE IN: hi', 'Sam (softly): yes.', 'ALEX: NO.', 'ALEX: NOTE: x', 'ALEX: SAM: y', 'Elena: Note: read this.', 'The end: it is here.', '小明：你好。', 'ELENA', 'ELENA (V.O.)', 'THE OLD TALL MAN', 'ELENA [PAUSE]', 'Bye now.', 'Still me talking.',
    'VISUAL: a lake.', 'visual: a lake.', 'ON SCREEN: 5 May', 'NOTES', 'SETTING: a dark room.', 'TITLE: x', 'CHOICE A: go', '[SFX: rain]', '**SFX:** rain', '[SFX: rain] SAM: two three', '[SFX: rain] INT. KITCHEN', '[SFX: rain] visual: a lake', '[SFX: x] NOTES', 'BREATHE IN [PAUSE 4s]', '[PAUSE] I AM HERE', 'Well [PAUSE] visual: no', '[PAUSE] Then we go.', 'One [SFX: door] two.', '(tired)', '## Part', 'INT. KITCHEN', 'SCENE 4', 'FADE OUT.', '', '', '@sam look', '> here', '!no', '.45 caliber', '~sung', '= note', 'a /* b */ c', '- item', 'It’s 5:30 now.', 'a ^'];
  let n = 7; const rnd = k => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor(n / 65536) % k; };
  const read = t => { const a = K.analyzeScript(t, 150); return [a.speakers, a.spokenWords, a.cues.map(c => c.label), a.scenes]; };
  for (let i = 0; i < 6000; i++) {
    const t = Array.from({ length: 1 + rnd(7) }, () => line[rnd(line.length)]).join('\n'), f = F.toFountain('A /* B', t, 'd');
    assert.deepEqual(read(F.fromFountain(f)), read(t), JSON.stringify(t) + '\n=>\n' + f + '\n=>\n' + F.fromFountain(f));
  }
});
test('only a title page is taken for one', () => {
  for (const t of ['Notes: the hall was dark.\nHe ran.\n\nMore', 'Date: 5 May\nALEX: hi', 'ALEX: hi\nTitle: no\n\nx', 'Writer: I am stuck.\n\nMuse: Again?', 'Format: 4 people talk.\n\nx', 'Email: you got mail.\n\nx', 'Phone: it rings.\n\nx', 'Genre: bending\n\nx']) assert.equal(F.fromFountain(t), t);
  assert.equal(F.fromFountain('Title: X\n\tA long one\nFormat: Screenplay\nDraft date: 1\n\nHi'), 'Hi');
  for (const t of ['Title: X\nAuthor: Me\nWatermark: DRAFT\nDraft date: 1', 'Credit: by\nTitle: X\nTL: y', 'Credit: by\nAuthor: Me', 'Title: X\nContact: Me\n12 Street\nTown']) assert.equal(F.fromFountain(t + '\n\nALEX\nHi'), 'ALEX\nHi', t);
  assert.equal(F.fromFountain(F.toFountain('A /* B', 'ALEX: one.\nSam: two */ three.\nBye', 'd')), 'ALEX\none.\n\nSAM\ntwo */ three.\n\nBye');
});
test('a note is a note wherever a script is read', () => {
  for (const l of ['VISUAL: a lake', 'visual: a lake', '**B-Roll:** x', 'SETTING: a room', 'TITLE: x', 'On screen: 5', 'CHOICE A: go', 'Lower third : x']) { assert.equal(K.isNoteLine(l), true, l); assert.equal(K.analyzeScript(l, 150).spokenWords, 0, l); }
  assert.equal(K.analyzeScript('ELENA\n[SFX: rain] visual: a lake\nHi', 150).spokenWords, 1);
  for (const t of ['ELENA\n[SFX: rain] visual: a lake\nHi', 'BREATHE IN [PAUSE 4s]\nBREATHE OUT [PAUSE 4s]\nGood.', 'ELENA\nNO [PAUSE 2s]\nI said no.', '[PAUSE] I AM HERE', '[SFX: x] NOTES', '**SFX:** rain\nHi']) { const a = K.analyzeScript(t, 150), b = K.analyzeScript(F.fromFountain(F.toFountain('T', t, 'd')), 150); assert.deepEqual([b.speakers, b.spokenWords], [a.speakers, a.spokenWords], t); }
  for (const [t, n] of [['BREATHE IN [PAUSE 4s]\nBREATHE OUT [PAUSE 4s]\nGood.', 5], ['[PAUSE] I AM HERE', 3], ['[SFX: x] NOTES', 1], ['Well [PAUSE] visual: no', 3], ['[SFX: rain] INT. KITCHEN\nShe opens it.', 3]]) assert.equal(K.analyzeScript(t, 150).spokenWords, n, t);
  assert.deepEqual(K.analyzeScript('ELENA\nNO [PAUSE 2s]\nI said no.', 150).speakers, { ELENA: 4 });
  for (const b of ['()', '[]', '{}', '（）']) { const t = b[0] + 'a long direction '.repeat(200) + b[1] + ' hello'; assert.equal(K.analyzeScript(t, 150).spokenWords, 1, 'however long ' + b); assert.equal(K.spokenWords(t).length, 1); assert.equal(t.replace(K.PARENS, '').replace(K.BRACKETS, '').trim(), 'hello'); }
  for (const l of ['ALEX: a note: x', 'A visual: x', 'I said: text me', 'Textbook: x', 'NOTES', 'no label']) assert.equal(K.isNoteLine(l), false, l);
  assert.deepEqual(K.analyzeScript('ELENA\nIt is late.\n[SFX: rain]\nGood night.', 150).speakers, { ELENA: 5 }, 'a sound between two lines does not end what is said');
});
test('what a character says is still theirs after an export and an import', () => {
  const says = ['Hello there.', 'NO.', 'WAIT.', 'Note: read this.', 'Scene 4 is mine.', 'INT. means interior.', 'Remember: drink water.', 'FADE OUT.', 'NOTES', '.5 seconds', '@sam look', '> here', '!no', '# one', 'It’s 5:30 now.', '/* hi */ there', '[SFX: rain] listen', '(softly) yes', '你好。', 'a ^', '- a', '"Quote: this"'];
  for (const who of ['ALEX', 'Sam', 'O’Brien', '小明', 'Élodie', 'Dr. Who', 'HOST 2']) for (const par of ['', ' (softly)']) for (const s of says) {
    const t = 'Before it.\n' + who + par + ': ' + s + '\nAfter it.\n\nELENA\nOwn line.\nCut it out.', back = F.fromFountain(F.toFountain('T', t, 'd')), a = K.analyzeScript(t, 150), b = K.analyzeScript(back, 150);
    assert.deepEqual([b.speakers, b.spokenWords, b.cues.map(c => c.label), b.scenes], [a.speakers, a.spokenWords, a.cues.map(c => c.label), a.scenes], t + '\n=>\n' + back);
  }
});
test('every language counts its words and knows its speakers', () => {
  for (const [n, t, words, who] of [['Russian', 'АЛЕКС: Привет, как дела сегодня?\nСЭМ: Хорошо.', 5, 2], ['French', 'ÉLODIE: Bonjour à tous.\nZOÉ: Salut.', 4, 2], ['Greek', 'ΑΛΕΞ: Καλημέρα σε όλους.', 3, 1],
    ['Korean', '알렉스: 안녕하세요 여러분.', 2, 1], ['Hindi', 'राम: नमस्ते दोस्तों, आप कैसे हैं?', 5, 1], ['Arabic', 'سامي: مرحبا بكم جميعا.', 3, 1], ['Hebrew', 'דנה: שלום לכולם.', 2, 1], ['Bengali', 'রাম: নমস্কার বন্ধুরা।', 2, 1]]) {
    const a = K.analyzeScript(t, 150); assert.equal(a.spokenWords, words, n); assert.equal(Object.keys(a.speakers).length, who, n + ' speakers');
  }
  for (const [n, t] of [['Japanese', 'アレックス: こんにちは、元気ですか。\nサム：（ささやく）はい、元気です。'], ['Chinese', '小明：你好，今天天气很好。\n小红：是的。'], ['Thai', 'สมชาย: สวัสดีครับทุกคน\nมานี: ดี']]) {
    const a = K.analyzeScript(t, 150); assert.ok(a.spokenWords >= 3 && a.seconds > 0, n); assert.equal(Object.keys(a.speakers).length, 2, n + ' speakers: ' + Object.keys(a.speakers)); assert.equal(a.flesch, null, 'no Latin readability');
  }
  assert.equal(K.analyzeScript('今日はとてもいい天気ですね、 OK です。', 150).flesch, null);
  assert.equal(K.analyzeScript('一。二。三。', 150).sentences, 3); assert.equal(typeof K.analyzeScript('It was a plain line.', 150).flesch, 'number');
  assert.equal(K.analyzeScript('サム：（とても長いささやき声で）はい。', 150).spokenWords, K.analyzeScript('サム：はい。', 150).spokenWords, 'a direction is not spoken');
  assert.deepEqual(Object.keys(K.analyzeScript('今天我要告诉大家三件非常重要的事情：第一件。', 150).speakers), [], 'a sentence is not a name');
  assert.equal(K.countWords("don't don’t 3 ' - well-known"), 5); assert.equal(K.countWords(''), 0);
});
test('an ordinary English line is not taken for a speaker or a heading', () => {
  for (const l of ['It’s 5:30 in the morning.', "It's 5:30 in the morning.", 'At 5:30 we go.', 'Here’s the thing: I love it.', 'Don’t forget: subscribe.', 'One two three four: no.', 'he said: no']) assert.equal(K.speakerOf(l), null, l);
  for (const [l, who, text] of [['ALEX: hi', 'ALEX', 'hi'], ['**ALEX:** hi', 'ALEX', 'hi'], ['**ALEX**: hi', 'ALEX', 'hi'], ['Sam (softly): yes', 'SAM', 'yes'], ["O'BRIEN: a", "O'BRIEN", 'a'], ['O’Brien: a', 'O’BRIEN', 'a'], ['HOST 2: five', 'HOST 2', 'five'], ['DR. WHO: 5:30 sharp', 'DR. WHO', '5:30 sharp'], ['ALEX:', 'ALEX', '']]) { const s = K.speakerOf(l); assert.ok(s, l); assert.deepEqual([s.name, s.text], [who, text], l); }
  for (const l of ['Cut it out.', 'Cut the engine and come on in.', 'Fade into the crowd and get out.', 'Est il là', 'Est. 1985, our shop', 'Cut out.']) assert.equal(K.isHeading(l), false, l);
  for (const l of ['FADE OUT.', 'CUT TO:', 'Cut to:', 'Fade in.', 'SMASH CUT TO:', 'FADE TO BLACK.', 'EST. HARBOR - DAY', 'INT. KITCHEN', 'int. kitchen', '## Title', 'SCENE 4']) assert.equal(K.isHeading(l), true, l);
  for (const l of ['NOTES', 'TITLE', 'ONE TWO THREE FOUR FIVE', 'Alex', 'ALEX: hi']) assert.equal(K.isName(l), '', l);
  for (const [l, n] of [['ALEX', 'ALEX'], ['MARY ANN (V.O.)', 'MARY ANN'], ["MOM (O.S.) (CONT'D)", 'MOM'], ['ALEX\t(V.O.)', 'ALEX'], ['ÉLODIE', 'ÉLODIE'], ['THE OLD TALL MAN', 'THE OLD TALL MAN']]) assert.equal(K.isName(l), n, l);
  const a = K.analyzeScript('SAM\nIt’s 5:30 in the morning.\nCut it out.\nNow.\n\nNOTES\nVISUAL: a lake', 150); assert.deepEqual(a.speakers, { SAM: 8 }, 'a time is not counted'); assert.equal(a.scenes, 0); assert.equal(a.spokenWords, 8);
});
test('reasoning is not part of a reply', () => {
  for (const [t, want] of [['<think>plan</think>\nALEX: a <think> b', 'ALEX: a <think> b'], ['<think>still going', ''], ['plan\n</think>\nReal', 'Real'], ['ALEX: hi\nThe tag </think> ends it.\nBye', 'ALEX: hi\nThe tag </think> ends it.\nBye'], ['<think>a</think>\nModels write <think>x</think> tags.\nEnd', 'Models write <think>x</think> tags.\nEnd'], ['Say <think>\n</think>\nnow', 'Say <think>\n</think>\nnow'], ['ALEX: a', 'ALEX: a'], ['', '']]) assert.equal(K.withoutReasoning(t), want, t);
});
test('a line is cut into pieces that add up to the line, in every language', () => {
  for (const t of ['Hello there, you.', '“Yes,” they said', 'こんにちは、今日はいい天気ですね。', 'สวัสดีครับทุกคน', 'mixed 今天 text']) { const p = K.pieces(t); assert.equal(p.join(''), t); assert.ok(p.length >= 3, t + ' ' + p.length); }
});
test('a hostile file cannot hang the window', () => {
  const S = ' '.repeat(100000), many = '/*'.repeat(50000);
  for (const [n, f] of [['@', () => F.fromFountain('@A' + S + '(')], ['>', () => F.fromFountain('>a' + S + 'b')], ['> and a separator', () => F.fromFountain('>' + S + 'b\u2028c')], ['comments', () => F.fromFountain(many)], ['rtf', () => F.fromRtf('{\\rtf1 a' + S + 'b}')], ['subtitles', () => F.fromSubtitles('a' + S + 'b -->\n' + '<i'.repeat(50000) + '\n' + '<v '.repeat(30000))],
    ['transition', () => K.isHeading('CUT TO' + S + 'x')], ['blank lines', () => F.fromFountain('\n'.repeat(100000) + 'x' + '\n '.repeat(50000))], ['reasoning', () => K.withoutReasoning(S + '\n'.repeat(50000) + S + '</think>x')],
    ['analysis (', () => K.analyzeScript('('.repeat(100000), 150)], ['analysis [', () => K.analyzeScript('['.repeat(100000), 150)], ['analysis {', () => K.analyzeScript('{'.repeat(100000), 150)], ['analysis .', () => K.analyzeScript('.'.repeat(100000) + 'a', 150)], ['words', () => K.spokenWords('('.repeat(100000))], ['kanji', () => F.fromRtf('{\\rtf1\\ansi\\ansicpg932 ' + "\\'83e".repeat(60000) + '}')],
    ['cues', () => F.toFountain('T', '[SFX '.repeat(20000), 'd')], ['cues in parentheses', () => K.analyzeScript('(SFX: '.repeat(15000), 150)],
    ['nested directions', () => K.analyzeScript('(a '.repeat(30000) + ')'.repeat(30000), 150)], ['open then closed', () => K.analyzeScript('('.repeat(50000) + 'a' + ')'.repeat(50000), 150)],
    ['a direction of 10 MB', () => K.spokenWords('SAM: (' + 'a '.repeat(5200000) + ')')],
    ['speaker', () => K.speakerOf('A:' + S + 'x\u2028y')], ['name', () => K.isName('AL' + S + 'x')], ['export', () => F.toFountain('T', 'A' + S + '(', 'd')]]) { const t = performance.now(); f(); assert.ok(performance.now() - t < 1500, n + ' took ' + Math.round(performance.now() - t) + ' ms'); }
});
