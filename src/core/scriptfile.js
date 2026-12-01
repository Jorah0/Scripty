/* Script files in and out: text encodings, RTF, subtitles, web pages and Fountain. Pure functions, shared by the window
   (window.ScriptFile), main and tests. Files can hold anything and be 10 MB: no pattern here may look ahead without a limit. */
(function (root) {
  'use strict';
  const K = typeof module !== 'undefined' && module.exports ? require('./scriptkit.js') : root.ScriptKit;
  const lines = s => s.split(/\r\n|\r|\n/);
  const tidy = s => lines(s).map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

  /** The bytes of a text file: UTF-8 or UTF-16 with its mark, else UTF-8 when it is valid, else the Windows code page. */
  function decode(bytes) {
    const b = new Uint8Array(bytes), as = (enc, o) => new TextDecoder(enc, o).decode(b);
    if (b[0] === 0xff && b[1] === 0xfe) return as('utf-16le');
    if (b[0] === 0xfe && b[1] === 0xff) return as('utf-16be');
    try { return as('utf-8', { fatal: true }); } catch { return as('windows-1252'); }
  }

  /** Subtitles: only what is said. Numbers, names and times of a cue, notes, styles and tags are not. */
  function fromSubtitles(t) {
    if (!t.includes('-->')) return tidy(t);
    const all = lines(t), vtt = /^\s*WEBVTT/.test(t), out = [];
    let first = true, skip = vtt; // first line of its block; a block that is not a cue
    all.forEach((raw, i) => {
      const l = raw.trim();
      if (!l) { first = true; skip = false; out.push(''); return; }
      if (l.includes('-->')) {
        const prev = out.length && out[out.length - 1];
        if (!skip && prev && (/^\d+$/.test(prev) || i < 2 || !all[i - 2].trim())) out.pop(); // the number or name of this cue
        skip = false; first = false; out.push(''); return;
      }
      if (first && vtt && /^(NOTE|STYLE|REGION)\b/.test(l)) skip = true;
      first = false;
      if (!skip) out.push(l.replace(/<v(?:\.[^<>\s]*)? ([^<>]+)>/gi, '$1: ').replace(/<\/?(?:[cvibu]|ruby|rt|lang|font)\b[^<>]*>|<[\d:.]+>|\{\\[^{}]*\}/gi, '')
        .replace(/&(amp|lt|gt|nbsp);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', nbsp: ' ' }[e])));
    });
    return tidy(out.join('\n'));
  }

  const BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|TR|TABLE|SECTION|ARTICLE|ASIDE|NAV|HEADER|FOOTER|MAIN|ADDRESS|CENTER|FORM|FIELDSET|FIGURE|FIGCAPTION|DETAILS|SUMMARY|BLOCKQUOTE|PRE|DL|DD|DT|HR|BODY)$/;
  /** The text of a parsed web page, one line per paragraph. The page is only read: it is never shown and nothing in it runs. */
  function fromPage(doc) {
    for (const x of doc.querySelectorAll('script, style, template, noscript, head')) x.remove();
    const out = []; let end = '\n'; // the last character so far
    const add = s => { if (s) { out.push(s); end = s[s.length - 1]; } };
    const walk = (node, pre) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) { const s = pre ? c.data : c.data.replace(/[ \t\r\n\f]+/g, ' '); add(!pre && /\s/.test(end) ? s.replace(/^ /, '') : s); continue; }
        if (c.nodeType !== 1) continue;
        const block = BLOCK.test(c.tagName);
        if (c.tagName === 'BR') { add('\n'); continue; }
        if (/^T[DH]$/.test(c.tagName) && end !== '\n') add('\t');
        if (block) add('\n');
        walk(c, pre || c.tagName === 'PRE' || c.tagName === 'TEXTAREA');
        if (block) add('\n');
      }
    };
    walk(doc.body, false);
    return tidy(out.join('').replace(/ /g, ' '));
  }

  const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'listtable', 'listoverridetable', 'themedata', 'fldinst']);
  const RTF_CHAR = { par: '\n', line: '\n', sect: '\n', page: '\n', row: '\n', cell: '\t', tab: '\t', emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•', '~': ' ', _: '-' };
  const PAGES = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 65001: 'utf-8' };
  const CHARSETS = { 0: 'windows-1252', 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' };
  function fromRtf(t) {
    if (!/^\s*\{\\rtf/.test(t)) return tidy(t);
    let out = '', bytes = [], base = 'windows-1252', usual = '0', font = '', s = { skip: false, uc: 1, fonts: false, f: '' }, drop = 0;
    const stack = [], charset = {}, flush = () => { if (bytes.length) out += new TextDecoder(charset[s.f || usual] || base).decode(new Uint8Array(bytes)); bytes = []; };
    const put = c => { flush(); if (drop) drop--; else if (!s.skip) out += c; };
    const re = /\\'([0-9a-f]{2})|\\([a-z]+)(-?\d+)? ?|\\([\s\S])|([{}])|[\r\n]+|([^\\{}\r\n])/gi;
    for (let m; (m = re.exec(t));) {
      const [, hex, word, num, sym, brace, ch] = m;
      if (hex) { if (drop) drop--; else if (!s.skip) bytes.push(parseInt(hex, 16)); continue; }
      if (brace === '{') { flush(); stack.push({ ...s }); drop = 0; } else if (brace === '}') { flush(); s = stack.pop() || s; drop = 0; }
      else if (sym) { if (sym === '*') s.skip = true; else if (sym === '\r' || sym === '\n') put('\n'); else if (sym !== '-') put(Object.hasOwn(RTF_CHAR, sym) ? RTF_CHAR[sym] : sym); }
      else if (ch) put(ch);
      else if (word === 'u' && num) { flush(); if (!s.skip) out += String.fromCharCode(Number(num) & 0xffff); drop = s.uc; }
      else if (word === 'uc') s.uc = Math.max(0, Number(num) || 0);
      else if (word === 'f' && num) { flush(); if (s.fonts) font = num; else s.f = num; } // a font brings its own letters
      else if (word === 'deff' && num) usual = num; else if (word === 'plain') { flush(); s.f = ''; }
      else if (word === 'footnote') put(' ');
      else if (word === 'fcharset' && s.fonts) charset[font] = CHARSETS[num] || '';
      else if (word === 'ansicpg') { flush(); try { const e = PAGES[num] || 'windows-' + num; new TextDecoder(e); base = e; } catch { /* unknown: keep the usual one */ } }
      else if (RTF_SKIP.has(word)) { s.skip = true; if (word === 'fonttbl') s.fonts = true; }
      else if (word && Object.hasOwn(RTF_CHAR, word)) { drop = 0; put(RTF_CHAR[word]); }
    }
    flush();
    return tidy(out);
  }

  const TITLE_KEY = /^(title|credit|authors?|source|notes|draft date|date|contact|copyright|revision|episode|series)\s*:/i;
  const uncomment = t => { const out = []; let i = 0; for (;;) { const a = t.indexOf('/*', i), b = a < 0 ? -1 : t.indexOf('*/', a + 2); if (b < 0) return out.join('') + t.slice(i); out.push(t.slice(i, a)); i = b + 2; } };
  /** A Fountain screenplay as a Scripty script. The title page is about the script and is not part of it. */
  function fromFountain(t) {
    const blocks = []; let b = null; // a blank line ends a block, and only its first line can be marked
    for (const raw of lines(uncomment(t))) { const l = raw.trim().replaceAll('/\\*', '/*'); if (!l) b = null; else if (b) b.push(l); else blocks.push(b = [l]); }
    if (blocks.length && TITLE_KEY.test(blocks[0][0])) blocks.shift();
    return tidy(blocks.map(([l, ...said]) => {
      const dual = l.endsWith('^') ? l.slice(0, -1).trimEnd() : l, marked = l[0] === '@';
      if (said.length && (marked || K.isName(dual))) return dialogue(marked ? dual.slice(1).trim() : dual, said);
      if (l[0] === '!') l = l.slice(1);
      else if (l[0] === '>') l = (l.endsWith('<') ? l.slice(1, -1) : l.slice(1)).trim();
      else if (/^\.[\p{L}\p{N}]/u.test(l)) l = l.slice(1);
      return [l, ...said].join('\n');
    }).join('\n\n'));
  }
  /** A name above what it says, as long as Scripty reads both as that. Otherwise "NAME: text" on one line, where neither can be mistaken. */
  function dialogue(who, said) {
    const first = said.find(l => !/^\([^()]*\)$/.test(l)) || '', one = who + ': ' + said.join(' ');
    const name = K.isName(who) ? who : !K.speakerOf(who + ': x') && K.isName(who.toUpperCase()) ? who.toUpperCase() : '';
    const mistaken = K.isName(first) || K.isHeading(first) || K.isLabel(first) || K.speakerOf(first);
    return name && !(mistaken && K.speakerOf(who + ': x')) ? [name, ...said].join('\n') : one;
  }
  /** Scripty text as Fountain: "NAME: line" becomes a name with its dialogue below it, and nothing else is taken for a name. */
  function toFountain(title, text, date) {
    const out = [], oneLine = s => String(s).replace(/\s+/g, ' ').trim(), gap = () => { if (out.length && out[out.length - 1] !== '') out.push(''); };
    let talking = false; // below a name that stands on its own line
    for (const raw of lines(String(text))) {
      const line = raw.trim().replaceAll('/*', '/\\*'); // would start a comment
      if (!line) { talking = false; gap(); continue; }
      if (K.isHeading(line)) { talking = false; gap(); out.push(line, ''); continue; }
      if (K.isName(line)) { gap(); out.push(line); talking = true; continue; }
      const who = K.speakerOf(line);
      if (who && who.text && !K.isNote(who.name)) {
        talking = false; gap();
        out.push((/^[A-Z][^a-z]*$/.test(who.name) ? '' : '@') + who.name); // a name Fountain would not see as one is marked
        if (who.par) out.push('(' + who.par + ')');
        out.push(who.text, ''); continue;
      }
      if (talking) { out.push(line); continue; }
      gap(); out.push((/^[@!>~=]|^\.(?!\.)/.test(line) ? '!' : '') + line, '');
    }
    return 'Title: ' + oneLine(title) + '\nCredit: Written with Scripty\nDraft date: ' + oneLine(date) + '\n\n' + tidy(out.join('\n')) + '\n';
  }

  const ScriptFile = { decode, fromSubtitles, fromPage, fromRtf, fromFountain, toFountain };
  if (typeof module !== 'undefined' && module.exports) module.exports = ScriptFile;
  else root.ScriptFile = ScriptFile;
})(typeof window !== 'undefined' ? window : globalThis);
