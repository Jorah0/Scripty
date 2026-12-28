/* Expand in parts: make a script longer without writing it again. The AI only names places and new text; this puts them in. So every line the
   user wrote stays as it is by construction, except the few the AI may adjust: the ending, and the lines that touch something new. */
(function (root) {
  'use strict';
  const K = typeof module !== 'undefined' && module.exports ? require('./scriptkit.js') : root.ScriptKit;
  const PART = 700, MAX_PARTS = 40, ENDING = 3; // words asked for at a time; most parts in one go; how many last lines count as the ending
  const said = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const full = l => l.text.trim() !== '';

  /** A line is { text } as the user wrote it, { text, group } when it is new, { text, was, group } when it was adjusted. */
  const open = text => ({ lines: String(text).split(/\r?\n/).map(t => ({ text: t })), part: 0 });
  /** How many parts it takes to come from `have` words to `want`. */
  function plan(have, want) {
    const need = Math.max(0, Math.round(want - have)), parts = Math.min(MAX_PARTS, Math.ceil(need / PART));
    return { need, parts, each: parts ? Math.ceil(need / parts) : 0 };
  }
  /** The lines (from 1) this part may add after. where: 'spread' through the script, 'end' before the ending, or a line object to add after. */
  function zone(doc, where, i, n) {
    const L = doc.lines, last = L.length;
    if (where && typeof where === 'object') {
      let at = L.indexOf(where), to = at;
      while (to + 1 < last && (L[to + 1].group && L[to + 1].was == null || !full(L[to + 1]))) to++; // what was added after it belongs to the place
      return at < 0 ? [1, last] : [at + 1, Math.max(at + 1, to + 1)];
    }
    if (where === 'end') { const t = L.map((l, k) => (full(l) ? k + 1 : 0)).filter(Boolean); return [t[Math.max(0, t.length - 1 - ENDING * 3)] || 1, last]; }
    return [Math.floor((i / n) * last) + 1, Math.max(Math.floor(((i + 1) / n) * last), Math.floor((i / n) * last) + 1)];
  }
  function prompt(doc, { where, i, n, words, note, brief }) {
    const [a, b] = zone(doc, where, i, n);
    const system = K.editorSystem(brief,
      'You make this script longer without rewriting it. Every line has a number. You never repeat or change existing lines, except where allowed below.\n' +
      'Answer only with blocks of these two kinds, then @@ END on its own line:\n' +
      '@@ AFTER 12\n(new script lines that go in after line 12, in the script’s own format, without numbers)\n' +
      '@@ REWRITE 13\n(line 13 again on one line, changed only as much as needed)\n' +
      'REWRITE is only for a line right before or after one of your additions, and for the last ' + ENDING + ' lines, so that everything joins and the ending still fits. Keep its speaker and its [cues]. Most additions need no REWRITE.\n' +
      'New lines continue the same voices, facts, running jokes and formatting. They add something new: never a summary, never a repeat of what another line already says.');
    const user = 'Add about ' + words + ' words' + (n > 1 ? ' now. This is part ' + (i + 1) + ' of ' + n + ': other parts add the rest, so do not try to finish it all' : '') + '.\n' +
      (where === 'end' ? 'Place: the script goes on longer before it ends. Add after lines ' + a + ' to ' + b + ', before the closing lines, and adjust the ending so it closes the longer script.'
        : where && typeof where === 'object' ? 'Place: only after lines ' + a + ' to ' + b + '.' : 'Place: where it helps most between lines ' + a + ' and ' + b + '. Two to four places are better than one.') +
      (note ? '\nWhat to add: ' + note : '') + '\n\n<script>\n' + doc.lines.map((l, k) => (full(l) ? '[' + (k + 1) + '] ' + l.text : '')).join('\n') + '\n</script>';
    return { system, user };
  }
  /** The answer as operations. whole: it was not cut off. The last block of an answer that was is left out: it may end in the middle of a sentence. */
  function parse(out) {
    const ops = []; let whole = false, op = null;
    for (const raw of String(out || '').split(/\r?\n/)) {
      const m = /^\s*(?:\*\*)?@@\s*(AFTER|REWRITE|END)\b\s*(?:line\s*)?\[?(\d+)?\]?\s*(?:\*\*)?\s*$/i.exec(raw);
      if (!m) { if (op && !/^\s*```/.test(raw)) op.text.push(raw.replace(/^\s*\[\d+\]\s(?=\S)/, '')); continue; }
      const kind = m[1].toUpperCase();
      if (kind === 'END') { whole = true; break; }
      op = m[2] == null ? null : { kind, line: Number(m[2]), text: [] };
      if (op) ops.push(op);
    }
    if (!whole) ops.pop();
    for (const o of ops) { while (o.text.length && !o.text[0].trim()) o.text.shift(); while (o.text.length && !o.text.at(-1).trim()) o.text.pop(); }
    return { ops: ops.filter(o => o.text.length), whole };
  }
  const labels = s => K.parseCues(s).map(c => c.kind + ':' + (c.label || c.seconds)).sort().join('|');
  /** One part into the document. Returns what was refused, and why, in `refused`; a document where nothing was added is returned as it was.
      `moved` leads from each adjusted line to the one now in its place, for whoever remembers a line. */
  function apply(doc, ops, range) {
    const L = doc.lines, part = doc.part + 1, refused = [], adds = new Map(), changes = new Map(), known = new Set(L.map(l => said(l.text)).filter(t => t.length > 20)), near = new Set(), moved = new Map();
    const next = k => { while (k < L.length && !full(L[k])) k++; return k; };
    for (const o of ops.filter(x => x.kind === 'AFTER')) {
      if (o.line < (range ? range[0] : 0) || o.line > (range ? range[1] : L.length)) { refused.push('an addition outside the place you chose'); continue; }
      const fresh = o.text.filter(t => { const s = said(t); if (s.length > 20 && known.has(s)) return false; if (s.length > 20) known.add(s); return true; });
      if (fresh.length < o.text.length) refused.push('lines that repeat the script');
      if (!fresh.some(t => t.trim())) continue;
      adds.set(o.line, [...(adds.get(o.line) || []), fresh]);
      near.add(o.line - 1).add(next(o.line));
    }
    const ending = L.map((l, k) => (full(l) ? k : -1)).filter(k => k >= 0).slice(-ENDING);
    if (adds.size) for (const k of ending) near.add(k);
    for (const o of ops.filter(x => x.kind === 'REWRITE')) {
      const l = L[o.line - 1], text = o.text.map(t => t.trim()).filter(Boolean).join(' '), who = s => (K.speakerOf(s) || {}).name || '';
      if (!l || !full(l) || !near.has(o.line - 1) || K.isHeading(l.text) || /^#/.test(l.text.trim())) { refused.push('a change to a line that has to stay'); continue; }
      if (labels(text) !== labels(l.text) || who(text) !== who(l.text)) { refused.push('a change that lost a cue or a speaker'); continue; }
      if (text !== l.text.trim()) changes.set(o.line - 1, text);
    }
    if (!adds.size) return { doc, added: 0, refused, moved };
    const lines = []; let g = 0;
    const put = n => { for (const b of adds.get(n) || []) {
      const group = 'p' + part + '-' + (++g);
      if (n && full(L[n - 1]) && n < L.length && !full(L[n])) lines.push({ text: '', group }); // a script with empty lines between its paragraphs keeps them
      for (const t of b) lines.push({ text: t, group });
      if (n && !full(L[n - 1]) && n < L.length && full(L[n])) lines.push({ text: '', group });
    } };
    put(0);
    L.forEach((l, k) => {
      if (changes.has(k)) { l = l.group && l.was == null ? { ...l, text: changes.get(k) } : { text: changes.get(k), was: l.was == null ? l.text : l.was, group: l.group || 'p' + part + '-r' + k }; moved.set(L[k], l); }
      lines.push(l); put(k + 1);
    });
    return { doc: { lines, part }, added: [...adds.values()].flat(2).reduce((s, t) => s + K.spokenWords(t).length, 0), refused, moved };
  }
  /** The script with every change whose group is not in `skip`. */
  const result = (doc, skip = new Set()) => doc.lines.filter(l => !(l.group && l.was == null && skip.has(l.group))).map(l => (l.was != null && skip.has(l.group) ? l.was : l.text)).join('\n');
  /** For the screen: each change with the line before it. */
  function changes(doc) {
    const out = []; let before = '';
    for (const l of doc.lines) {
      const last = out.at(-1);
      if (l.was != null) out.push({ group: l.group, kind: 'change', was: l.was, lines: [l.text], before });
      else if (l.group && last && last.group === l.group && last.kind === 'add') last.lines.push(l.text);
      else if (l.group) out.push({ group: l.group, kind: 'add', lines: [l.text], before });
      if (!l.group && full(l)) before = l.text;
    }
    return out;
  }
  const api = { open, plan, zone, prompt, parse, apply, result, changes, PART, MAX_PARTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Expand = api;
})(typeof window !== 'undefined' ? window : globalThis);
