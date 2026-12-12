// Pure functions that pick one hio reply out of what Pickle's main chat shows, with no access to the app.
// pickle.js (JavaScript for Automation) evaluates this file and passes it one entry per row of the chat;
// tests/pickle-read.sh runs the same file under node with made-up rows.
//
// Pickle has no conversation of its own for hio, so the rows include the user's other messages (mail summaries and
// the like). The rules here keep them out of every result:
// - Only the user message that carries this attempt's request line ("[hio request <tag>]") and the rows after it are
//   looked at. Everything before it is skipped by position and never turned into output.
// - After it, only the one Pickle message whose lines include this attempt's start marker is returned. Other rows
//   are counted, never copied.
// - Every result other than "reply" is a code and counts. No text of any row is ever part of it.
//
// A row: {speaker: 'user' | 'pickle' | 'unknown' | 'other', text: string}. 'unknown' is a row Pickle shows off
// screen as one text, without telling who wrote it; 'other' is a row without a message (a date line).

var PickleReply = (function () {
  'use strict';

  function requestLine(tag) { return '[hio request ' + tag + ']'; }
  // Pickle shows an empty line as a zero-width space; such a line is an empty line
  function lines(text) { return String(text || '').split(/\r?\n/).map(function (l) { return /^[\u200B\uFEFF]+$/.test(l) ? '' : l; }); }
  function bare(s) { return s.replace(/^[ \t|]+|[ \t|]+$/g, ''); }
  function lineIndex(ls, marker) {
    for (var i = 0; i < ls.length; i++) if (bare(ls[i]) === marker) return i;
    return -1;
  }

  // findStart(rows, tag) -> {code: 'found', index} | {code: 'waiting'} | {code: 'duplicate-tag'}
  // The request is a row that is not Pickle's and has the request line as a line of its own.
  function findStart(rows, tag) {
    var line = requestLine(tag), found = -1, n = 0;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].speaker === 'pickle' || rows[i].speaker === 'other') continue;
      if (lineIndex(lines(rows[i].text), line) >= 0) { found = i; n++; }
    }
    if (n === 0) return { code: 'waiting' };
    if (n > 1) return { code: 'duplicate-tag' };
    return { code: 'found', index: found };
  }

  // selectReply(after, tag): the rows after the request, in order.
  // -> {code: 'reply', text, fields} | {code: 'waiting'} | {code: 'partial'} |
  //    {code: 'reply-split' | 'end-not-last' | 'duplicate-tag', fields}
  function selectReply(after, tag) {
    var ok = '[result:' + tag + ']', bad = '[failed:' + tag + ']', end = '[end:' + tag + ']';
    var skipped = 0, hit = -1, hitLines = null, seen = 0;
    for (var i = 0; i < after.length; i++) {
      var r = after[i];
      if (r.speaker === 'other') continue;   // a date line or anything without text
      if (r.speaker === 'user') { if (hit >= 0) break; continue; }
      seen++;
      var ls = lines(r.text);
      var s = lineIndex(ls, ok);
      if (s < 0) s = lineIndex(ls, bad);
      if (s < 0) {
        if (hit >= 0 && lineIndex(hitLines, end) < 0 && lineIndex(ls, end) >= 0) return { code: 'reply-split', fields: { messages: seen } };
        if (hit < 0) skipped++;
        continue;
      }
      if (hit >= 0) return { code: 'duplicate-tag', fields: { messages: seen } };
      hit = i;
      hitLines = ls.slice(s);
    }
    if (hit < 0) return { code: 'waiting' };
    var e = lineIndex(hitLines, end);
    if (e < 0) return { code: 'partial' };
    for (var j = e + 1; j < hitLines.length; j++) {
      if (hitLines[j].trim() !== '') return { code: 'end-not-last', fields: { skipped: skipped } };
    }
    return { code: 'reply', text: hitLines.slice(0, e + 1).join('\n'), fields: { skipped: skipped }, at: hit };
  }

  // ---- Markdown from what Pickle draws (for the one reply row) ----
  // A reply row holds one or more areas, in order:
  //   {kind: 'text', runs: [{t, font, size}], links: [{t, u}]}  text with its font runs (from the app's styled text)
  //   {kind: 'table', cells: [{t, y}]}                           a table: one cell per line, y its line's top
  function zw(t) { return t.replace(/^[​﻿]+$/gm, ''); }
  function isMono(r) { return /Mono|Menlo|Courier/i.test(r.font || ''); }
  function isStrong(r) { return /Demi|Bold|Semibold|Heavy|Black/i.test(r.font || ''); }
  // the body text size: the size that most characters of the row have, leaving out code and empty runs
  function baseSize(areas) {
    var n = {}, best = null;
    areas.forEach(function (a) {
      (a.runs || []).forEach(function (r) {
        if (isMono(r) || !r.size || zw(r.t).trim() === '') return;
        var k = String(r.size); n[k] = (n[k] || 0) + r.t.length; if (best === null || n[k] > n[best]) best = k;
      });
    });
    return best === null ? 0 : parseFloat(best);
  }
  function wrap(t, m) {   // put a mark around the text of a run, keeping its line breaks outside
    var lead = /^\s*/.exec(t)[0], tail = /\s*$/.exec(t.slice(lead.length))[0], core = t.slice(lead.length, t.length - tail.length);
    return core === '' ? t : lead + m + core + m + tail;
  }
  function renderText(area, base) {
    var runs = area.runs || [], links = area.links || [], out = '';
    runs.forEach(function (r) {
      var t = zw(r.t), font = r.font || '', atLineStart = out === '' || out.charAt(out.length - 1) === '\n';
      if (isMono(r)) {
        if (atLineStart && /\n$/.test(t)) { out += '```\n' + t.replace(/\n$/, '') + '\n```\n'; return; }
        if (atLineStart && t.indexOf('\n') < 0 && runs.indexOf(r) === runs.length - 1) { out += '```\n' + t + '\n```'; return; }
        out += wrap(t, '`'); return;
      }
      // a heading: a strong run, larger than the body text, that is a whole line
      if (base && r.size > base * 1.05 && isStrong(r) && atLineStart && t.trim() !== '') { out += '## ' + t; return; }
      var link = null;
      links.forEach(function (l) { if (!link && l.t === t.trim() && l.u && l.u !== l.t && l.u !== l.t + '/') link = l; });
      if (link) t = t.replace(link.t, link.t + ' (' + link.u + ')');
      if (/Italic|Oblique/i.test(font)) t = wrap(t, '*');
      if (isStrong(r)) t = wrap(t, '**');
      out += t;
    });
    return out.replace(/\n$/, '');
  }
  function renderTable(area) {
    var rows = [], ys = [];
    (area.cells || []).forEach(function (c) {
      var i = ys.indexOf(c.y);
      if (i < 0) { ys.push(c.y); rows.push([]); i = ys.length - 1; }
      rows[i].push(String(c.t).replace(/\|/g, '\\|'));
    });
    if (!rows.length) return '';
    var w = 0;
    rows.forEach(function (r) { if (r.length > w) w = r.length; });
    var line = function (r) { var a = r.slice(); while (a.length < w) a.push(''); return '| ' + a.join(' | ') + ' |'; };
    var sep = [];
    for (var i = 0; i < w; i++) sep.push('---');
    return [line(rows[0]), '| ' + sep.join(' | ') + ' |'].concat(rows.slice(1).map(line)).join('\n');
  }
  // renderRow(areas) -> the row's Markdown; the reply is then cut out of it with selectReply as for plain rows
  function renderRow(areas) {
    var base = baseSize(areas);
    return areas.map(function (a) { return a.kind === 'table' ? '\n' + renderTable(a) + '\n' : renderText(a, base); }).join('\n');
  }

  return { requestLine: requestLine, findStart: findStart, selectReply: selectReply, renderRow: renderRow };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PickleReply;
