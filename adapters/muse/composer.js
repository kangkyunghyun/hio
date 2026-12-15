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
  return { isLegacy: isLegacy, isTextArea: isTextArea, isComposer: isComposer, find: find, textAreaState: textAreaState, textAreaKnown: textAreaKnown };
})();
if (typeof module !== 'undefined') module.exports = MuseComposer;
