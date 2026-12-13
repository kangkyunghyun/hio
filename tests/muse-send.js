// Tests for adapters/muse/send-rules.js: the last check before Return, whether the clipboard can be used, and how
// send answers once it put things back. Pure functions under node; never touches Muse.
'use strict';
const S = require('../adapters/muse/send-rules.js');
let pass = 0;
function fail(m) { console.error('FAIL: ' + m); process.exit(1); }
function eq(got, want, what) { if (got !== want) fail(what + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want)); pass++; }

const good = { frontmost: true, focusInBox: true, box: 'text', content: true, idle: 0.8, sincePaste: 0.75, elapsed: 3, limit: 30, spare: 10 };
const g = (over) => S.gate(Object.assign({}, good, over));
eq(g({}), 'press', 'all fine');
// any key or mouse event after the paste: idle shorter than the time since the paste
eq(g({ idle: 0.2, sincePaste: 0.75 }), 'user-active', 'input after paste');
eq(g({ idle: 0.0, sincePaste: 0.3 }), 'user-active', 'input right now');
eq(g({ idle: 0.72, sincePaste: 0.75 }), 'press', 'within 50 ms of the paste counts as the paste itself');
eq(g({ idle: undefined }), 'user-active', 'unknown idle time');
eq(g({ sincePaste: NaN }), 'user-active', 'unknown time since paste');
// user input wins over everything else: the box may hold the user's keys, so it is cleared, not sent
eq(g({ idle: 0.1, frontmost: false }), 'user-active', 'input and another app in front');
eq(g({ frontmost: false }), 'input-changed', 'another app in front');
eq(g({ focusInBox: false }), 'input-changed', 'focus left the box');
eq(g({ box: 'empty' }), 'input-changed', 'box emptied');
eq(g({ box: 'working' }), 'input-changed', 'Muse started answering');
eq(g({ box: 'unknown' }), 'input-changed', 'box unreadable');
eq(g({ frontmost: 'yes' }), 'input-changed', 'only true counts');
eq(g({ elapsed: 21 }), 'slow', 'not enough time left');
eq(g({ elapsed: 20 }), 'press', 'exactly enough time left');
eq(g({ elapsed: NaN }), 'slow', 'unknown elapsed time');
// the box read back must hold exactly this request
eq(g({ content: false }), 'input-not-exact', 'box not exactly the request');
eq(g({ content: undefined }), 'input-not-exact', 'box not read back');
eq(g({ content: 'yes' }), 'input-not-exact', 'only true counts as read back');
eq(g({ content: false, idle: 0.1 }), 'user-active', 'user input wins over a mismatch');
eq(g({ content: false, frontmost: false }), 'input-changed', 'another app in front wins over a mismatch');
eq(g({ content: false, elapsed: 25 }), 'input-not-exact', 'a mismatch is never sent, even when slow');

