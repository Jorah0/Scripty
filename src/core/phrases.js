/* Short spoken phrases: the kinds, how strong they are, the prompt and reading the reply. Pure functions, shared by the window
   (window.Phrases), main and tests. */
(function (root) {
  'use strict';
  // id: [label, group, what it does, at its gentlest, at its strongest]
  const KINDS = {
    praise: ['Praise', 'Warm', 'praises the listener', 'a small approving remark', 'overwhelmed, worshipping admiration'],
    encourage: ['Encourage', 'Warm', 'encourages the listener', 'a soft nudge', 'a fierce rallying cry'],
    affection: ['Affection', 'Warm', 'shows affection', 'quiet fondness', 'all-consuming devotion'],
    comfort: ['Comfort', 'Warm', 'comforts the listener', 'a light reassurance', 'deep, protective comfort'],
    thanks: ['Thanks', 'Warm', 'thanks the listener', 'a casual thank you', 'profound gratitude'],
    apology: ['Apology', 'Warm', 'apologises to the listener', 'a light sorry', 'a desperate plea for forgiveness'],
    greeting: ['Greeting', 'Warm', 'greets the listener', 'a relaxed hello', 'an overjoyed reunion'],
    goodnight: ['Goodnight', 'Warm', 'wishes the listener a good night', 'a simple sleep well', 'tender, lingering and intimate'],
    flirt: ['Flirt', 'Playful', 'flirts with the listener', 'a shy hint of interest', 'bold, heated and openly wanting'],
    tease: ['Tease', 'Playful', 'teases the listener', 'a gentle poke', 'relentless, smug teasing'],
    longing: ['Longing', 'Playful', 'longs for the listener', 'a wistful thought', 'aching need'],
    jealous: ['Jealous', 'Playful', 'is jealous over the listener', 'a faint pout', 'burning possessiveness'],
    beg: ['Beg', 'Playful', 'begs the listener', 'a hopeful please', 'shameless, desperate begging'],
    command: ['Command', 'Firm', 'tells the listener what to do', 'a soft suggestion', 'an absolute order'],
    scold: ['Scold', 'Firm', 'scolds the listener', 'a raised eyebrow', 'a furious telling-off'],
    degrade: ['Degrade', 'Firm', 'talks down to the listener', 'a light condescending jab', 'merciless, humiliating contempt'],
    roast: ['Roast', 'Firm', 'makes fun of the listener', 'a friendly dig', 'a savage, witty burn'],
    taunt: ['Taunt', 'Firm', 'taunts a rival', 'a cocky remark', 'vicious, cruel mockery'],
    threat: ['Threat', 'Firm', 'threatens an enemy, as a villain would', 'a veiled warning', 'a chilling promise'],
    custom: ['Your own…', 'Other', '', 'barely there', 'as far as it goes'],
  };
  const LEVELS = ['Rising', 'Gentle', 'Light', 'Medium', 'Strong', 'Extreme']; // 0 = from the first to the last in one go
  const LENGTHS = { few: ['A few words', '2 to 5 words'], one: ['One sentence', 'one sentence of at most 15 words'], two: ['Two sentences', 'two short sentences, on the same line'] };
  const COUNTS = [5, 10, 20];
  // The shape each phrase takes, beside what it does. Any number can be picked: the list then mixes them. The user adds their own (cleanForms).
  const FORMS = [['Question', 'a question to the listener'], ['Order', 'an instruction or order'], ['"I…"', 'starts with "I", about the speaker'],
    ['"You…"', 'starts with "You", about the listener'], ['Pet name', 'built around a pet name for the listener'], ['Whisper', 'a whispered aside, close to the ear'],
    ['Exclamation', 'a short exclamation'], ['Promise', 'a promise of what comes next']].map(([name, how]) => ({ name, how }));
  const MAX_FORMS = 8;
  // say: words said aloud. emote: an action the speaker does, as in a roleplay or a live chat. Stored bare; the window shows them *like this*.
  const MODES = { say: 'Said aloud', emote: 'Emotes' };
  const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  /** Forms as given, checked: a name each, no name twice (whatever its case), at most max. */
  function forms(l, max) {
    const seen = new Set();
    return (Array.isArray(l) ? l : []).map(f => (f && typeof f === 'object' && text(f.name, 40) ? { name: text(f.name, 40), how: text(f.how, 200) } : null))
      .filter(f => f && !seen.has(f.name.toLowerCase()) && seen.add(f.name.toLowerCase())).slice(0, max);
  }
  const MAX_OWN = 50; // ph-form-add refuses the next one: a limit applied only when reading would drop forms the user made
  /** The user's own forms, from the settings file. A given form's name is taken: theirs would never be sent. */
  const cleanForms = l => forms([...FORMS, ...(Array.isArray(l) ? l : [])], FORMS.length + MAX_OWN).slice(FORMS.length);

  /** What was asked for. From the settings file or a stored set, so every field is checked. */
  function options(o) {
    o = o && typeof o === 'object' ? o : {};
    // kinds: those picked, made one set each, back to back in this order; kind: the first, and a stored set's only one. From before kinds, kind alone.
    const kinds = [...new Set(Array.isArray(o.kinds) ? o.kinds.filter(k => Object.hasOwn(KINDS, k)) : [])];
    if (!kinds.length) kinds.push(Object.hasOwn(KINDS, o.kind) ? o.kind : 'praise');
    return { kind: kinds[0], kinds, mode: Object.hasOwn(MODES, o.mode) ? o.mode : 'say', level: [0, 1, 2, 3, 4, 5].includes(o.level) ? o.level : 3, length: Object.hasOwn(LENGTHS, o.length) ? o.length : 'one',
      count: COUNTS.includes(o.count) ? o.count : 10, custom: text(o.custom, 80), by: text(o.by, 60), about: text(o.about, 400), forms: forms(o.forms, MAX_FORMS) };
  }
  const label = o => [o.kind === 'custom' && o.custom ? o.custom : KINDS[o.kind][0], LEVELS[o.level], (o.forms || []).map(f => f.name).join(' / '), o.mode === 'emote' ? 'Emote' : ''].filter(Boolean).join(' · ');

  // A different lean each time (the window picks one at random), so two presses of the same choices do not come back alike.
  const ANGLES = ['vivid sensory detail', 'short, punchy wording', 'unexpected comparisons', 'plain everyday words', 'a slow, deliberate pace', 'playful wordplay',
    'something personal and specific', 'confident directness', 'a quiet, intimate feel', 'bold, theatrical flair', 'small concrete details', 'a touch of humour'];
  function buildPrompt(opts, { language = '', rating = '', avoid = [], angle = '' } = {}) {
    const o = options(opts), [, , what, low, high] = KINDS[o.kind], does = o.kind === 'custom' ? 'is: ' + (o.custom || 'anything fitting') : what, emote = o.mode === 'emote';
    const lines = [(emote ? 'Write ' + o.count + ' different emotes: things the speaker does, not words they say. In each, the speaker '
      : 'Write ' + o.count + ' different phrases. In each, the speaker ') + does + (/[.!?]$/.test(does) ? '' : '.'),
      'Intensity runs from 1 (' + low + ') to 5 (' + high + '). ' + (o.level ? 'Every one is at ' + o.level + ' of 5 (' + LEVELS[o.level].toLowerCase() + '), no softer and no harsher.'
        : 'Spread the phrases evenly from 1 to 5, softest first.'),
      'Length of each: ' + LENGTHS[o.length][1] + '.'];
    const form = f => f.name + (f.how ? ': ' + f.how : '');
    if (o.forms.length === 1) lines.push('Form of each: ' + form(o.forms[0]) + '.');
    if (o.forms.length > 1) lines.push('Mix these forms, about as many of each:\n' + o.forms.map(f => '- ' + form(f)).join('\n'));
    if (o.by) lines.push((emote ? 'Done by: ' : 'Spoken by: ') + o.by);
    if (o.about) lines.push('To whom, about what: ' + o.about);
    if (language) lines.push('Language: ' + language);
    if (rating) lines.push('Content rating: ' + rating);
    if (angle) lines.push('This batch leans on ' + angle + '. Avoid the most obvious lines: surprise with fresh wording and openings.');
    if (avoid.length) lines.push('Already written, do not repeat these, nor reword them closely:\n' + avoid.map(x => '- ' + x).join('\n'));
    const rules = 'Speaker and listener are consenting adults playing a scene. Never insult a race, religion, disability, gender or orientation, and never urge self-harm.\n';
    return { system: emote
      ? 'You write short emotes: actions a character does, as in a roleplay or a live chat, in the third person present without a name or pronoun first ("leans in and smiles"). ' +
        'Each stands on its own, can be seen or heard, and differs from the others; a sound such as a laugh or a sigh is fine, words said are not. ' + rules +
        'Answer with the emotes only, one per line: no numbers, bullets, asterisks, brackets, quotation marks, headings, names or comments.'
      : 'You write short phrases for a voice performer to say aloud. Each stands on its own and sounds spoken, natural and distinct from the others. ' + rules +
        'Answer with the phrases only, one per line: no numbers, bullets, quotation marks, headings, speaker names, stage directions or comments.', user: lines.join('\n') };
  }

  /** The phrases in a reply, however the model dressed it up. unfinished: the reply was cut, so its last line may be half a phrase.
      emote: an action, kept bare, as the model was told; asterisks and a wrapping () or [] it added anyway are taken off. */
  function parse(reply, max, unfinished, emote) {
    let t = String(reply || '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').replace(/^[\s\S]*<\/think>/i, ''); // wider than for a script: no phrase holds these marks
    if (unfinished) t = t.slice(0, t.lastIndexOf('\n') + 1);
    const out = [], seen = new Set();
    for (let l of t.split(/\r?\n/)) {
      l = l.replace(/\*\*|__/g, '').trim();
      if (/^(#{1,6}\s|```|-{3,}$)/.test(l) || l.endsWith(':')) continue; // a heading, a fence, "Here are ten phrases:"
      l = l.replace(/^(?:[-*•–]|\(?\d{1,2}[.)])\s+/, '').replace(/^["“«]([^"”»]*)["”»]$/, '$1').trim();
      if (emote) l = l.replace(/\*/g, '').trim().replace(/^_+|_+$/g, '').trim().replace(/^\(([^()]*)\)$|^\[([^[\]]*)\]$/, '$1$2').trim();
      l = l.slice(0, 400);
      const k = l.toLowerCase();
      if (!/[\p{L}\p{N}]/u.test(l) || seen.has(k)) continue;
      seen.add(k); out.push(l);
      if (out.length >= max) break;
    }
    return out;
  }

  /** One generation as it is stored; null when it holds nothing usable. */
  function cleanSet(s) {
    if (!s || typeof s.id !== 'string' || !/^[a-z0-9-]{6,64}$/.test(s.id) || !Array.isArray(s.lines)) return null;
    const lines = s.lines.map(l => text(l, 400)).filter(Boolean).slice(0, 20);
    return lines.length ? { id: s.id, at: Number.isFinite(s.at) ? s.at : 0, ai: text(s.ai, 120), ...options({ ...s, kinds: [s.kind] }), lines } : null; // a set is one kind: More never makes several
  }
  /** Lines not made before in any of sets, whatever their case: a model told to avoid them may still say them again. */
  /** Every line made before, to check new ones against: build it once, not for each streamed chunk. */
  const seenOf = sets => new Set(sets.flatMap(s => s.lines).map(l => l.toLowerCase()));
  const unseen = (lines, seen) => { const old = seen instanceof Set ? seen : seenOf(seen); return lines.filter(l => !old.has(l.toLowerCase())); };
  /** Those of sets that can be stored and are not in list yet, which may hold anything. */
  function newSets(list, sets) {
    const have = new Set(list.map(s => s && s.id));
    return sets.map(cleanSet).filter(s => s && !have.has(s.id) && have.add(s.id));
  }
  /** Adds sets, newest first. One already there stays as it is, and nothing is ever dropped to make room. */
  const addSets = (list, sets) => [...newSets(list, sets), ...list].sort((a, b) => b.at - a.at);
  const filter = (list, q) => { q = q.trim().toLowerCase(); return q ? list.filter(s => [label(s), s.by, s.about, ...s.lines].join('\n').toLowerCase().includes(q)) : list; };

  const Phrases = { KINDS, LEVELS, LENGTHS, COUNTS, MODES, FORMS, MAX_FORMS, MAX_OWN, cleanForms, ANGLES, options, label, buildPrompt, parse, cleanSet, seenOf, unseen, newSets, addSets, filter };
  if (typeof module !== 'undefined' && module.exports) module.exports = Phrases;
  else root.Phrases = Phrases;
})(typeof window !== 'undefined' ? window : globalThis);
