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
eq(S.caretInBox({ text: '', bounds: [105, 600, 2, 24] }, BOX), false, 'below the box is no proof by itself');
// the exception for a caret reported below the box: bottomMost, inside the web area, not lower than textBottom
const WEB = [0, 0, 800, 400];
const CTX = { bottomMost: true, web: WEB, textBottom: 380 };
const caret = (y, x) => ({ text: '', bounds: [x === undefined ? 105 : x, y, 2, 18] });
eq(S.caretOk(caret(115), BOX, null), true, 'caret inside the frame: no facts needed');
eq(S.caretOk(caret(200), BOX, null), false, 'caret below the box, no facts: rejected');
eq(S.caretOk(caret(200), BOX, CTX), true, 'caret below the box, nothing below it, inside the page, within the text height');
eq(S.caretOk(caret(200), BOX, Object.assign({}, CTX, { bottomMost: false })), false, 'caret below the box with content below it (a message): rejected');
eq(S.caretOk(caret(200), BOX, Object.assign({}, CTX, { bottomMost: undefined })), false, 'caret below the box, content below unknown: rejected');
eq(S.caretOk(caret(500), BOX, CTX), false, 'caret below the box and outside the web area: rejected');
eq(S.caretOk(caret(390), BOX, Object.assign({}, CTX, { textBottom: 300 })), false, 'caret lower than hio text can reach: rejected');
eq(S.caretOk(caret(200), BOX, Object.assign({}, CTX, { textBottom: null })), false, 'text height unknown: rejected');
eq(S.caretOk(caret(200), BOX, Object.assign({}, CTX, { web: null })), false, 'web area unknown: rejected');
eq(S.caretOk(caret(200, 50), BOX, CTX), false, 'caret below and left of the box: rejected');
eq(S.caretOk(caret(200, 702), BOX, CTX), false, 'caret below and right of the box: rejected');
eq(S.caretOk(caret(20), BOX, CTX), false, 'caret above the box (in a message): rejected');
eq(S.caretOk({ text: 'x', bounds: [105, 200, 2, 18] }, BOX, CTX), false, 'text selected below: not a caret');
eq(S.caretOk(null, BOX, CTX), false, 'no selection');
// selections: the start inside the frame, the end inside it or, with the facts, below it within the text height
const sel = (b, t) => ({ text: t === undefined ? 'abc' : t, bounds: b });
eq(S.selectionOk(sel([105, 105, 500, 40]), BOX, null), true, 'selection inside the box');
eq(S.selectionOk(sel([105, 105, 500, 260]), BOX, CTX), true, 'selection starting in the box, running below it within the text height, nothing below');
eq(S.selectionOk(sel([105, 105, 500, 260]), BOX, null), false, 'selection running below the box without facts: rejected');
eq(S.selectionOk(sel([105, 105, 500, 260]), BOX, Object.assign({}, CTX, { bottomMost: false })), false, 'selection running below the box with a message below: rejected');
eq(S.selectionOk(sel([105, 105, 500, 300]), BOX, CTX), false, 'selection running lower than hio text can reach: rejected');
eq(S.selectionOk(sel([105, 200, 300, 18]), BOX, CTX), false, 'selection below the box (its start is below): rejected');
eq(S.selectionOk(sel([105, 60, 500, 80]), BOX, CTX), false, 'selection in a message reaching into the box (start above it): rejected');
eq(S.selectionOk(sel([105, 90, 500, 30]), BOX, CTX), false, 'selection that only touches the top of the box: rejected');
eq(S.selectionOk(sel([50, 105, 300, 20]), BOX, CTX), false, 'selection starting left of the box: rejected');
eq(S.selectionOk(sel([105, 105, 700, 20]), BOX, CTX), false, 'selection wider than the box: rejected');
eq(S.selectionOk(sel([105, 10, 300, 18]), BOX, CTX), false, 'selection in a message');
eq(S.selectionOk(sel([105, 105, 300, 18], null), BOX, CTX), false, 'selection text unknown');
eq(S.selectionOk(sel([105, 105, 300, 18], ''), BOX, CTX), false, 'a caret is not a selection');
eq(S.selectionOk(sel(null), BOX, CTX), false, 'selection without bounds');
// bottomMost: what lies lower than the box in its column
const EMPTY = { role: 'AXGroup', subrole: 'AXEmptyGroup', kids: 0, frame: [100, 140, 600, 40] };
const SIDEBAR = { role: 'AXGroup', subrole: '', kids: 13, frame: [0, 0, 90, 400] };
const MESSAGE = { role: 'AXGroup', subrole: '', kids: 3, frame: [100, 160, 600, 80] };
eq(S.bottomMost([], BOX), true, 'nothing below the box');
eq(S.bottomMost([EMPTY, SIDEBAR], BOX), true, 'an empty spacer under the box and the sidebar beside it');
eq(S.bottomMost([EMPTY, MESSAGE], BOX), false, 'a message below the box');
eq(S.bottomMost([{ role: 'AXGroup', subrole: 'AXEmptyGroup', kids: 2, frame: [100, 140, 600, 40] }], BOX), false, 'a group with children below the box');
eq(S.bottomMost([{ role: 'AXButton', subrole: '', kids: 0, frame: [650, 160, 30, 30] }], BOX), false, 'a button below the box');
eq(S.bottomMost([{ role: 'AXGroup', subrole: '', kids: 1, frame: [690, 160, 300, 30] }], BOX), false, 'partly in the column');
eq(S.bottomMost(null, BOX), false, 'below unknown');
eq(S.bottomMost([{ role: 'AXGroup', frame: null }], BOX), false, 'an element without a frame');
const tb = S.textBottom(BOX, 'a\nb\nc', 24);
eq(tb > BOX[1] + BOX[3] && tb < 1000, true, 'text height bound for 3 short lines');
eq(S.textBottom(BOX, 'x'.repeat(1625), 24) < S.textBottom(BOX, 'x'.repeat(3250), 24), true, 'longer text, lower bound');
eq(S.textBottom(BOX, '', 24), null, 'no text: no bound');
eq(S.textBottom(BOX, 'x', 0), null, 'no line height: no bound');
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
// option scrolled: once the fake box holds text, its selection is reported running far below the box and the page,
// as Muse reports a scrolled long text (the caret at the end is still reported inside the box)
const fm0 = (f) => f.text !== '';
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
      if (o.tooTall && fm0(f) && f.a !== f.b) return { text: f.text.slice(f.a, f.b), bounds: [105, 105, 500, 5000] };
      if (o.scrolled && fm0(f)) return f.a === f.b ? { text: '', bounds: [105, 125, 2, 24] } : { text: f.text.slice(f.a, f.b), bounds: [105, 105, 500, 400] };
      return f.a === f.b ? { text: '', bounds: [105, 115, 2, 18] } : { text: f.text.slice(f.a, f.b), bounds: [105, 105, 500, 40] };
    },
    webFrame: () => [0, 0, 800, 170],
    below: () => (o.belowContent ? [{ role: 'AXGroup', subrole: '', kids: 3, frame: [100, 160, 600, 80] }] : [{ role: 'AXGroup', subrole: 'AXEmptyGroup', kids: 0, frame: [100, 140, 600, 30] }]),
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
fm = fakeMuse({ tooTall: true }); r = run(fm);
eq(r.result, 'error:keys-focus-lost', 'a selection lower than hio text can reach: not proven'); eq(fm.keys.indexOf('backspace'), -1, 'too tall: nothing deleted');
fm = fakeMuse({ scrolled: true, belowContent: true }); r = run(fm);
eq(r.result, 'error:keys-focus-lost', 'scrolled with a message below the box: the selection is not proven');
eq(fm.keys.join(','), 'type,select', 'scrolled with a message below: no key after the failed proof (no Backspace, no Return)');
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