// ---- the key path ----
eq(S.startsWithControl('[hio request a-1]\nx'), false, 'a request starts with [');
eq(S.startsWithControl('\nx'), true, 'leading line break');
eq(S.startsWithControl('\tx'), true, 'leading tab');
eq(S.startsWithControl('\rx'), true, 'leading return');
eq(S.startsWithControl('\u007fx'), true, 'leading delete');
eq(S.startsWithControl(''), true, 'empty message');
eq(S.startsWithControl(undefined), true, 'no message');
eq(S.startsWithControl('한국어'), false, 'Korean first');
eq(S.startsWithControl(' x'), false, 'a space is fine');
eq(S.startsWithControl('\ud83d\ude42 x'), false, 'an emoji first');
const kb = (o) => S.keysBlocked(Object.assign({ box: 'empty', message: '[hio request a-1]\nbody', windowId: 227370, otherInputs: 0 }, o));
eq(kb({}), '', 'key path usable');
eq(kb({ box: 'text' }), 'box-not-empty', 'a draft goes to the paste checks (which stop without touching it)');
eq(kb({ box: 'unknown' }), 'box-not-empty', 'unknown box state');
eq(kb({ box: 'working' }), 'box-not-empty', 'Muse answering');
eq(kb({ message: '\n[hio request a-1]' }), 'control-start', 'message starting with a line break');
eq(kb({ message: 'x'.repeat(S.KEYS_MAX) }), '', 'longest message for keys');
eq(kb({ message: 'x'.repeat(S.KEYS_MAX + 1) }), 'too-long', 'longer is pasted');
eq(kb({ windowId: 0 }), 'no-window-id', 'window number not found');
eq(kb({ windowId: undefined }), 'no-window-id', 'window number unknown');
eq(kb({ otherInputs: 1 }), 'other-input', 'another text field or a sheet');
eq(kb({ otherInputs: undefined }), 'other-input', 'other inputs not counted');
eq(kb({ box: 'text', otherInputs: 2 }), 'box-not-empty', 'the box is checked first');
eq(S.typedStep('text'), 'verify', 'typed text landed');
eq(S.typedStep('empty'), 'no-text', 'nothing landed: switch to paste');
eq(S.typedStep('working'), 'unclear', 'box answering after typing');
eq(S.typedStep('unknown'), 'unclear', 'box unknown after typing');
eq(S.requestLines('[hio request q1-1]\nbody'), 1, 'one request line');
eq(S.requestLines('[hio request q1-1]\nbody\n[hio request q1-1]\nbody'), 2, 'typed twice');
eq(S.requestLines('  [hio request q1-1]  \r\nbody'), 1, 'spaces and CRLF around');
eq(S.requestLines('see [hio request q1-1] here'), 0, 'not a line of its own');
eq(S.requestLines('[hio request q 1]'), 0, 'not a tag');
eq(S.requestLines(null), 0, 'nothing read');
const m = '[hio request q1-1]\nCompare two public APIs.\n한국어 줄\n';
eq(S.contentMatches(m, m), true, 'exactly the request');
eq(S.contentMatches(m.replace(/\n$/, ''), m), true, 'the box drops the final line break');
eq(S.contentMatches(m + '\n', m), true, 'an extra final line break');
eq(S.contentMatches(m.slice(0, -3), m), false, 'characters missing');
eq(S.contentMatches(m.replace('public', 'publ'), m), false, 'characters missing inside');
eq(S.contentMatches(m + m, m), false, 'the request twice (a late copy)');
eq(S.contentMatches('x' + m, m), false, 'something before it');
eq(S.contentMatches(m.replace('Compare', 'compare'), m), false, 'a changed character');
eq(S.contentMatches(' ' + m, m), false, 'a leading space counts');
eq(S.contentMatches(null, m), false, 'box not read');
eq(S.contentMatches('', m), false, 'box read empty');
eq(S.contentMatches('body', 'body'), false, 'no request line: never sent this way');
eq(S.contentMatches(m, ''), false, 'no message');
const twice = '[hio request q1-1]\n[hio request q1-1]\n';
eq(S.contentMatches(twice, twice), false, 'a message carrying the request line twice');
// the paste path: Muse's page may change characters of a paste (" --- " to a dash), so only the request line counts
const pm = '[hio request q1-1]\nPlease handle it.\n\n--- request ---\nbody\n--- end of request ---\n';
eq(S.pasteMatches(pm, pm), true, 'paste: exactly the request');
eq(S.pasteMatches(pm.replace(/---/g, '\u2014'), pm), true, 'paste: dashes changed by the page');
eq(S.pasteMatches(pm + pm, pm), false, 'paste: the request twice (a late copy)');
eq(S.pasteMatches(pm.replace('q1-1', 'q1-2'), pm), false, 'paste: another attempt\'s request line');
eq(S.pasteMatches(pm.replace('[hio request q1-1]\n', ''), pm), false, 'paste: request line missing');
eq(S.pasteMatches('[hio request q1-1]\n[hio request q9-9]\n', pm), false, 'paste: another request line next to it');
eq(S.pasteMatches('', pm), false, 'paste: box read empty');
eq(S.pasteMatches('   \n', pm), false, 'paste: only white space');
eq(S.pasteMatches(null, pm), false, 'paste: box not read');
eq(S.pasteMatches('plain text', 'plain text'), true, 'paste: a message without request line, none in the box');
eq(S.pasteMatches('[hio request q1-1]\nx', 'plain text'), false, 'paste: a request line that is not in the message');
eq(S.requestLineOf('x\n  [hio request a-1] \n'), '[hio request a-1]', 'request line found and trimmed');
eq(S.requestLineOf('none'), '', 'no request line');
eq(S.clearedStep('empty'), 'switch', 'cleared: paste');
eq(S.clearedStep('text'), 'fail', 'not cleared: stop');
eq(S.clearedStep('unknown'), 'fail', 'unknown after clearing: stop');
const gk = (o) => S.gateKeys(Object.assign({ content: true, caret: true, frontmost: false, box: 'text', elapsed: 2, limit: 30, spare: 10 }, o));
eq(gk({}), 'press', 'key path: all fine');
eq(gk({ content: false }), 'input-not-exact', 'key path: not exact');
eq(gk({ frontmost: true }), 'frontmost', 'Muse came to the front');
eq(gk({ frontmost: undefined }), 'frontmost', 'front app unknown');
eq(gk({ box: 'empty' }), 'input-changed', 'box emptied');
eq(gk({ box: 'working' }), 'input-changed', 'Muse started answering');
eq(gk({ elapsed: 21 }), 'slow', 'key path: not enough time left');
eq(gk({ elapsed: NaN }), 'slow', 'key path: unknown elapsed time');
eq(gk({ content: false, frontmost: true }), 'input-not-exact', 'a mismatch is reported first');
eq(gk({ caret: false }), 'focus-lost', 'caret not proven in the box right before Return');
eq(gk({ caret: undefined }), 'focus-lost', 'caret unknown');
eq(gk({ caret: false, frontmost: true }), 'focus-lost', 'no proof wins over front');
eq(S.messagesField(1), 'messages=1', 'one message');
eq(S.messagesField(2), 'messages=2', 'went out twice');
eq(S.messagesField(0), 'messages=0', 'not shown yet');
eq(S.messagesField(-1), 'messages=unknown', 'not counted');
eq(S.messagesField(undefined), 'messages=unknown', 'no count');
eq(/^messages=[a-z0-9-]+$/.test(S.messagesField(3)), true, 'a record field the adapter passes on');
// the key path's answer: no clipboard and no front-app fields
eq(S.finish({ result: 'sent', pressed: true, clipboard: 'not-used', front: 'not-needed', focusMs: null, extra: ['way=keys', 'type-ms=212', 'by=input-cleared', 'messages=1'] }),
  'sent\nway=keys\ntype-ms=212\nby=input-cleared\nmessages=1', 'key path answer');

