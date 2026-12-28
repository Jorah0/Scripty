/* Find a script and give it sounds. Scripty itself searches one place only: Wikisource, whose texts are free to use and whose API is meant for
   programs. The ASMR communities do not let programs search them (Reddit, AO3) or ask each reader to agree first (ScriptBin), so those searches
   open in the user's own browser. The scan only ever puts cues in: every word of the text stays as its author wrote it. */
(function (root) {
  'use strict';
  const K = typeof module !== 'undefined' && module.exports ? require('./scriptkit.js') : root.ScriptKit;
  const API = 'https://en.wikisource.org/w/api.php', MAX_TEXT = 400000, MAX_PAGE = 8e6;
  const VOICES = ['', 'F4A', 'M4A', 'A4A', 'F4M', 'M4F', 'F4F', 'M4M'];
  const words = s => String(s == null ? '' : s).replace(/[\u0000-\u001f"\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const web = (q, safe) => 'https://duckduckgo.com/?' + new URLSearchParams({ q, ...(safe ? { kp: '1' } : {}) });

  // ---------- where to look ----------
  /** Searches for the user's browser. voice: who speaks to whom, as these communities write it. safe: leave adult scripts out where the site can. */
  const SITES = [
    { id: 'reddit', label: 'r/ASMRScriptHaven', about: 'The largest community. Authors say in the post how a script may be used.',
      url: (q, voice, safe) => 'https://www.reddit.com/r/ASMRScriptHaven/search/?' + new URLSearchParams({ q: [q, voice, safe ? 'nsfw:no' : ''].filter(Boolean).join(' ') || 'script', restrict_sr: '1' }) },
    { id: 'scriptbin', label: 'ScriptBin', about: 'Scripts for audio performers. Much of it is for adults, and the site asks you to confirm your age.', adult: true,
      url: (q, voice, safe) => web(['site:scriptbin.works', 'asmr', q, voice].filter(Boolean).join(' '), safe) },
    { id: 'ao3', label: 'Archive of Our Own', about: 'Fan-made audio scripts. Ask the author before you perform one.',
      url: (q, voice, safe) => 'https://archiveofourown.org/works/search?' + new URLSearchParams({ 'work_search[query]': ['ASMR script', q, voice].filter(Boolean).join(' '), ...(safe ? { 'work_search[rating_ids]': '10' } : {}) }) },
    { id: 'web', label: 'The whole web', about: 'Blogs, shared documents and script shops.', url: (q, voice, safe) => web(['"asmr script"', q, voice].filter(Boolean).join(' '), safe) },
  ];
  const links = (q, voice, safe) => SITES.map(s => ({ id: s.id, label: s.label, about: s.about, adult: !!s.adult, url: s.url(words(q), VOICES.includes(voice) ? voice : '', safe) }));

  async function ask(params, fetchFn) {
    const u = new URL(API); u.search = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
    let res, raw;
    try { res = await fetchFn(u.href, { signal: AbortSignal.timeout(20000), redirect: 'error' }); raw = res.ok ? await res.text() : ''; } catch { throw new Error('Could not reach Wikisource. Check your internet connection.'); }
    if (res.status === 429) throw new Error('Wikisource is busy (too many searches). Try again in a minute.');
    if (!res.ok) throw new Error('Wikisource answered with an error (' + res.status + '). Try again later.');
    if (raw.length > MAX_PAGE) throw new Error('This text is too long for one script.');
    let j; try { j = JSON.parse(raw); } catch { throw new Error('Wikisource sent an answer Scripty could not read.'); }
    if (j && j.error) throw new Error(j.error.code === 'nosuchpageid' ? 'This text is no longer there.' : 'Wikisource could not do this. Try other words.');
    return j;
  }
  const plain = s => String(s || '').replace(/<[^<>]*>/g, '').replace(/&(amp|lt|gt|quot|#0?39|nbsp);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' }[e] || "'")).replace(/\s+/g, ' ').trim();
  const pageOf = id => 'https://en.wikisource.org/?curid=' + id;
  // pages that list works instead of being one (their search takes 300 letters at most), and books nobody reads to fall asleep
  const NO_LISTS = ' -hastemplate:Disambiguation -hastemplate:Versions -hastemplate:Translations', DRY = /cyclop(?:æ|ae)dia|britannica|statutes|dictionary|advertisement|congress|constitution|treaty|supreme court|\bv\. |(?:^|\/)(?:index|contents|preface|errata|glossary)$/i;
  /** Texts to read aloud: [{ id, title, words, about, page }]. */
  async function find(q, fetchFn) {
    q = words(q);
    if (!q) throw new Error('Type what you are looking for.');
    const j = await ask({ action: 'query', list: 'search', srsearch: q + NO_LISTS, srnamespace: '0', srlimit: '50', srprop: 'wordcount|snippet' }, fetchFn);
    return (j && j.query && Array.isArray(j.query.search) ? j.query.search : []).filter(r => r && Number.isSafeInteger(r.pageid) && r.pageid > 0 && r.wordcount >= 60 && r.wordcount <= 40000 && !DRY.test(r.title))
      .map(r => ({ id: r.pageid, title: String(r.title).slice(0, 200), words: r.wordcount, about: plain(r.snippet).slice(0, 240), page: pageOf(r.pageid) }));
  }
  /** One of them, as the web page it is. The window reads its text out; nothing of the page is ever shown. */
  async function get(id, fetchFn) {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Unknown text.');
    const j = await ask({ action: 'parse', pageid: String(id), prop: 'text' }, fetchFn), p = j && j.parse;
    if (!p || typeof p.text !== 'string') throw new Error('This text is no longer there.');
    return { id, title: String(p.title || '').slice(0, 200), html: p.text, page: pageOf(id) };
  }
  /** From the parsed page: takes out what is not the work itself, and names the author and what its licence asks. fromPage: ScriptFile.fromPage. */
  function fromWiki(doc, fromPage) {
    const by = doc.querySelector('.ws-header .fn, .ws-header .contributor-text'), author = by ? by.textContent.replace(/\s+/g, ' ').trim().replace(/^by /i, '').slice(0, 120) : '';
    for (const x of doc.querySelectorAll('style, script, .licensetpl')) x.remove(); // .licensetpl: data for machines, such as "Public domain false"
    const licence = [...doc.querySelectorAll('.licenseContainer')].map(x => x.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ').slice(0, 600);
    for (const x of doc.querySelectorAll('.ws-header, .ws-noexport, .noprint, .pagenum, .mw-editsection, .reference, .references, .mw-references-wrap, .licenseContainer, .toc, #toc, figure')) x.remove();
    return { author, licence, text: fromPage(doc).replace(/[\u200b\ufeff]/g, '').trim() };
  }

  // ---------- what a text says about itself ----------
  const TERMS = /\b(free to use|feel free to|permission|monetis|monetiz|paywall|credit (?:me|the|to|is|goes|required)|please credit|do not (?:use|repost|copy|read|perform)|don[’']t (?:use|repost|copy)|no ai\b|ai voices?|terms of use|all rights reserved|creative commons|cc[ -]by|cc0|non-?commercial)/i;
  /** Lines in which the author seems to say how it may be used. For the user to read: this decides nothing. */
  const terms = text => [...new Set(String(text).split('\n').map(l => l.trim()).filter(l => l && l.length < 600 && TERMS.test(l)))].slice(0, 8).map(l => l.slice(0, 300));
  const adult = text => /\b(?:nsfw|18\s?\+|r18|explicit|erotic|erotica|gone ?wild)(?!\w)/i.test(String(text));
  const titleOf = text => (String(text).split('\n').map(l => l.trim()).find(Boolean) || '').replace(/^#+\s*/, '').replace(/\[[^\[\]]*\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);

  // ---------- the scan ----------
  // id: the built-in sound it has to lead to. note: in a direction like (rain starts). said: in what is spoken, so it asks for more than the bare word. on: it goes on, so once is enough.
  const SOUNDS = [
    { id: 'thunder', cue: 'Distant thunder', note: /\bthunder/i, said: /\bthunder(?:s|ed|clap|storm)?\b/i },
    { id: 'rain', cue: 'Gentle rain', on: true, note: /\b(?:rain(?:s|ing|fall|drops?)?|drizzl\w*|downpour)\b/i, said: /\b(?:raining|rainfall|raindrops?|rain[- ]storm|(?:hear|listen to|sound of|patter of|drum(?:ming)? of) (?:the |that |this )?(?:\w+ )?rain|rain (?:is |was |came |comes |keeps |kept |began to |begins to )?(?:fall|fell|patter|tap|drum|beat|pour|hit|against|on the|outside)\w*)/i },
    { id: 'ocean', cue: 'Ocean waves', on: true, note: /\b(?:ocean|waves|surf|seashore)\b/i, said: /\b(?:(?:hear|listen to|sound of|roar of|murmur of) (?:the )?(?:\w+ )?(?:ocean|sea|waves|surf)|waves (?:are |were )?(?:break|broke|crash|lap|roll|wash)\w*)/i },
    { id: 'fire', cue: 'Fire crackle', on: true, note: /\b(?:fire(?:place)?|campfire|hearth|embers|crackl\w+)\b/i, said: /\b(?:fire(?:place)? (?:is |was )?(?:crackl|burn|blaz|glow|roar)\w*|crackl\w+ (?:fire|flames|logs|hearth)|(?:light|lit|stoke|stir)(?:s|ed|red|ring|ing)? (?:the |a |up the )?fire\b|(?:by|beside|before) the (?:\w+ )?(?:fire|fireside|hearth)\b)/i },
    { id: 'wind', cue: 'Soft wind', on: true, note: /\b(?:wind(?! (?:up|down)\b)|breeze|gusts?)\b/i, said: /\b(?:(?:hear|listen to|sound of) (?:the )?(?:\w+ )?wind|wind (?:is |was |came |began to )?(?:blow|blew|howl|moan|sigh|whistl|rush|whisper)\w*)/i },
    { id: 'birds', cue: 'Birds chirping', on: true, note: /\b(?:birds?|birdsong|chirp\w*)\b/i, said: /\b(?:birdsong|birds? (?:are |were |is |was )?(?:sing|sang|chirp|twitter)\w*|song of (?:the )?birds?)/i },
    { id: 'clock', cue: 'Clock ticking', on: true, note: /\b(?:clock|ticking)\b/i, said: /\bclock (?:is |was )?tick\w*|\btick(?:ing)? of (?:the |a )?clock|\btick[- ,]+tock/i },
    { id: 'heartbeat', cue: 'Slow heartbeat', note: /\bheart ?beat/i, said: /\b(?:hear|listen to|feel) (?:my|your|his|her|the) heart ?beat|\bheart(?:beat)? (?:is |was )?(?:beating|thumping|pounding)/i },
    { id: 'knock', cue: 'Soft knock', note: /\bknock/i, said: /\bknock(?:s|ed|ing)? (?:on|at|upon) (?:the|my|your|his|her|a)\b|\bknock,? knock\b/i },
    { id: 'door', cue: 'Door creak', note: /\bdoor\b/i, said: /\b(?:open|clos|shut|lock)(?:s|es|ed|ing|e)? (?:the|my|your|his|her) (?:\w+ )?door\b|\bdoor (?:creak|opened|opens|swung|swings|closed|closes)/i },
    { id: 'footsteps', cue: 'Footsteps', note: /\b(?:foot ?steps?|walk(?:s|ing)? (?:in|over|away|closer|to)|pacing)\b/i, said: /\bfoot ?steps\b/i },
    { id: 'water', cue: 'Pouring water', note: /\b(?:pour\w*|water|drip\w*|bath|stream)\b/i, said: /\bpour(?:s|ed|ing)? (?:(?:you|you both|him|her|us|out|myself|some|the|a|in) ){0,4}(?:\w+ )?(?:tea|coffee|water|wine|milk|cocoa|chocolate|glass|cup|drink)\b|\b(?:hear|listen to|sound of|murmur of) (?:the )?(?:\w+ )?(?:stream|river|brook|water)\b/i },
    { id: 'glass', cue: 'Glass clink', note: /\b(?:clink\w*|glass(?:es)?|cups?|mugs?|teacups?)\b/i, said: /\bclink\w*/i },
    { id: 'paper', cue: 'Page turn', note: /\b(?:page|pages|book|paper)\b/i, said: /\b(?:turn|flip)(?:s|ped|ed|ping|ing)? (?:the|a|another|to the next|over the) ?(?:next )?page|\bopen(?:s|ed|ing)? (?:the|this|my|his|her|a) (?:\w+ )?book\b/i },
    { id: 'pen', cue: 'Pen writing', note: /\b(?:pen|pencil|writing|writes|scribbl\w*)\b/i, said: /\b(?:writ(?:e|es|ing)|not(?:e|ing)|jot(?:ting)?) (?:this|that|it) down\b|\bscribbl\w+/i },
    { id: 'brush', cue: 'Soft brushing', note: /\b(?:brush\w*|comb(?:s|ing)?)\b/i, said: /\b(?:brush|comb)(?:es|s|ed|ing)? (?:out |through )?(?:your|her|his|my|the) (?:\w+ )?(?:hair|face|cheeks?|forehead|ears?|shoulders?|microphone|mic)\b/i },
    { id: 'scratch', cue: 'Gentle scratching', note: /\bscratch/i, said: /\bscratch(?:es|ed|ing)? (?:at )?(?:your|the|her|his) (?:\w+ )?(?:head|scalp|back|hair|neck|shoulders?|microphone|mic|chin)\b/i },
    { id: 'tap', cue: 'Gentle tapping', note: /\btap(?:s|ping)?\b/i, said: /\btap(?:s|ped|ping)? (?:on |at |against )?(?:the|my|your|this|a) (?:\w+ )?(?:glass|window|pane|box|wood|table|lid|bottle|microphone|mic|nails?|shoulder)\b|\btap,? tap\b/i },
    { id: 'crinkle', cue: 'Soft crinkling', note: /\b(?:crinkl\w*|rustl\w*|unwrap\w*|wrapper|foil)\b/i, said: /\b(?:crinkl\w+|unwrap(?:s|ped|ping)? (?:the|this|your|a)|rustl\w+ of)\b/i },
    { id: 'typing', cue: 'Keyboard typing', note: /\b(?:typing|keyboard|types)\b/i, said: /\btyping (?:on|away|this|that|it)\b/i },
    { id: 'zipper', cue: 'Zipper', note: /\b(?:un)?zip(?:s|per|ping|ped)?\b/i, said: /\b(?:un)?zip(?:s|ping|ped)? (?:up |open )?(?:the|my|your|this)\b/i },
  ];
  const APART = 120; // words between two cues of the same short sound
  const soundOf = label => { const m = K.matchSound(label, [], K.BUILTIN_SOUNDS); return m ? m.id : ''; };
  const wordsIn = s => (s.match(/\S+/g) || []).length;
  const TAGGED = /\b[FMANT]{1,3}4[FMANT]{1,3}\b/; // the line of tags above a script
  /** A direction in the author's own way of writing: (door opens), [soft rain], {knocking}, *footsteps*. */
  const NOTE = /\(([^()\n]{2,90})\)|\[([^\[\]\n]{2,90})\]|\{([^{}\n]{2,90})\}|(?<![*\w])\*([^*\n]{2,90})\*(?![*\w])/g;
  const QUIET = /^(?:a )?(?:(very long|long|short|brief|slight|small) )?(pause|silence|beat)s?(?: here)?[.…]*$/i;
  /** Words that make it a sentence, or something said to the listener: such a text is never taken out, whatever it stands in. */
  const PROSE = /["“”]|\b(?:o|i|me|my|he|she|it|we|us|they|you|your|who|which|that|for|was|were|is|are|am|had|has|have|did|would|could|should|said|but|because|though|if|when|listen|hear|feel|let|come|turn|look)\b/i;
  /** A sound that ends, or is not there. */
  const OVER = /\b(?:no|not|without|stop(?:s|ped|ping)?|end(?:s|ed|ing)?|cease[sd]?|fad(?:es?|ed|ing)(?! in\b)|d(?:ies|ied|ying) (?:down|away|out)|(?:go|goes|going|went|grows?|falls?) (?:quiet|silent|still)|quiet(?:er|s)|turn(?:s|ed)? off)\b/i;
  const APPARATUS = /^(?:footnote|illustration|image|figure|page|note|chapter|continued|https?:)/i, TITLE = /\d|,|\p{Lu}\S*\s.*\p{Lu}/u; // a title or a date: (Book the First), (Glass, 1992)
  const ENDS = /(?<![.!?…])[.!?…]+["”’')\]*_]*(?=\s*$|\s+[^\s\p{Ll}])/gu, SHORT = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Dr|St|No|Nos|Vol|Capt|Col|Prof|Rev|Lt|Mt|Messrs|Mme|Jr|Sr|Gen|Sgt|Ft|etc|e\.g|i\.e|[ap]\.m|[A-HJ-Z])$/u;
  /** As much of a long text as is looked at, up to the end of a line or a word. */
  function head(text) {
    text = String(text);
    if (text.length <= MAX_TEXT) return text;
    const n = Math.max(text.lastIndexOf('\n', MAX_TEXT), 0) || Math.max(text.lastIndexOf(' ', MAX_TEXT), 0) || MAX_TEXT;
    return text.slice(0, n);
  }
  /** Lines that take no cue: headings, notes, and a name above its dialogue (with a cue after it, it would be read as speech). */
  const noCue = line => !line.trim() || K.isHeading(line) || TAGGED.test(line) || !!K.isName(line) || K.isLabel(line) || K.isNoteLine(line);
  /** The line with these stretches as spaces, so every place stays the same. */
  function blank(line, gaps) {
    let out = '', k = 0;
    for (const [a, b] of gaps) { if (b <= k) continue; out += line.slice(k, Math.max(k, a)) + ' '.repeat(b - Math.max(k, a)); k = b; }
    return out + line.slice(k);
  }

  /** What the scan would put in: [{ start, end, text, kind, label, line }]. 'note': a direction becomes a cue that plays, in the author's own words.
      Only a text that can be nothing else is replaced so: in brackets, at the start of a sentence, a few words that name the sound. Any other stays,
      and gets its cue after it. 'add': a new cue after a sentence. Nothing is applied here. */
  function scan(text) {
    text = head(text);
    const out = [], have = K.parseCues(text), used = new Map(); let pos = 0, count = 0, h = 0; // used: sound -> every place it plays at, in words. count: the words before this line
    const steady = new Set(have.filter(c => c.kind !== 'pause').map(c => soundOf(c.label)).filter(id => (SOUNDS.find(s => s.id === id) || {}).on));
    const put = (id, place) => { if (!used.has(id)) used.set(id, []); used.get(id).push(place); }, mark = (s, place) => { put(s.id, place); if (s.on) steady.add(s.id); };
    const there = (s, from, to) => (s.on ? steady.has(s.id) : (used.get(s.id) || []).some(p => p > from - APART && p < to + APART)); // it goes on, or plays close to these words
    for (const line of text.split('\n')) {
      const at = pos, mine = []; pos += line.length + 1;
      while (h < have.length && have[h].start < pos) { mine.push(have[h]); h++; }
      const cueGaps = mine.map(c => [c.start - at, Math.min(line.length, c.end - at)]), words = new Uint32Array(line.length + 1); // words[i]: how many begin before i. Cues are no words, so a second scan counts as the first did
      const skip = noCue(line) || /^\s*tags?\s*:/i.test(line) || (line.match(/\[[^\[\]]*\]/g) || []).length - mine.length >= 2; // a line of tags
      if (!skip) { for (const m of blank(line, cueGaps).matchAll(/\S+/g)) words[m.index + 1] = 1; for (let i = 1; i < words.length; i++) words[i] += words[i - 1]; }
      for (const c of mine) if (c.kind !== 'pause') put(soundOf(c.label), count + words[c.start - at]);
      if (skip) continue;
      const who = K.speakerOf(line), name = who && who.par ? (/^[^:：()（）]*[(（][^()（）]*[)）][\s*]*[:：]/.exec(line) || [line])[0].length : 0; // "WREN (softly):" says how it is said
      const gaps = [[0, name], ...cueGaps]; const whole = line.trim().length; let mi = 0;
      for (const m of line.matchAll(NOTE)) {
        const a = m.index, b = a + m[0].length, inner = (m[1] || m[2] || m[3] || m[4]).trim(), star = m[4] != null;
        while (mi < mine.length && mine[mi].end <= at + a) mi++;
        if (a < name || (mi < mine.length && mine[mi].start < at + b)) continue;
        const alone = m[0].length === whole, before = line.slice(Math.max(name, a - 40), a), first = !before.trim() || /[.!?…:：)\]}"”’*]["”’*]*\s*$/.test(before);
        const q = QUIET.exec(inner);
        if (q) {
          if (/pause/i.test(q[2]) ? star && !first : star ? !alone : !first) continue; // "my heart skipped a *beat*"
          if (!name && !line.slice(0, a).trim() && K.speakerOf(line.slice(b))) { gaps.push([a, b]); continue; } // "(pause) Okay: …" would make Okay a name
          out.push({ start: at + a, end: at + b, text: '[PAUSE ' + (/long/i.test(q[1] || '') ? 4 : q[1] ? 1 : 2) + 's]', kind: 'note', label: 'Pause', line: inner }); gaps.push([a, b]); continue;
        }
        if (APPARATUS.test(inner) || (m[2] != null && line[b] === '(') || (m[1] != null && line[a - 1] === ']') || OVER.test(inner)) { gaps.push([a, b]); continue; }
        if (star ? PROSE.test(inner) || (!first && wordsIn(inner) < 2) : !first) continue; // "I *love* the *rain*": stressed // words that are said: the sentences below look at them
        if (!star && TITLE.test(inner)) { gaps.push([a, b]); continue; }
        const s = wordsIn(inner) <= 12 && SOUNDS.find(x => x.note.test(inner));
        gaps.push([a, b]);
        if (!s) continue;
        // taken out only when it can be nothing else; and not before "Listen: …", which would then be read as a name
        const sure = star ? alone && !/^\p{Lu}|[.!?…]$/u.test(inner) : !/[.!?…]$/.test(inner) && !(!name && !line.slice(0, a).trim() && K.speakerOf(line.slice(b)));
        const own = inner.replace(/^(?:sfx|fx|sounds?(?: effects?)?(?: of)?)\b\s*[:\-–]?\s*/i, '').replace(/[.…]+$/, '').trim(), itself = sure && !PROSE.test(inner) && wordsIn(own) <= 6 && !/[\[\]]/.test(own) && soundOf(own) === s.id, label = itself ? own : s.cue;
        if (!itself && there(s, count + words[a], count + words[b])) continue; // *knock* *knock* *knock*: one
        out.push({ start: at + (itself ? a : b), end: at + b, text: (itself ? '' : ' ') + '[SFX: ' + label + ']', kind: 'note', label, line: inner }); mark(s, count + words[itself ? a : b]);
      }
      // what is spoken, sentence by sentence; what was dealt with above is blanked
      const hidden = blank(line, gaps.sort((x, y) => x[0] - y[0]));
      const stops = [...hidden.matchAll(ENDS)].filter(m => !(m[0][0] === '.' && SHORT.test(hidden.slice(Math.max(0, m.index - 6), m.index)))).map(m => m.index + m[0].length), full = hidden.trimEnd().length;
      if (full && stops[stops.length - 1] !== full) stops.push(full);
      let from = 0, open = 0, stars = 0, quote = 0;
      for (const end of stops) {
        const said = hidden.slice(from, end), first = count + words[from], last = count + words[end]; from = end;
        for (const c of said) if (c === '(' || c === '[' || c === '{') open++; else if (c === ')' || c === ']' || c === '}') open = Math.max(0, open - 1); else if (c === '*') stars++; else if (c === '“') quote++; else if (c === '”') quote = Math.max(0, quote - 1); else if (c === '"') quote = quote ? 0 : 1;
        const s = said.trim() && !open && !quote && stars % 2 === 0 && !/\b(?:stopped|ceased|no (?:sound|rain|wind|footsteps|birds))\b/i.test(said) && SOUNDS.find(x => x.said.test(said) && !there(x, first, last)); // never inside a bracket or a stressed passage
        if (s) { out.push({ start: at + end, end: at + end, text: ' [SFX: ' + s.cue + ']', kind: 'add', label: s.cue, line: said.trim().slice(-140) }); mark(s, last); }
      }
      count += words[line.length];
    }
    return out.sort((a, b) => a.start - b.start || a.end - b.end);
  }
  /** Where quiet belongs when a text has no pauses: after each paragraph but the last. Empty when it has some. */
  function pauses(text) {
    text = head(text);
    if (K.parseCues(text).some(c => c.kind === 'pause')) return [];
    const all = text.split('\n'), last = all.reduce((n, l, i) => (l.trim() ? i : n), -1), blocks = all.some((l, i) => !l.trim() && i < last), out = []; let pos = 0;
    all.forEach((l, i) => {
      const end = pos + l.length - (l.endsWith('\r') ? 1 : 0); pos += l.length + 1;
      if (i >= last || !l.trim() || K.isHeading(l) || (blocks ? all[i + 1].trim() : wordsIn(l) < 12)) return;
      out.push({ start: end, end, text: '\n[PAUSE 2s]', kind: 'pause', label: 'Pause', line: '' });
    });
    return out;
  }
  /** The text with these edits. One that would touch another is left out, so nothing is ever written twice or cut. */
  function apply(text, edits) {
    let out = '', at = 0;
    for (const e of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) { if (e.start < at) continue; out += text.slice(at, e.start) + e.text; at = e.end; }
    return out + text.slice(at);
  }

  // ---------- more, from the user's own AI ----------
  function prompt(text) {
    const system = 'You place sound cues in an ASMR script that someone else wrote. You never write, change or repeat any of its text.\n' +
      'Answer only with lines like this one, one per cue: the number of the line after which the sound plays, then the cue.\n12: [SFX: kettle whistling softly]\n' +
      'A cue names one soft, concrete sound that can be recorded, in 2 to 6 words. Choose sounds the text itself asks for. At most one per line and about one per 60 words. No music, no voices.';
    return { system, user: String(text).split('\n').map((l, i) => (l.trim() ? '[' + (i + 1) + '] ' + l : '')).filter(Boolean).join('\n') };
  }
  /** Its answer as edits. Anything that is not a sound cue for an existing line is dropped, so it cannot add words. */
  function parse(out, text) {
    const all = String(text).split('\n'), at = []; let pos = 0; for (const l of all) { at.push(pos + l.trimEnd().length); pos += l.length + 1; }
    const seen = new Set(), edits = [];
    for (const raw of String(out || '').split('\n')) {
      const m = /^\s*\[?(\d{1,6})\]?\s*[:.)\-]?\s*\[\s*SFX\s*:\s*([^\[\]\n]{2,80})\]\s*$/i.exec(raw), n = m ? Number(m[1]) : 0, l = n ? all[n - 1] : '';
      if (!l || noCue(l) || seen.has(n) || K.parseCues(l).some(c => c.kind !== 'pause')) continue;
      const label = m[2].replace(/\s+/g, ' ').trim(); if (!label) continue;
      seen.add(n); edits.push({ start: at[n - 1], end: at[n - 1], text: ' [SFX: ' + label + ']', kind: 'ai', label, line: l.trim().slice(-140) });
      if (edits.length >= 80) break;
    }
    return edits;
  }
  const api = { VOICES, SITES, SOUNDS, MAX_TEXT, head, links, find, get, fromWiki, terms, adult, titleOf, scan, pauses, apply, prompt, parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ScriptSearch = api;
})(typeof window !== 'undefined' ? window : globalThis);
