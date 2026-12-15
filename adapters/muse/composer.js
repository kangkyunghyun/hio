// hio's Muse adapter: which accessibility element is Muse's input box. Plain JavaScript with no app access, so
// muse.js (osascript) and tests/muse-composer.js (node, on made-up trees) run the same rules. `io` reads one
// element: role, subrole, classes (array), editable (AXEditable is true), valueSettable (AXValue can be set),
// children (array).
//
// Two shapes of the box:
// - legacy: an AXButton with the classes rounded-32, backdrop-blur-elevation-01, cursor-text (the box and its
//   buttons in one element, nothing inside).
// - current: an AXTextArea inside the web area. Muse's text area does not report AXEditable at all, so an editable
//   value (AXValue settable) counts as well.
// The message log (subrole AXApplicationLog) is never searched.
var MuseComposer = (function () {
  function isLegacy(e, io) {
    if (io.role(e) !== 'AXButton') return false;
    var c = io.classes(e);
    return c.indexOf('rounded-32') >= 0 && c.indexOf('backdrop-blur-elevation-01') >= 0 && c.indexOf('cursor-text') >= 0;
  }
  function isTextArea(e, io) {
    return io.role(e) === 'AXTextArea' && (io.editable(e) === true || io.valueSettable(e) === true);
  }
  function isComposer(e, io) { return isLegacy(e, io) || isTextArea(e, io); }
  // every input box in the window outside the message log; text areas count only inside the web area
  function find(win, io) {
    var hits = [];
    (function walk(e, d, underWeb) {
      if (d > 25) return;
      if (io.subrole(e) === 'AXApplicationLog') return;
      if (isLegacy(e, io) || (underWeb && isTextArea(e, io))) { hits.push(e); return; }
      var next = underWeb || io.role(e) === 'AXWebArea';
      io.children(e).forEach(function (k) { walk(k, d + 1, next); });
    })(win, 0, false);
    return hits;
  }
  // the text area's state from its value's length only (the text itself is never kept or printed)
  function textAreaState(value) {
    if (typeof value !== 'string') return 'unknown';
    return value.length ? 'text' : 'empty';
  }
  function textAreaKnown(placeholder) { return typeof placeholder === 'string' && placeholder.length > 0; }
  // how many places other than the input box typed text could land in: sheets, plus the page's text fields that are
  // not the box itself (the current box is a text area, so the page's text-field search returns it too). fields is
  // null when the page could not be searched: counted as one, so the key path is not used.
  function otherInputCount(sheets, fields, isBox) {
    if (fields === null) return sheets + 1;
    return sheets + fields.filter(function (f) { return !isBox(f); }).length;
  }
  // whether send gives the text area the focus inside Muse (AXFocused) before the key path: only for the text area,
  // only when it does not report the focus already. The legacy button is never focused (pressing it opens a picker).
  function needsFocus(textArea, focused) { return textArea === true && focused !== true; }
  // after focusBox: the key path may run only when the text area has the focus ('kept', 'set') or is the legacy box
  // ('none', whose focus the key path proves from the caret). 'not-set' or anything else -> 'focus-not-set': no key is
  // sent and send switches to paste.
  function keysAfterFocus(focus) { return focus === 'kept' || focus === 'set' || focus === 'none' ? '' : 'focus-not-set'; }
  return { otherInputCount: otherInputCount, needsFocus: needsFocus, keysAfterFocus: keysAfterFocus, isLegacy: isLegacy, isTextArea: isTextArea, isComposer: isComposer, find: find, textAreaState: textAreaState, textAreaKnown: textAreaKnown };
})();
if (typeof module !== 'undefined') module.exports = MuseComposer;