const snap = (o) => Object.assign({ items: [['public.utf8-plain-text']], missing: 0, readable: true, before: 7, after: 7 }, o);
eq(S.usableBoard(snap({ items: [] })), true, 'empty clipboard (0 items read)');
eq(S.usableBoard(snap({ items: [], readable: false })), false, 'item list could not be read (nil), 0 items');
eq(S.usableBoard(snap({ items: [], readable: undefined })), false, 'readability unknown');
eq(S.usableBoard(snap({ readable: false })), false, 'unreadable list even with items');
eq(S.usableBoard(snap({})), true, 'every type saved');
eq(S.usableBoard(snap({ items: [['a', 'b'], ['c']] })), true, 'several items');
eq(S.usableBoard(snap({ missing: 1 })), false, 'a type could not be read');
eq(S.usableBoard(snap({ items: [[]] })), false, 'an item without types (its owner changed)');
eq(S.usableBoard(snap({ items: [['a'], []] })), false, 'one of several items without types');
eq(S.usableBoard(snap({ items: [null] })), false, 'an item that is nothing');
eq(S.usableBoard(snap({ after: 8 })), false, 'copied to while being saved');
eq(S.usableBoard(snap({ before: undefined, after: undefined })), false, 'unknown change count');
eq(S.usableBoard(null), false, 'no snapshot');
eq(S.pasteAllowed(12, 12), true, 'clipboard still holds what hio wrote');
eq(S.pasteAllowed(12, 13), false, 'someone copied in between');
eq(S.pasteAllowed(null, 12), false, 'hio write not known');
eq(S.restoreAction(false, null, 5), 'none', 'never touched');
eq(S.restoreAction(true, null, 5), 'restore', 'cleared, own write did not finish: restore');
eq(S.restoreAction(true, 12, 12), 'restore', 'still hio content: restore');
eq(S.restoreAction(true, 12, 14), 'keep-newer', 'someone copied after hio: keep theirs');
const f = (o) => S.finish(Object.assign({ result: 'sent', pressed: true, clipboard: 'restored', front: 'restored', focusMs: 1606.4, extra: ['by=input-cleared'] }, o));
eq(f({}), 'sent\nby=input-cleared\nclipboard=restored\nfront=restored\nfocus-ms=1606', 'sent, all put back');
eq(f({ clipboard: 'not-restored' }).split('\n')[0], 'sent', 'after Return the result stays');
eq(f({ clipboard: 'not-restored' }).indexOf('clipboard=not-restored') > 0, true, 'and the field records it');
eq(f({ result: 'error:paste-failed', pressed: false, clipboard: 'not-restored' }).split('\n')[0], 'error:clipboard-not-restored', 'nothing sent: the clipboard is the answer');
eq(f({ result: 'busy:user-active', pressed: false, clipboard: 'not-restored' }).split('\n')[0], 'error:clipboard-not-restored', 'busy with a lost clipboard is not retried');
eq(f({ result: 'error:paste-failed', pressed: false, front: 'not-restored' }), 'error:paste-failed\nby=input-cleared\nclipboard=restored\nfront=not-restored\nfocus-ms=1606', 'front app not back: recorded');
eq(f({ result: 'busy:user-active', pressed: false, clipboard: 'not-used', front: 'not-needed', focusMs: null, extra: [] }), 'busy:user-active', 'nothing touched');
eq(f({ result: 'error:clipboard-changed', pressed: false, clipboard: 'newer-kept', extra: [] }).split('\n')[0], 'error:clipboard-changed', 'newer clipboard kept is not a restore failure');

