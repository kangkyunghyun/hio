// Pure rules of the Pickle send and of showing its window while a reply is awaited (the clipboard rules of the paste
// path are shared: adapters/muse/send-rules.js), with no access to the app. pickle.js evaluates this file;
// tests/pickle-send.js runs it under node.

var PickleSendRules = (function () {
  'use strict';

  // gateKeys(s): the last check before pressing Send on the key path (Pickle brought to the front, the message pasted).
  //   s.frontmost   Pickle is the frontmost app (it must be: hio brought it there)
  //   s.focusInBox  the focused element is the main chat's input box
  //   s.mainShown   the main chat is the conversation shown
  //   s.value       the box's text now; s.message the text hio pasted
  //   s.button      the Send button found before is still the enabled Send button of the same composer
  //   s.idle        seconds since the last keyboard or mouse event (hio's own count too); s.sincePaste seconds since
  //                 hio's paste
  //   s.elapsed     seconds since send started; s.limit the caller's time limit; s.spare the time kept after pressing
  // -> 'press', or why not: 'user-active', 'input-changed', 'main-chat-not-shown', 'send-button-not-found', 'slow'
  function gateKeys(s) {
    if (typeof s.idle !== 'number' || typeof s.sincePaste !== 'number' || !isFinite(s.idle) || !isFinite(s.sincePaste)) return 'user-active';
    if (s.idle + 0.05 < s.sincePaste) return 'user-active';
    if (s.frontmost !== true || s.focusInBox !== true) return 'input-changed';
    if (s.mainShown !== true) return 'main-chat-not-shown';
    if (typeof s.value !== 'string' || typeof s.message !== 'string' || s.message === '' || s.value !== s.message) return 'input-changed';
    if (s.button !== true) return 'send-button-not-found';
    if (!(s.elapsed <= s.limit - s.spare)) return 'slow';
    return 'press';
  }

  // gateAx(s): the last check before pressing Send on the accessibility path (Pickle stays where it is).
  //   s.frontmost   Pickle is the frontmost app (it must not be: the user may be typing in it)
  //   s.mainShown, s.value, s.message, s.button, s.elapsed, s.limit, s.spare as for gateKeys
  // -> 'press', or why not: 'frontmost', 'input-changed', 'main-chat-not-shown', 'send-button-not-found', 'slow'
  function gateAx(s) {
    if (typeof s.value !== 'string' || typeof s.message !== 'string' || s.message === '' || s.value !== s.message) return 'input-changed';
    if (s.frontmost !== false) return 'frontmost';
    if (s.mainShown !== true) return 'main-chat-not-shown';
    if (s.button !== true) return 'send-button-not-found';
    if (!(s.elapsed <= s.limit - s.spare)) return 'slow';
    return 'press';
  }

  // When read shows Pickle's window (minimize, then restore) for a request sent on the accessibility path. Pickle does
  // not bring in a reply while its window is covered and it is not frontmost; showing the window brings it in. In the
  // live runs, showing it once at the first read after the send was enough: the replies (7 s and 42 s later) came in
  // without another time, one of them after the window was covered again. Later times are a fallback.
  //   first  seconds after the send before the first time (0: the first read that still waits)
  //   gap    seconds between two times at least
  //   max    times per request at most (15 times 2 minutes: the 30 minutes ask waits by default)
  var REFRESH = { first: 0, gap: 120, max: 15 };
  // refreshDue(s) -> 'refresh', or why not: 'not-waiting' (a reply has started, or the read did not get that far),
  // 'frontmost' (Pickle is in front: nothing hides it), 'minimized' (the user minimized the window: never restored),
  // 'max', 'too-soon'.
  //   s.code       the read's result code ('waiting' means the request row is there and no reply row yet, or the
  //                request row is not there yet)
  //   s.minimized  the window is minimized now; s.frontmost Pickle is the frontmost app
  //   s.sinceSend  seconds since the send; s.sinceLast seconds since the last time (Infinity if none); s.count times so far
  function refreshDue(s) {
    if (s.code !== 'waiting') return 'not-waiting';
    if (s.frontmost !== false) return 'frontmost';
    if (s.minimized !== false) return 'minimized';
    if (!(s.count < REFRESH.max)) return 'max';
    if (!(s.sinceSend >= REFRESH.first) || !(s.sinceLast >= REFRESH.gap)) return 'too-soon';
    return 'refresh';
  }

  // Showing the window must never undo a minimize the user made. hio cannot tell the two apart from the window, so:
  // hideStep(minimizedNow): read AXMinimized again right before hiding, and hide only if it is false.
  //   -> 'hide', or 'leave' (minimized by now, or unknown: the user's; not touched, and not restored later)
  function hideStep(minimizedNow) { return minimizedNow === false ? 'hide' : 'leave'; }
  // hiddenStep(minimizedAfter): after hio set it, the window counts as hidden by hio only once it reads back minimized;
  // only then is the mark (with its time) saved, and it is cleared right after the window is restored.
  //   -> 'mark', or 'not-hidden' (no mark: a window that is minimized later is treated as the user's)
  function hiddenStep(minimizedAfter) { return minimizedAfter === true ? 'mark' : 'not-hidden'; }
  // recoverDue(s): a mark left by a read that stopped while hio had the window minimized.
  //   s.minimized  the window is minimized now; s.markAt when the mark was saved (seconds); s.now
  // -> 'restore' (minimized, and the mark is recent: hio's own minimize), 'drop' (the window is shown: just clear
  //    the mark), or 'stale' (a mark too old, from the future, or missing: whoever minimized it, it is not restored;
  //    the mark is cleared and the read waits with window-minimized)
  var RECOVER = { within: 45 };   // seconds: a stopped read is retried at the next poll (15 s by default) plus its own time
  function recoverDue(s) {
    if (s.minimized !== true) return 'drop';
    if (!(typeof s.markAt === 'number' && s.markAt > 0) || !(s.now >= s.markAt) || !(s.now - s.markAt <= RECOVER.within)) return 'stale';
    return 'restore';
  }

  return { gateKeys: gateKeys, gateAx: gateAx, refreshDue: refreshDue, REFRESH: REFRESH,
    hideStep: hideStep, hiddenStep: hiddenStep, recoverDue: recoverDue, RECOVER: RECOVER };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PickleSendRules;
