/* Voice following: where in the script is the person speaking now? Speech recognition gives words, some of them wrong; people skip, repeat and
   add words. So this does not search for text: it keeps a score for every place in the script and moves all of them with each heard word
   (the Viterbi path of a small hidden Markov model). One wrong word costs little, and a far jump needs several words in a row as proof. */
(function (root) {
  'use strict';
  const SKIP = 12, JUMP = 7.5; // words that may be passed over in one step; what it costs to believe that the speaker went somewhere else
  const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
  const number = n => (n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10) - 2] + (n % 10 ? ONES[n % 10] : '') : n === 100 ? 'hundred' : String(n));
  const norm = w => { const s = String(w).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, ''); return /^\d{1,3}$/.test(s) ? number(Number(s)) : s; };
  /** What it costs when a heard word is not from the script: little for "the", much for "lighthouse". */
  const weight = w => (w.length < 4 ? 1.2 : w.length < 6 ? 2 : 2.6);
  function distance(a, b, max) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const was = row; row = [i]; let least = i;
      for (let j = 1; j <= b.length; j++) { row[j] = Math.min(was[j] + 1, row[j - 1] + 1, was[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); least = Math.min(least, row[j]); }
      if (least > max) return Infinity;
    }
    return row[b.length];
  }
  /** 0: the same word; more: nearly the same (an ending, a misheard letter); null: another word. */
  function alike(a, b) {
    if (a === b) return 0;
    const n = Math.min(a.length, b.length), m = Math.max(a.length, b.length);
    if (n < 3 || m - n > 3) return null;
    if (n >= 4 && (a.startsWith(b) || b.startsWith(a))) return 0.3;
    const max = m < 4 ? 0 : m < 7 ? 1 : 2;
    return distance(a, b, max) <= max ? 0.6 : null;
  }

  function createFollower(script) {
    const words = script.map(norm), n = words.length;
    const kinds = [...new Set(words)], nth = new Map(kinds.map((w, i) => [w, i])), kind = words.map(w => nth.get(w)); // each different word is compared once, however often it stands in the script
    let score, at = -1, seg = null, done = 0, tail = '', stray = 0; // at: the last word spoken (-1: none). score[j]: the last word spoken is words[j - 1]
    const seek = k => { at = Math.max(-1, Math.min(n - 1, k)); score = new Float64Array(n + 1).fill(-Infinity); score[at + 1] = 0; };
    /** All places after one more heard word. */
    function step(from, heard) {
      const out = new Float64Array(n + 1), hit = new Uint8Array(n + 1), lost = weight(heard), near = kinds.map(w => alike(heard, w));
      let best = -Infinity, top = 0;
      for (let j = 0; j <= n; j++) if (from[j] > best) best = from[j];
      for (let j = 0; j <= n; j++) {
        let v = from[j] - lost; // a word that is not in the script: stay
        if (j) {
          const same = near[kind[j - 1]];
          if (from[j - 1] - lost - 0.6 > v) v = from[j - 1] - lost - 0.6; // another word was heard than the one that stands here
          if (same != null) {
            let m = Math.max(from[j - 1], best - JUMP - (j <= at ? 1 : 0));
            for (let k = 2; k <= SKIP + 1 && k <= j; k++) m = Math.max(m, from[j - k] - 0.5 - 0.5 * k);
            if (m - same > v) { v = m - same; hit[j] = 1; }
          }
        }
        out[j] = v;
        if (v > out[top] + 1e-9) top = j; // equal: the earlier one, so a sound never comes too soon
      }
      const max = out[top];
      for (let j = 0; j <= n; j++) out[j] -= max;
      return { score: out, top, hit: !!hit[top] };
    }
    const move = r => {
      if (!r.hit || r.top - 1 === at) return null;
      const jump = r.top - 1 < at || r.top - 1 > at + SKIP + 1;
      at = r.top - 1;
      return { k: at, jump };
    };
    const commit = w => {
      const h = norm(w); if (!h) return null;
      // "goodnight" heard for the script's "good night": both words were said. ponytail: only the next word is checked, a split after a jump is not found
      if (at + 2 < n && words[at + 1] && words[at + 2] && h !== words[at + 1] && h === words[at + 1] + words[at + 2]) { const [a, b] = [words[at + 1], words[at + 2]]; return merge(commit(a), commit(b)); }
      const r = step(score, h); score = r.score; stray = r.hit ? 0 : stray + 1; return move(r); };
    const merge = (a, b) => (b ? { k: b.k, jump: b.jump || !!(a && a.jump) } : a);
    seek(-1);
    return {
      get k() { return at; },
      /** Words heard since then that fitted nowhere. */
      get stray() { return stray; },
      /** The next word to be spoken is words[k]. */
      seek(k) { tail = ''; stray = 0; seek(k - 1); },
      /** The speaker is quiet, so the last word will not grow any more. Returns what hear() returns. */
      settle() { const w = tail; tail = ''; if (w) done++; return w ? commit(w) : null; },
      /** text: all that was heard in this stretch of speech so far; segment: a new number when the recognizer began a new stretch. Returns { k, jump } when the place changed. */
      hear(segment, text) {
        let moved = null;
        const take = w => { moved = merge(moved, commit(w)); };
        if (segment !== seg) { if (tail) take(tail); seg = segment; done = 0; tail = ''; }
        const all = String(text).split(/\s+/).filter(Boolean);
        for (; done < all.length - 1; done++) {
          const two = norm(all[done]) + norm(all[done + 1]); // "good night" heard for the script's "goodnight": one word. ponytail: the second may still grow ("in to" -> "in today"); then it is one word early, and the next words put it right
          if (two && two === words[at + 1] && norm(all[done]) !== words[at + 1]) { take(two); done++; } else take(all[done]);
        }
        tail = all.length > done ? all[done] : '';
        // The last word may still grow ("light" -> "lighthouse"), so it is only looked at: when it is exactly the next word, nobody has to wait for the one after it.
        const h = tail && norm(tail);
        if (h && h === words[at + 1]) { const r = step(score, h); if (r.hit && r.top === at + 2) moved = merge(moved, { k: at + 1, jump: false }); }
        return moved;
      },
    };
  }
  /** Is the part that ends with word `end` over? Its last word or two may have been misheard or not heard at all; then the silence after them (ms) decides.
      Before a sound only when something was heard there: a pause for effect must not set the sound off. But when nothing is spoken after it (last),
      no later word can put that right, so there a long silence ends the wait. */
  const over = (k, end, stray, quiet, sound, last) => k >= end || (k >= end - 2 && quiet >= (stray ? 600 : !sound ? 2000 : last ? 7000 : Infinity));
  const api = { createFollower, over, alike, norm, SKIP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Follow = api;
})(typeof window !== 'undefined' ? window : globalThis);