// ---- proof that keys land in the box, and what may be deleted ----
const BOX = [100, 100, 600, 50];
eq(S.caretInBox({ text: '', bounds: [105, 115, 2, 18] }, BOX), true, 'caret inside the box');
eq(S.caretInBox({ text: '', bounds: [105, 20, 2, 18] }, BOX), false, 'caret above the box (in a message)');
eq(S.caretInBox({ text: '', bounds: [699, 115, 2, 18] }, BOX), true, 'caret at the right edge');
eq(S.caretInBox({ text: '', bounds: [705, 115, 2, 18] }, BOX), false, 'caret right of the box');
eq(S.caretInBox({ text: 'x', bounds: [105, 115, 30, 18] }, BOX), false, 'text selected: not a caret');
eq(S.caretInBox({ text: null, bounds: [105, 115, 2, 18] }, BOX), false, 'selection text unknown');
eq(S.caretInBox({ text: '', bounds: null }, BOX), false, 'no bounds');
eq(S.caretInBox({ text: '', bounds: [105, 115, 2, 0] }, BOX), false, 'empty bounds');
eq(S.caretInBox({ text: '', bounds: [NaN, 115, 2, 18] }, BOX), false, 'bad bounds');
eq(S.caretInBox(null, BOX), false, 'no selection: the page has no focus');
eq(S.caretInBox({ text: '', bounds: [105, 115, 2, 18] }, null), false, 'box frame unknown');
eq(S.caretInText({ text: '', bounds: [105, 115, 2, 18] }, BOX), true, 'caret in a short text');
eq(S.caretInText({ text: '', bounds: [105, 600, 2, 24] }, BOX), true, 'caret of a scrolled long text, reported below the box');
eq(S.caretInText({ text: '', bounds: [105, 20, 2, 18] }, BOX), false, 'caret above the box (in a message)');
eq(S.caretInText({ text: '', bounds: [50, 600, 2, 18] }, BOX), false, 'caret left of the box');
eq(S.caretInText({ text: 'x', bounds: [105, 115, 2, 18] }, BOX), false, 'text selected: not a caret');
eq(S.caretInText(null, BOX), false, 'no selection');
eq(S.caretInBox({ text: '', bounds: [105, 600, 2, 24] }, BOX), false, 'below the box is no proof while the box is empty');
eq(S.selectionInBox({ text: 'abc', bounds: [105, 60, 500, 80] }, BOX), true, 'selection reaching into the box');
eq(S.selectionInBox({ text: 'abc', bounds: [105, 10, 300, 18] }, BOX), false, 'selection in a message');
eq(S.selectionInBox({ text: null, bounds: [105, 105, 300, 18] }, BOX), false, 'selection text unknown');
eq(S.selectionInBox({ text: 'abc', bounds: null }, BOX), false, 'selection without bounds');
eq(S.deleteDecision('[hio request a-1]\nbody', '[hio request a-1]\nbody'), 'delete', 'exactly hio text');
eq(S.deleteDecision('[hio request a-1]\nbo', '[hio request a-1]\nbody'), 'delete', 'the start of hio text');
eq(S.deleteDecision('[hio request a-1]\nbody!', '[hio request a-1]\nbody'), 'keep', 'more than hio typed');
eq(S.deleteDecision('x[hio request a-1]', '[hio request a-1]'), 'keep', 'something before it');
eq(S.deleteDecision('a — b', 'a --- b'), 'keep', 'text changed by the page: not hio text');
eq(S.deleteDecision('', 'x'), 'empty', 'nothing to delete');
eq(S.deleteDecision(null, 'x'), 'keep', 'unknown text is kept');
eq(S.deleteDecision('x', ''), 'keep', 'no typed text');
eq(S.mayChange("it's"), true, 'apostrophe may become curly');
eq(S.mayChange('say "hi"'), true, 'quotes');
eq(S.mayChange('a -- b'), true, 'double hyphen');
eq(S.mayChange('a  b'), true, 'two spaces');
eq(S.mayChange('a - b, x-y, 1.5 – 2'), false, 'single hyphens are fine');
eq(S.mayChange(require('fs').readFileSync(__dirname + '/../adapters/muse/reply.md', 'utf8').replace('{{BODY}}', 'body')), false, "hio's own request text has none");
eq(S.keysBlocked({ box: 'empty', message: "[hio request a-1]\nwhat's this", windowId: 1, otherInputs: 0 }), 'may-change', 'such a message is pasted');

