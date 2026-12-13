// Pure rules of the Muse send, with no access to the app. muse.js evaluates this file; tests/muse-send.js runs it
// under node.
//
// Two ways to send (HIO_MUSE_SEND):
// - keys (the default): Muse stays where it is. The whole message goes to Muse's process as one keyboard event that
//   carries the text, and Return follows the same way. The text lands only if Muse's input box already has the
//   focus inside Muse's page (it keeps it after any click in the box, also while Muse is in the background). If
//   the key path cannot be used or the text does not land, send switches to paste in the same attempt.
// - paste: Muse comes to the front for about a second, its box is clicked, and the message is pasted.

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

  // keysBlocked(o): why the key path cannot be used for this send, or '' if it can.
  //   o.box          the box's state ('empty' is the only one the key path starts from: a draft, or a box whose state
  //                  is not known, goes to the paste path's own checks, which do not touch it)
  //   o.message      the text to send
  //   o.windowId     the window server's number for Muse's main window (> 0 when found)
  //   o.otherInputs  text fields other than the input box in Muse's window, and sheets (typed text could land there)
  // -> '' or 'box-not-empty', 'control-start', 'too-long', 'no-window-id', 'other-input'
  function keysBlocked(o) {
    if (o.box !== 'empty') return 'box-not-empty';
    if (startsWithControl(o.message)) return 'control-start';
    if (o.message.length > KEYS_MAX) return 'too-long';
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
  // -> 'press', or why not: 'input-not-exact', 'frontmost', 'input-changed', 'slow'
  function gateKeys(s) {
    if (s.content !== true) return 'input-not-exact';
    if (s.frontmost !== false) return 'frontmost';
    if (s.box !== 'text') return 'input-changed';
    if (!(s.elapsed <= s.limit - s.spare)) return 'slow';
    return 'press';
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

  return { gate: gate, usableBoard: usableBoard, pasteAllowed: pasteAllowed, restoreAction: restoreAction, finish: finish,
    KEYS_MAX: KEYS_MAX, startsWithControl: startsWithControl, keysBlocked: keysBlocked, typedStep: typedStep,
    requestLines: requestLines, requestLineOf: requestLineOf, contentMatches: contentMatches, pasteMatches: pasteMatches, clearedStep: clearedStep, gateKeys: gateKeys,
    messagesField: messagesField };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MuseSendRules;
