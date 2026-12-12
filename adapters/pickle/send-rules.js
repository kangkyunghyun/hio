// Pure rules of the Pickle send (the clipboard rules are shared: adapters/muse/send-rules.js), with no access to the app. pickle.js evaluates this file; tests/pickle-send.js runs
// it under node.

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

  return { gateKeys: gateKeys };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PickleSendRules;
