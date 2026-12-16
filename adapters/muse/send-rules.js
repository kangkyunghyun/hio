// Pure rules of the Muse send, with no access to the app. muse.js evaluates this file; tests/muse-send.js runs it
// under node.
//
// Two ways to send (HIO_MUSE_SEND):
// - keys (the default): Muse stays where it is. The whole message goes to Muse's process as one keyboard event that
//   carries the text, and Return follows the same way. The text lands only if Muse's input box already has the
//   focus inside Muse's page (it keeps it after any click in the box, also while Muse is in the background). If
//   the key path cannot be used or the text does not land, send switches to paste in the same attempt.
// - paste: Muse comes to the front for about two seconds, its box is clicked, and the message is pasted.

var MuseSendRules = (function () {
  'use strict';

  // gate(s): the last check, made right before Return and with nothing else in between.
  //   s.frontmost   Muse is the frontmost app
  //   s.focusInBox  the focused element is Muse's input box
  //   s.box         the box's state from its labels: 'empty' | 'text' | 'working' | 'unknown'
  //   s.idle        seconds since the last keyboard or mouse event (hio's own events count too)
  //   s.sincePaste  seconds since hio's last own event, the paste
  //   s.elapsed     seconds since send started; s.limit the caller's time limit; s.spare the time kept after Return
  //   s.content     the box's text, read back, carries this request line exactly once (pasteMatches)
  // -> 'press', or why not: 'user-active' (a key or mouse event came after the paste), 'input-changed',
  //    'input-not-exact', 'slow'
  function gate(s) {
    if (!isFinite(s.idle) || !isFinite(s.sincePaste) || typeof s.idle !== 'number' || typeof s.sincePaste !== 'number') return 'user-active';
    if (s.idle + 0.05 < s.sincePaste) return 'user-active';
    if (s.frontmost !== true || s.focusInBox !== true || s.box !== 'text') return 'input-changed';
    if (s.content !== true) return 'input-not-exact';
    if (!(s.elapsed <= s.limit - s.spare)) return 'slow';
    return 'press';
  }

  // ---- the key path ----

  // the longest message the key path types (UTF-16 code units); longer ones are pasted. One event carried 30,539
  // units exactly in a test web view; Muse took 2,308 in the live runs.
  var KEYS_MAX = 20000;

  // startsWithControl(message): a key event whose text starts with a line break or another control character is
  // taken as that key (a lone line break sends, a leading one drops the event), so such a message is pasted instead.
  function startsWithControl(message) {
    if (typeof message !== 'string' || message === '') return true;
    var c = message.charCodeAt(0);
    return c < 0x20 || c === 0x7f;
  }

  // mayChange(message): text Muse's page may change as it is typed (smart quotes and dashes, two spaces turned into a
  // period). Still so on the current text-area box: in a live run (2026-12) a closing " typed there became a curly one. Typed text that changed is no longer hio's exact text, so hio could not delete it again (deleteDecision);
  // such a message is pasted instead. hio's own request text has none of these.
  function mayChange(message) { return /["'\u2018\u2019\u201c\u201d]|--|  /.test(message); }

  // keysBlocked(o): why the key path cannot be used for this send, or '' if it can.
  //   o.box          the box's state ('empty' is the only one the key path starts from: a draft, or a box whose state
  //                  is not known, goes to the paste path's own checks, which do not touch it)
  //   o.message      the text to send
  //   o.windowId     the window server's number for Muse's main window (> 0 when found)
  //   o.otherInputs  text fields other than the input box in Muse's window, and sheets (typed text could land there)
  // -> '' or 'box-not-empty', 'control-start', 'too-long', 'may-change', 'no-window-id', 'other-input'
  function keysBlocked(o) {
    if (o.box !== 'empty') return 'box-not-empty';
    if (startsWithControl(o.message)) return 'control-start';
    if (o.message.length > KEYS_MAX) return 'too-long';
    if (mayChange(o.message)) return 'may-change';
    if (!(typeof o.windowId === 'number' && o.windowId > 0)) return 'no-window-id';
    if (o.otherInputs !== 0) return 'other-input';
    return '';
  }

  // typedStep(box): what to do once the typed event had its time (1.5 s, and 0.5 s more).
  //   'text'  -> 'verify': read the box back and compare it with the message
  //   'empty' -> 'no-text': nothing landed (the focus is not in the box); switch to paste
  //   other   -> 'unclear': the box shows neither; nothing is pressed and the box is left alone
  function typedStep(box) {
    if (box === 'text') return 'verify';
    if (box === 'empty') return 'no-text';
    return 'unclear';
  }

  // requestLines(text): how many lines are a request line "[hio request <tag>]"
  function requestLines(text) {
    if (typeof text !== 'string') return 0;
    var n = 0, lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) if (/^\[hio request [A-Za-z0-9._-]+\]$/.test(lines[i].trim())) n++;
    return n;
  }
  function trimEnd(s) { return s.replace(/[\r\n]+$/, ''); }
  // contentMatches(value, message): the box holds exactly this request: the same characters (line breaks at the very
  // end aside, which the box may not keep) and exactly one request line. Anything else (text lost, typed twice, a
  // late copy next to a paste) is not sent.
  function contentMatches(value, message) {
    if (typeof value !== 'string' || typeof message !== 'string' || message === '') return false;
    if (trimEnd(value) !== trimEnd(message)) return false;
    return requestLines(value) === 1;
  }

  // requestLineOf(text): the first request line of the text, trimmed, or ''
  function requestLineOf(text) {
    if (typeof text !== 'string') return '';
    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) if (/^\[hio request [A-Za-z0-9._-]+\]$/.test(lines[i].trim())) return lines[i].trim();
    return '';
  }
  // pasteMatches(value, message): the check on the paste path. A paste goes in whole, but Muse's page may change
  // some characters of it as it does with typed text (for example " --- " becomes a dash), as it always did with
  // hio's pastes, so the text is not compared character for character. What is checked: the box carries this
  // request's line exactly once and no other request line (a late copy from the key path would make two).
  function pasteMatches(value, message) {
    if (typeof value !== 'string' || value.trim() === '' || typeof message !== 'string') return false;
    var want = requestLineOf(message);
    if (!want) return requestLines(value) === 0;
    return requestLines(value) === 1 && requestLineOf(value) === want;
  }

  // clearedStep(box): after deleting what the key path typed (the box was empty before, so all of it is hio's)
  //   'empty' -> 'switch' to paste; anything else -> 'fail': nothing is sent, and the answer says the box may hold text
  function clearedStep(box) { return box === 'empty' ? 'switch' : 'fail'; }

  // gateKeys(s): the last check before Return on the key path, with nothing else in between.
  //   s.content    the box was read back and matches the message; s.frontmost Muse is the frontmost app (it must
  //                not be: the user may be typing in it); s.box the box's state; s.elapsed, s.limit, s.spare as in gate
  //   s.caret      the caret is proven in the input box right now (caretOk)
  // -> 'press', or why not: 'input-not-exact', 'focus-lost', 'frontmost', 'input-changed', 'slow'
  function gateKeys(s) {
    if (s.content !== true) return 'input-not-exact';
    if (s.caret !== true) return 'focus-lost';
    if (s.frontmost !== false) return 'frontmost';
    if (s.box !== 'text') return 'input-changed';
    if (!(s.elapsed <= s.limit - s.spare)) return 'slow';
    return 'press';
  }

  // ---- proof that keys land in the input box ----
  // The box's text field is not in the accessibility tree, but the page's selection is (the web area's
  // AXSelectedTextMarkerRange, its text and its bounds). Before every key hio sends to the background Muse:
  // - caretOk(sel, box, ctx): before typing, before selecting, and right before Return: the selection is a caret (no
  //   text selected) whose bounds lie inside the input box's frame (caretInBox). One exception, for a caret reported
  //   below the box (the page reports a scrolled text's positions as if unscrolled): only if nothing but empty
  //   groups lies below the box in its column (bottomMost), the caret lies inside the web area, and it is no lower
  //   than the box's top plus the most height hio's text can take (textBottom). Without those facts: inside the
  //   frame only. No selection (the page has no focus) or a selection elsewhere (in a message) is no proof.
  // - selectionOk(sel, box, ctx): right after selecting from a proven caret to the start, before reading or
  //   deleting: the selection's start (the top left of its bounds) lies inside the box's frame, it is no wider than
  //   the box, and its end lies inside the frame too, or, as for the caret, below it only with bottomMost and no
  //   lower than textBottom. The end of the selection is the caret proven just before; its bounds run below the
  //   window when hio's text is scrolled inside the box (measured: 1,625 characters reached 464 px below it).
  // sel: {text: <selected text or null>, bounds: [x, y, w, h] or null}; box: [x, y, w, h]
  // ctx: {bottomMost: bool, web: [x, y, w, h] or null, textBottom: <y> or null} (null: no exception)
  function finiteRect(r) { return Array.isArray(r) && r.length === 4 && r.every(function (v) { return typeof v === 'number' && isFinite(v); }); }
  var T = 1;   // px of tolerance at the frame's edges
  function caretInBox(sel, box) {
    if (!sel || sel.text !== '' || !finiteRect(sel.bounds) || !finiteRect(box)) return false;
    var b = sel.bounds;
    return b[2] >= 0 && b[3] > 0 && b[0] >= box[0] - T && b[1] >= box[1] - T && b[0] + b[2] <= box[0] + box[2] + T && b[1] + b[3] <= box[1] + box[3] + T;
  }
  function exceptionUsable(ctx) { return !!ctx && ctx.bottomMost === true && finiteRect(ctx.web) && typeof ctx.textBottom === 'number' && isFinite(ctx.textBottom); }
  function caretOk(sel, box, ctx) {
    if (caretInBox(sel, box)) return true;
    if (!exceptionUsable(ctx) || !sel || sel.text !== '' || !finiteRect(sel.bounds) || !finiteRect(box)) return false;
    var b = sel.bounds, w = ctx.web;
    var inColumn = b[0] >= box[0] - T && b[0] + b[2] <= box[0] + box[2] + T && b[1] >= box[1] - T;
    var inWeb = b[0] >= w[0] - T && b[1] >= w[1] - T && b[0] + b[2] <= w[0] + w[2] + T && b[1] + b[3] <= w[1] + w[3] + T;
    return b[3] > 0 && inColumn && inWeb && b[1] + b[3] <= ctx.textBottom;
  }
  function selectionOk(sel, box, ctx) {
    if (!sel || typeof sel.text !== 'string' || sel.text === '' || !finiteRect(sel.bounds) || !finiteRect(box)) return false;
    var b = sel.bounds, bottom = b[1] + b[3];
    var start = b[0] >= box[0] - T && b[0] <= box[0] + box[2] + T && b[1] >= box[1] - T && b[1] <= box[1] + box[3] + T;
    if (!start || b[3] <= 0 || b[0] + b[2] > box[0] + box[2] + T) return false;
    if (bottom <= box[1] + box[3] + T) return true;
    return exceptionUsable(ctx) && bottom <= ctx.textBottom;
  }
  // bottomMost(below, box): nothing lies below the box in its column but empty groups. below: what the page shows
  // whose bottom is lower than the box's, other than the box and what contains it: [{role, subrole, kids, frame}]
  // (a message scrolled below the box counts; the sidebar beside it does not)
  function bottomMost(below, box) {
    if (!Array.isArray(below) || !finiteRect(box)) return false;
    for (var i = 0; i < below.length; i++) {
      var e = below[i], f = e && e.frame;
      if (!finiteRect(f)) return false;
      if (f[0] + f[2] <= box[0] + T || f[0] >= box[0] + box[2] - T) continue;   // beside the box's column
      if (e.role === 'AXGroup' && e.subrole === 'AXEmptyGroup' && e.kids === 0) continue;   // an empty spacer
      return false;
    }
    return true;
  }
  // textBottom(box, text, lineHeight): the lowest y hio's text can reach in the box, an upper bound: every line
  // break starts a line, and a line holds at least one character per 32 px of the box's width (wide characters
  // are about 16 to 20 px); each line is lineHeight * 1.5 high, plus the box's own height for its padding.
  function textBottom(box, text, lineHeight) {
    if (!finiteRect(box) || typeof text !== 'string' || text === '' || !(lineHeight > 0)) return null;
    var breaks = (text.match(/\n/g) || []).length, perLine = Math.max(1, Math.floor(box[2] / 32));
    var lines = breaks + 1 + Math.ceil(text.length / perLine);
    return box[1] + box[3] + lines * lineHeight * 1.5;
  }
  // deleteDecision(value, typed): delete what the box holds only if it is exactly what hio typed, or the start of it
  // (the box was empty before hio typed). Anything else may be the user's: 'keep'. 'empty': nothing to delete.
  function deleteDecision(value, typed) {
    if (value === '') return 'empty';
    if (typeof value !== 'string' || typeof typed !== 'string' || typed === '') return 'keep';
    return typed.indexOf(value) === 0 ? 'delete' : 'keep';
  }

  // ---- the key path, on an io object (muse.js gives the app; tests/muse-send.js gives a fake) ----
  // io.box() 'empty'|'text'|'working'|'unknown'; io.boxFrame() [x,y,w,h] or null; io.selection() {text, bounds} or
  // null; io.webFrame() the web area's [x,y,w,h] or null; io.below() what lies lower than the box (see bottomMost)
  // or null; io.frontmost(); io.type(text); io.selectToStart() (Shift+Cmd+Up); io.toEnd() (Cmd+Down);
  // io.backspace(); io.pressReturn(); io.sleep(seconds); io.now() (seconds); io.mark(text) (the press marker file)
  function waitOn(io, fn, seconds) {
    var end = io.now() + seconds;
    while (io.now() < end) { if (fn()) return true; io.sleep(0.05); }
    return fn();
  }
  // the facts for the exception, for hio's text (null text: no exception, inside the frame only)
  function proofCtx(io, text, sel) {
    var box = io.boxFrame();
    if (typeof text !== 'string' || text === '') return null;
    var lh = sel && finiteRect(sel.bounds) && sel.bounds[3] > 0 ? Math.max(sel.bounds[3], 16) : 24;
    return { bottomMost: bottomMost(io.below(), box), web: io.webFrame(), textBottom: textBottom(box, text, lh) };
  }
  // caretProven(io, text): the caret is in the box (text: hio's text in the box, for the exception; null before typing)
  function caretProven(io, text) {
    var sel = io.selection(), box = io.boxFrame();
    if (caretInBox(sel, box)) return true;
    return caretOk(sel, box, proofCtx(io, text, sel));
  }
  // readBack(io, text, focus): the box's text, read through the selection: select from the caret (at the end) to the
  // start, read, move the caret back to the end. focus: on the paste way, a function telling that Muse is in front
  // with the accessibility focus in the box, which is the proof there (the caret's reported place is not, after a
  // paste). -> {proven: false} (no key sent after the failed proof) or {proven: true, text}
  function readBack(io, text, focus) {
    var ok = focus ? focus() : caretProven(io, text);
    if (!ok) return { proven: false };
    io.selectToStart(); io.sleep(0.15);
    var sel = io.selection();
    ok = focus ? focus() && !!sel && typeof sel.text === 'string' && sel.text !== '' : selectionOk(sel, io.boxFrame(), proofCtx(io, text, null));
    if (!ok) return { proven: false };
    io.toEnd(); io.sleep(0.1);
    return { proven: true, text: sel.text };
  }
  // clearOwn(io, typed): delete hio's own text from the box: select from the proven caret to the start, and only if
  // the selection passes selectionOk and is exactly hio's text or its start, Backspace (which deletes just that
  // selection).
  // -> 'cleared' (the box is empty), 'not-proven' (no key past the failed proof), 'not-hio-text' (nothing deleted),
  //    'not-cleared' (deleted, but the box does not show empty)
  function clearOwn(io, typed) {
    if (io.box() === 'empty') return 'cleared';
    if (!caretProven(io, typed)) return 'not-proven';
    io.selectToStart(); io.sleep(0.15);
    var sel = io.selection();
    if (!selectionOk(sel, io.boxFrame(), proofCtx(io, typed, null))) return 'not-proven';
    if (deleteDecision(sel.text, typed) !== 'delete') { io.toEnd(); return 'not-hio-text'; }
    io.backspace();
    return waitOn(io, function () { return io.box() === 'empty'; }, 1) ? 'cleared' : 'not-cleared';
  }
  // the answer when hio's text could not be deleted: nothing was sent, and the box may hold text
  function keptCode(c) {
    if (c === 'not-hio-text') return 'error:keys-text-kept';
    if (c === 'not-proven') return 'error:keys-focus-lost';
    return 'error:keys-not-cleared';
  }
  // keysSend(io, k): k.msg, k.dry, k.limit, k.spare, k.started (io.now() when send started).
  // -> {switched: <reason>} to go on with paste (no key reached the box, or hio's text was deleted again), or
  //    {result, pressed, fields} as the answer
  function keysSend(io, k) {
    if (!caretProven(io, null)) return { switched: 'focus-not-proven' };   // inside the frame only; no key sent
    var t0 = io.now();
    io.type(k.msg);
    if (!waitOn(io, function () { return io.box() === 'text'; }, 1.5)) io.sleep(0.5);   // 0.5 s more for a late one
    var step = typedStep(io.box());
    if (step === 'no-text') return { switched: 'no-text' };
    if (step !== 'verify') return { result: 'error:keys-unclear', pressed: false, fields: [] };
    var fields = ['type-ms=' + Math.round((io.now() - t0) * 1000)];
    var rb = readBack(io, k.msg);
    if (!rb.proven) return { result: 'error:keys-focus-lost', pressed: false, fields: fields };
    if (!contentMatches(rb.text, k.msg)) {
      var c0 = clearOwn(io, k.msg);
      return c0 === 'cleared' ? { switched: 'not-exact' } : { result: keptCode(c0), pressed: false, fields: fields };
    }
    // The press marker goes first, so that nothing but the last check stands between that check and Return.
    io.mark('pressing');
    var g = gateKeys({ content: true, caret: caretProven(io, k.msg), frontmost: io.frontmost(), box: io.box(),
      elapsed: io.now() - k.started, limit: k.limit, spare: k.spare });
    if (g === 'press' && !k.dry) {
      io.pressReturn();
      var gone = waitOn(io, function () { return io.box() !== 'text'; }, 6);
      if (gone) fields.push('by=input-cleared');
      return { result: gone ? 'sent' : 'uncertain:input-not-cleared', pressed: true, fields: fields };
    }
    io.mark('');
    // Muse came to the front (the user may be typing in it), or the caret left the box: no more keys
    if (g === 'frontmost') return { result: 'error:frontmost-not-cleared', pressed: false, fields: fields };
    if (g === 'focus-lost') return { result: 'error:keys-focus-lost', pressed: false, fields: fields };
    var c = clearOwn(io, k.msg);
    if (c !== 'cleared') return { result: keptCode(c), pressed: false, fields: fields };
    if (k.dry && g === 'press') return { result: 'error:dry-run', pressed: false, fields: fields };
    if (g === 'slow') return { result: 'busy:slow', pressed: false, fields: fields };
    return { result: 'error:input-changed', pressed: false, fields: fields };
  }
  // afterSwitchWait(io, typed): right before the paste way starts (after its 2 s wait), the box must be empty again.
  // Text there now is a late copy of what the key path typed, or someone's: it is deleted only if it is exactly hio's
  // text, and nothing is pasted either way. -> '' (go on with paste) or the answer
  function afterSwitchWait(io, typed) {
    var b = io.box();
    if (b === 'empty') return '';
    if (b !== 'text') return 'busy:slow';
    var c = clearOwn(io, typed);
    return c === 'cleared' ? 'error:keys-late' : keptCode(c);
  }

  // messagesField(n): the record of how many user messages carry this attempt's request line after Return
  // (1 is right; 0 means Muse did not show it yet; 2 or more means it went out twice). n < 0: not counted.
  function messagesField(n) { return 'messages=' + (typeof n === 'number' && n >= 0 ? String(n) : 'unknown'); }

  // usableBoard(snapshot): the clipboard can be put back only if it was saved whole and did not change while it was
  // being saved. snapshot: {items: [[type, ...]], missing: <types whose data could not be read>, readable: <the item
  // list itself was read; an empty clipboard is a list of 0 items read, not a list that could not be read>,
  // before: <changeCount before>, after: <changeCount after>}. An item without any type cannot be written back (an
  // item whose owner changed answers no types), so it counts as unsaveable.
  function usableBoard(snapshot) {
    if (!snapshot || snapshot.readable !== true || snapshot.missing !== 0 || !Array.isArray(snapshot.items)) return false;
    for (var i = 0; i < snapshot.items.length; i++) if (!snapshot.items[i] || snapshot.items[i].length === 0) return false;
    return typeof snapshot.before === 'number' && snapshot.before === snapshot.after;
  }

  // pasteAllowed(ours, now): paste only while the clipboard still holds what hio wrote (its changeCount is the one
  // hio's write produced); otherwise someone copied something in between, and pasting would type that.
  function pasteAllowed(ours, now) { return typeof ours === 'number' && ours === now; }

  // restoreAction(touched, ours, now): what to do with the clipboard at the end.
  //   'none'       hio never changed it
  //   'restore'    put back what was saved (also when hio's own write did not finish: ours unknown)
  //   'keep-newer' someone copied something after hio's write: keep that, do not overwrite it with the old content
  function restoreAction(touched, ours, now) {
    if (!touched) return 'none';
    if (typeof ours === 'number' && typeof now === 'number' && now !== ours) return 'keep-newer';
    return 'restore';
  }

  // finish(o): the answer of send once everything was put back.
  //   o.result     what the steps answered; o.pressed whether Return was pressed
  //   o.clipboard  'restored' | 'not-restored' | 'not-used' | 'newer-kept' (someone copied something meanwhile);
  //   o.front      'restored' | 'not-restored' | 'not-needed'
  //   o.focusMs    how long Muse was in front (null if it was not brought there)
  // A clipboard that could not be put back is the answer when nothing was sent, because it is what the user has to
  // act on; after Return the result stays (the message may have gone out) and the field records it.
  function finish(o) {
    var result = o.result, fields = [];
    if (o.extra) fields = fields.concat(o.extra);
    if (o.clipboard !== 'not-used') fields.push('clipboard=' + o.clipboard);
    if (o.front !== 'not-needed') fields.push('front=' + o.front);
    if (typeof o.focusMs === 'number') fields.push('focus-ms=' + Math.round(o.focusMs));
    if (o.clipboard === 'not-restored' && !o.pressed) result = 'error:clipboard-not-restored';
    return [result].concat(fields).join('\n');
  }

  // ---- read: showing the window while a reply is awaited (muse.js showWindow) ----
  // Muse does not draw a covered window while it is not frontmost, so a reply it already wrote stays out of the
  // accessibility tree. Showing the window (minimize, restore) brings it in at once.
  //   gap  seconds between two times at least; max  times per request at most (30 times 1 minute: the 30 minutes
  //   ask waits by default)
  var REFRESH = { gap: 60, max: 30 };
  // refreshDue(s) -> 'refresh', or why not: 'not-waiting' (the read did not end at waiting or partial), 'frontmost'
  // (Muse is in front: nothing covers it), 'minimized' (the user minimized the window: never restored), 'off' (hio
  // stopped showing the window for this request, see offAfter), 'max', 'too-soon'.
  //   s.code       the read's result code; s.minimized the window is minimized now; s.frontmost Muse is frontmost
  //   s.sinceLast  seconds since the last time (Infinity if none); s.count times so far; s.off (offAfter)
  function refreshDue(s) {
    if (s.code !== 'waiting' && s.code !== 'partial') return 'not-waiting';
    if (s.off === true) return 'off';
    if (s.frontmost !== false) return 'frontmost';
    if (s.minimized !== false) return 'minimized';
    if (!(s.count < REFRESH.max)) return 'max';
    if (!(s.sinceLast >= REFRESH.gap)) return 'too-soon';
    return 'refresh';
  }
  // Showing the window must never undo a minimize the user made, and hio cannot tell the two apart on the window:
  // hideStep(minimizedNow): read AXMinimized again right before hiding; hide only if it is false (else 'leave').
  function hideStep(minimizedNow) { return minimizedNow === false ? 'hide' : 'leave'; }
  // hiddenStep(minimizedAfter): the window counts as hidden by hio only once it reads back minimized ('mark').
  function hiddenStep(minimizedAfter) { return minimizedAfter === true ? 'mark' : 'not-hidden'; }
  // markStep(s): what the read does first with the window and the record.
  //   s.minimized  the window is minimized now; s.markAt when hio last minimized it (seconds, 0 or missing if hio has
  //                no minimize pending: unmark clears it right after the restore); s.off hio stopped showing the
  //                window for this request
  // A mark still there means a read stopped (it was killed) between hio's minimize and the restore. hio cannot tell
  // whether the user opened the window and minimized it again since, so it never restores on a mark: it stops showing
  // the window for this request, and the read waits with window-minimized until the user opens it.
  // -> 'read' (read, and the mark if any is cleared), 'leave' (minimized: not touched; the mark is cleared and hio stops
  //    showing the window for this request)
  function markStep(s) {
    if (s.minimized !== false) return 'leave';
    return 'read';
  }
  // offAfter(s): whether hio stops showing the window for this request. A mark found (a read stopped mid-way), a window
  // found minimized while hio had a mark, or a restore that failed: from then on the window is the user's to open.
  //   s.markAt (as above); s.minimized; s.shown the result of the last show ('shown', 'not-restored', 'leave', ...)
  function offAfter(s) {
    if (typeof s.markAt === 'number' && s.markAt > 0) return true;
    if (s.shown === 'not-restored') return true;
    return false;
  }
  // frontBack(s): whether to put back the app that was in front, after hio showed Muse's window. Only if Muse is the
  // frontmost app right now (read again just before), was not before hio's action, the app hio saw in front then is
  // not in front now, and hio's action ended moments ago (within FRONT.within seconds), so it is hio that brought
  // Muse forward. If the user has since switched to another app (Muse not in front), or time has passed, nothing is
  // done. -> true or false
  //   s.museFrontBefore  Muse was frontmost before the action; s.museFrontNow  Muse is frontmost now
  //   s.prevId  the app that was in front before (bundle id, '' if unknown); s.museId; s.prevFrontNow  that app is
  //   still frontmost; s.sinceAction  seconds since hio's last change to the window
  var FRONT = { within: 2 };
  function frontBack(s) {
    if (s.museFrontNow !== true || s.museFrontBefore !== false) return false;
    if (typeof s.prevId !== 'string' || !s.prevId || s.prevId === s.museId) return false;
    if (s.prevFrontNow !== false) return false;
    return s.sinceAction >= 0 && s.sinceAction <= FRONT.within;
  }

  return { refreshDue: refreshDue, REFRESH: REFRESH, hideStep: hideStep, hiddenStep: hiddenStep, markStep: markStep,
    offAfter: offAfter, frontBack: frontBack, FRONT: FRONT, gate: gate, usableBoard: usableBoard, pasteAllowed: pasteAllowed, restoreAction: restoreAction, finish: finish,
    KEYS_MAX: KEYS_MAX, startsWithControl: startsWithControl, keysBlocked: keysBlocked, typedStep: typedStep,
    requestLines: requestLines, requestLineOf: requestLineOf, contentMatches: contentMatches, pasteMatches: pasteMatches,
    mayChange: mayChange, caretInBox: caretInBox, caretOk: caretOk, selectionOk: selectionOk, bottomMost: bottomMost,
    textBottom: textBottom, deleteDecision: deleteDecision,
    readBack: readBack, clearOwn: clearOwn, keptCode: keptCode, keysSend: keysSend, afterSwitchWait: afterSwitchWait, clearedStep: clearedStep, gateKeys: gateKeys,
    messagesField: messagesField };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MuseSendRules;