// quotes still go to paste on the current text area (a typed closing quote became a curly one in a live run)
eq(S.keysBlocked({ box: 'empty', message: "[hio request a-1]\nwhat's \"this\"", windowId: 1, otherInputs: 0 }), 'may-change', 'quotes: pasted');

// read: when to show the window (minimize, restore) while the reply is missing
const rd = (o) => S.refreshDue(Object.assign({ code: 'waiting', minimized: false, frontmost: false, sinceLast: Infinity, count: 0 }, o));
eq(rd({}), 'refresh', 'first waiting read: show the window');
eq(rd({ code: 'partial' }), 'refresh', 'partial (start marker, no end): show the window');
eq(rd({ code: 'reply' }), 'not-waiting', 'a reply: nothing to do');
eq(rd({ code: 'error:reply-split' }), 'not-waiting', 'an error: nothing to do');
eq(rd({ frontmost: true }), 'frontmost', 'Muse in front: nothing covers it');
eq(rd({ frontmost: undefined }), 'frontmost', 'front unknown: not touched');
eq(rd({ minimized: true }), 'minimized', 'a minimized window is never restored');
eq(rd({ minimized: undefined }), 'minimized', 'minimized unknown: not touched');
eq(rd({ sinceLast: S.REFRESH.gap - 1, count: 1 }), 'too-soon', 'not again within the gap');
eq(rd({ sinceLast: S.REFRESH.gap, count: 1 }), 'refresh', 'again after the gap');
eq(rd({ count: S.REFRESH.max }), 'max', 'at most max times');
eq(rd({ sinceLast: NaN }), 'too-soon', 'a broken time: not shown');
eq(S.hideStep(false), 'hide', 'shown window: may hide');
eq(S.hideStep(true), 'leave', 'minimized by now: the user\'s, left alone');
eq(S.hideStep(undefined), 'leave', 'unknown: left alone');
eq(S.hiddenStep(true), 'mark', 'reads back minimized: mark');
eq(S.hiddenStep(false), 'not-hidden', 'did not minimize: no mark');
// a mark from a read that stopped between hio's minimize and the restore is never a reason to restore
eq(S.offAfter({ markAt: 100 }), true, 'a mark left: hio stops showing the window for this request');
eq(S.offAfter({ markAt: 0 }), false, 'no mark: go on');
eq(S.offAfter({ markAt: undefined }), false, 'no record: go on');
eq(S.offAfter({ markAt: 0, shown: 'not-restored' }), true, 'a restore that failed: stop showing the window');
eq(S.offAfter({ markAt: 0, shown: 'shown' }), false, 'shown: go on');
eq(S.markStep({ minimized: true }), 'leave', 'minimized window: never restored by read');
eq(S.markStep({ minimized: undefined }), 'leave', 'unknown: left alone');
eq(S.markStep({ minimized: false }), 'read', 'shown window: read');
eq(rd({ off: true }), 'off', 'after stopping, the window is never shown again for this request');
// the race: hio minimized the window, its restore failed (or the read was killed) and the mark stayed; the user then
// opens the window from the Dock and minimizes it again; the next read must leave it minimized
(function race() {
  let st = {}, minimized = false;
  // read 1: hide (mark), restore fails
  eq(S.hideStep(minimized), 'hide', 'race: hio may hide'); minimized = true;
  eq(S.hiddenStep(minimized), 'mark', 'race: marked'); st.hiddenAt = 1000;
  const shown = 'not-restored';   // unhide failed; the mark stays as it was
  if (S.offAfter({ markAt: st.hiddenAt, shown })) { st.hiddenAt = 0; st.off = true; }
  eq(st.off === true && st.hiddenAt === 0, true, 'race: a failed restore stops hio and clears the mark');
  // the user opens the window, then minimizes it again, all within seconds
  minimized = false; minimized = true;
  // read 2, 10 s later: nothing restores it, and no show is due
  if (S.offAfter({ markAt: st.hiddenAt })) { st.hiddenAt = 0; st.off = true; }
  eq(S.markStep({ minimized }), 'leave', 'race: the user minimize stays');
  // the user opens it again: reads go on, but hio never minimizes it again for this request
  minimized = false;
  eq(S.markStep({ minimized }), 'read', 'race: shown again, read');
  eq(rd({ minimized, off: st.off }), 'off', 'race: and not shown by hio again');
})();
(function killed() {
  // a read killed right after hio minimized the window (the mark is in the record): the next read does not restore
  const st = { hiddenAt: 1000 };
  if (S.offAfter({ markAt: st.hiddenAt })) { st.hiddenAt = 0; st.off = true; }
  eq(S.markStep({ minimized: true }), 'leave', 'killed: left minimized for the user to open');
  eq(st.off, true, 'killed: hio stops showing the window');
})();
// putting the front app back: only when Muse is in front now, was not before, the earlier app lost the front, and
// moments after hio's action
const fb = (o) => S.frontBack(Object.assign({ museFrontBefore: false, museFrontNow: true, prevId: 'com.example.editor', museId: 'com.meta.endo', prevFrontNow: false, sinceAction: 0.2 }, o));
eq(fb({}), true, 'Muse came forward right after hio: put the earlier app back');
eq(fb({ museFrontNow: false }), false, 'the user switched to another app meanwhile: nothing taken from it');
eq(fb({ prevFrontNow: true }), false, 'the earlier app is still in front: nothing to do');
eq(fb({ prevFrontNow: undefined }), false, 'earlier app unknown: nothing');
eq(fb({ museFrontBefore: true }), false, 'Muse was already in front before: not hio, nothing');
eq(fb({ sinceAction: S.FRONT.within + 0.1 }), false, 'too long after hio: maybe the user, nothing');
eq(fb({ sinceAction: -1 }), false, 'a broken time: nothing');
eq(fb({ prevId: '' }), false, 'no earlier app: nothing');
eq(fb({ prevId: 'com.meta.endo' }), false, 'the earlier app was Muse: nothing');

console.log('muse send rules: ' + pass + ' checks passed');