// ---- the key path against a fake Muse ----
// focus: 'box' (the caret is in the input box), 'none' (the page has no focus), 'log' (text selected in a message,
// which carries SECRET and must never be deleted, typed into, or show up in a result)
const fm0 = (f) => f.text !== '';   // the fake box scrolls once it holds text (option scrolled)
function fakeMuse(o) {
  o = o || {};
  const f = { t: 0, text: o.text || '', a: 0, b: 0, focus: o.focus || 'box', keys: [], sent: [], marks: [], pending: [],
    front: false, frontAt: o.frontAt, focusAt: o.focusAt, change: o.change || ((x) => x) };
  f.a = f.b = f.text.length;
  const insert = (x) => { f.text = f.text.slice(0, f.a) + x + f.text.slice(f.b); f.a = f.b = f.a + x.length; };
  const tick = () => {
    f.pending = f.pending.filter((p) => { if (p.at <= f.t) { if (f.focus === 'box') insert(p.text); return false; } return true; });
    if (f.frontAt !== undefined && f.t >= f.frontAt) f.front = true;
    if (f.focusAt !== undefined && f.t >= f.focusAt) f.focus = 'none';
  };
  f.io = {
    box: () => (f.text === '' ? 'empty' : 'text'),
    boxFrame: () => BOX.slice(),
    selection: () => {
      if (f.focus === 'none') return null;
      if (f.focus === 'log') return { text: 'SECRET message text', bounds: [105, 10, 300, 18] };
      if (o.caretOutside) return { text: '', bounds: [105, 10, 2, 18] };
      if (o.scrolled && fm0(f)) return f.a === f.b ? { text: '', bounds: [105, 600, 2, 24] } : { text: f.text.slice(f.a, f.b), bounds: [105, 115, 500, 510] };
      return f.a === f.b ? { text: '', bounds: [105, 115, 2, 18] } : { text: f.text.slice(f.a, f.b), bounds: [105, 60, 500, 80] };
    },
    frontmost: () => f.front,
    type: (x) => { f.keys.push('type'); if (o.lost) return; const arrived = o.partial ? f.change(x).slice(0, o.partial) : f.change(x); f.pending.push({ at: f.t + (o.late || 0), text: arrived }); tick(); },
    selectToStart: () => { f.keys.push('select'); if (f.focus === 'box') f.a = 0; },
    toEnd: () => { f.keys.push('end'); if (f.focus === 'box') f.a = f.b = f.text.length; },
    backspace: () => { f.keys.push('backspace'); if (f.focus !== 'box') return; if (f.a !== f.b) { f.text = f.text.slice(0, f.a) + f.text.slice(f.b); f.b = f.a; } else if (f.a > 0) { f.text = f.text.slice(0, f.a - 1) + f.text.slice(f.a); f.a = f.b = f.a - 1; } },
    pressReturn: () => { f.keys.push('return'); if (f.focus === 'box' && f.text) { f.sent.push(f.text); f.text = ''; f.a = f.b = 0; } },
    sleep: (sec) => { f.t += sec; tick(); },
    now: () => f.t,
    mark: (x) => f.marks.push(x)
  };
  return f;
}
const MSG = '[hio request k-1]\nPlease handle the one request below.\n\n=== request ===\n서울과 부산 사이 거리\n=== end of request ===\n';
const run = (f, k) => S.keysSend(f.io, Object.assign({ msg: MSG, dry: false, limit: 30, spare: 10, started: 0 }, k || {}));
const noSecret = (r, what) => eq(/SECRET/.test(JSON.stringify(r)), false, what + ': no message text in the result');
let fm, r;
fm = fakeMuse(); r = run(fm);
eq(r.result, 'sent', 'focus in the box: sent'); eq(r.pressed, true, 'pressed');
eq(fm.sent.length, 1, 'sent once'); eq(fm.sent[0], MSG, 'sent exactly the request');
eq(fm.keys.join(','), 'type,select,end,return', 'keys: type, read back (select, end), Return');
eq(fm.marks.join(','), 'pressing', 'press marker before Return');
eq(r.fields.indexOf('by=input-cleared') >= 0, true, 'box emptied by the send');
fm = fakeMuse({ scrolled: true }); r = run(fm);
eq(r.result, 'sent', 'long text scrolled in the box: sent'); eq(fm.sent[0], MSG, 'scrolled: exactly the request');
fm = fakeMuse({ scrolled: true, change: (x) => x.slice(0, 30) }); r = run(fm);
eq(r.switched, 'not-exact', 'scrolled, start only: deleted'); eq(fm.text, '', 'scrolled start deleted');
fm = fakeMuse({ focus: 'none' }); r = run(fm);
eq(r.switched, 'focus-not-proven', 'no focus in the page: switch'); eq(fm.keys.length, 0, 'no focus: not one key sent');
fm = fakeMuse({ focus: 'log' }); r = run(fm);
eq(r.switched, 'focus-not-proven', 'text selected in a message: switch'); eq(fm.keys.length, 0, 'selection in a message: not one key sent'); noSecret(r, 'selection in a message');
fm = fakeMuse({ caretOutside: true }); r = run(fm);
eq(r.switched, 'focus-not-proven', 'caret outside the box: switch'); eq(fm.keys.length, 0, 'caret outside: not one key sent');
fm = fakeMuse({ change: (x) => x.replace('===', '—') }); r = run(fm);
eq(r.result, 'error:keys-text-kept', 'text changed by the page: not deleted, not sent');
eq(fm.keys.indexOf('backspace'), -1, 'changed text: no Backspace'); eq(fm.keys.indexOf('return'), -1, 'changed text: no Return');
eq(fm.text, MSG.replace('===', '—'), 'changed text: the box is left as it is');
fm = fakeMuse({ partial: 20 }); r = run(fm);
eq(r.switched, 'not-exact', 'only the start landed: deleted, then paste'); eq(fm.text, '', 'start of the request deleted');
eq(fm.keys.filter((x) => x === 'backspace').length, 1, 'one Backspace on the selected start'); eq(fm.sent.length, 0, 'nothing sent');
fm = fakeMuse({ lost: true }); r = run(fm);
eq(r.switched, 'no-text', 'nothing landed: paste'); eq(fm.keys.join(','), 'type', 'nothing landed: only the typing key');
// the late copy (rule after the 2 s wait before paste)
fm = fakeMuse({ late: 2.5 }); r = run(fm);
eq(r.switched, 'no-text', 'late text: switch first'); fm.io.sleep(2.1);
eq(S.afterSwitchWait(fm.io, MSG), 'error:keys-late', 'late text after the wait: deleted, nothing pasted');
eq(fm.text, '', 'late copy deleted'); eq(fm.sent.length, 0, 'late copy not sent');
fm = fakeMuse({ lost: true }); run(fm); fm.io.sleep(2.1);
eq(S.afterSwitchWait(fm.io, MSG), '', 'box still empty after the wait: paste may start');
fm = fakeMuse({ lost: true }); run(fm); fm.text = 'a draft of the user SECRET'; fm.a = fm.b = fm.text.length; fm.io.sleep(2.1);
r = S.afterSwitchWait(fm.io, MSG);
eq(r, 'error:keys-text-kept', 'text in the box after the wait that is not hio text: kept'); eq(fm.text, 'a draft of the user SECRET', 'user text not deleted'); noSecret(r, 'user text');
fm = fakeMuse({ lost: true }); run(fm); fm.focus = 'none'; fm.text = 'x'; fm.io.sleep(2.1);
eq(S.afterSwitchWait(fm.io, MSG), 'error:keys-focus-lost', 'text after the wait but no proof: no key');
// Muse comes to the front, the caret leaves, slow, dry run
fm = fakeMuse({ frontAt: 0.2 }); r = run(fm);
eq(r.result, 'error:frontmost-not-cleared', 'Muse came to the front: no Return'); eq(fm.keys.indexOf('return'), -1, 'front: no Return');
eq(fm.keys.indexOf('backspace'), -1, 'front: nothing deleted while the user may be typing'); eq(fm.marks.join(','), 'pressing,', 'marker emptied');
fm = fakeMuse({ focusAt: 0.1 }); r = run(fm);
eq(r.result, 'error:keys-focus-lost', 'caret left the box while reading back: no more keys'); eq(fm.keys.join(','), 'type,select', 'focus lost while reading: no key after the failed proof');
fm = fakeMuse({ focusAt: 0.2 }); r = run(fm);
eq(r.result, 'error:keys-focus-lost', 'caret left the box right before Return'); eq(fm.keys.indexOf('return'), -1, 'focus lost: no Return'); eq(fm.keys.indexOf('backspace'), -1, 'focus lost: nothing deleted');
fm = fakeMuse(); r = run(fm, { started: -25 });
eq(r.result, 'busy:slow', 'not enough time left: busy'); eq(fm.text, '', 'slow: hio text deleted'); eq(fm.sent.length, 0, 'slow: nothing sent');
fm = fakeMuse(); r = run(fm, { dry: true });
eq(r.result, 'error:dry-run', 'dry run'); eq(fm.text, '', 'dry run: deleted'); eq(fm.keys.indexOf('return'), -1, 'dry run: no Return');
// readBack and clearOwn on their own
fm = fakeMuse({ text: MSG });
eq(JSON.stringify(S.readBack(fm.io)), JSON.stringify({ proven: true, text: MSG }), 'read back the whole box');
fm = fakeMuse({ text: MSG, focus: 'log' });
eq(S.readBack(fm.io).proven, false, 'read back with a selection in a message: not proven'); eq(fm.keys.length, 0, 'no key without proof');
fm = fakeMuse({ text: 'the user SECRET draft' });
eq(S.clearOwn(fm.io, MSG), 'not-hio-text', 'clearOwn keeps text that is not hio'); eq(fm.text, 'the user SECRET draft', 'draft kept');
eq(S.keptCode('not-hio-text'), 'error:keys-text-kept', 'kept text answer');
eq(S.keptCode('not-proven'), 'error:keys-focus-lost', 'no proof answer');
eq(S.keptCode('not-cleared'), 'error:keys-not-cleared', 'not cleared answer');

console.log('muse send rules: ' + pass + ' checks passed');
