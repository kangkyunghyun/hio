// Muse input box finder (adapters/muse/composer.js) on made-up accessibility trees: roles, subroles, classes and
// flags only, no conversation content. Never touches Muse.
const C = require('../adapters/muse/composer.js');
let failed = 0;
function ok(x, m) { if (!x) { failed++; console.error('FAIL ' + m); } }

const io = {
  role: e => e.role || '',
  subrole: e => e.subrole || '',
  classes: e => e.classes || [],
  enabled: e => e.enabled === true,
  editable: e => e.editable === true,
  valueSettable: e => e.valueSettable === true,
  children: e => e.children || []
};
const n = (role, extra, children) => Object.assign({ role, children: children || [] }, extra || {});
const log = kids => n('AXGroup', { subrole: 'AXApplicationLog' }, kids);
const TEXTAREA_CLASSES = ['text-text-primary', 'block', 'max-h-48', 'w-full', 'resize-none', 'bg-transparent', 'p-0',
  'text-[15px]', 'leading-[24px]', 'outline-none', 'placeholder:text-transparent', 'field-sizing-fixed', 'h-6',
  'min-h-6', 'overflow-hidden'];
// the text area as Muse shows it now: no AXEditable attribute at all, AXValue settable, no subrole or identifier
const textarea = extra => n('AXTextArea', Object.assign({ subrole: '', identifier: '', valueSettable: true, classes: TEXTAREA_CLASSES }, extra));
const legacyButton = () => n('AXButton', { classes: ['rounded-32', 'backdrop-blur-elevation-01', 'cursor-text'] });
// window > ... > web area > groups; the log and the box sit in different groups under the web area (depth 9 in Muse)
function win(boxes, logKids) {
  return n('AXWindow', { identifier: 'hatch-full' }, [
    n('AXGroup', {}, [n('AXGroup', {}, [n('AXScrollArea', {}, [
      n('AXWebArea', {}, [
        n('AXGroup', {}, [n('AXGroup', {}, [log(logKids || [])])]),
        n('AXGroup', {}, [n('AXGroup', {}, [n('AXGroup', {}, [n('AXGroup', {}, boxes)])])])
      ])
    ])])])
  ]);
}

// current Muse: one text area under the web area, outside the log
let hits = C.find(win([textarea()]), io);
ok(hits.length === 1 && hits[0].role === 'AXTextArea', 'current text area is found without AXEditable');
// AXEditable true alone also counts (another WebKit build)
ok(C.find(win([textarea({ valueSettable: false, editable: true })]), io).length === 1, 'AXEditable true counts');
// neither editable nor settable: not an input box
ok(C.find(win([textarea({ valueSettable: false })]), io).length === 0, 'read-only text area is not the box');
// the legacy button composer still works
hits = C.find(win([legacyButton()]), io);
ok(hits.length === 1 && hits[0].role === 'AXButton', 'legacy button composer is found');
ok(C.find(win([n('AXButton', { classes: ['rounded-32', 'cursor-text'] })]), io).length === 0, 'button missing a class is not the box');
// text areas inside the message log are never counted
ok(C.find(win([], [n('AXGroup', {}, [textarea()])]), io).length === 0, 'text area inside the log is skipped');
// text areas outside the web area are never counted
const outside = n('AXWindow', {}, [n('AXGroup', {}, [textarea()]), n('AXWebArea', {}, [])]);
ok(C.find(outside, io).length === 0, 'text area outside the web area is skipped');
// two candidates: find returns both, so status and preflight report not-unique and nothing is typed
ok(C.find(win([textarea(), textarea()]), io).length === 2, 'two text areas are both returned (not unique)');
ok(C.find(win([textarea(), legacyButton()]), io).length === 2, 'text area plus legacy button are both returned');
// isComposer, used on the focused element
ok(C.isComposer(textarea(), io) && C.isComposer(legacyButton(), io), 'isComposer on both shapes');
ok(!C.isComposer(n('AXButton'), io), 'a plain button is not the box');
// box state from the value length only
ok(C.textAreaState('') === 'empty' && C.textAreaState('x') === 'text', 'value state');
ok(C.textAreaState(null) === 'unknown' && C.textAreaState(undefined) === 'unknown', 'missing value is unknown');
// Both alternate references can point to the same unlisted chat.
const chat = win([]), secondChat = win([]);
const lookup = (listed, extra) => C.checkWindow(listed, () => extra,
  w => w.identifier === 'hatch-full', (a, b) => a === b);
const remote = lookup([], [chat, chat]);
ok(remote && remote.win === chat && !remote.listed, 'unlisted chat deduplicated');
ok(lookup([chat], [secondChat]).listed, 'listed chat takes precedence');
ok(!lookup([chat, secondChat], [chat]), 'ambiguous listed windows stay ambiguous');
ok(!lookup([], [chat, secondChat]), 'ambiguous alternate windows refused');
ok(!lookup([], [null, n('AXWindow')]), 'no matching window');

// Structural checks avoid reading any field content or button labels.
const structural = { role: io.role, subrole: io.subrole, children: io.children, enabled: io.enabled };
const area = n('AXTextArea', { enabled: true });
ok(C.checkInput(win([area], [textarea()]), structural)[0] === area, 'enabled web text area outside log');
ok(C.checkInput(win([textarea({ enabled: false })]), io).length === 0, 'disabled field refused');
ok(C.checkInput(win([area, area]), io).length === 2, 'ambiguous fields refused');
ok(C.checkInput(outside, io).length === 0, 'native field ignored');
ok(C.checkInput(win([legacyButton()]), io).length === 1, 'legacy setup still supported');
ok(C.find(win([area]), io).length === 0, 'send still needs writable field');
// other inputs: the page's text-field search returns the text-area box itself, which must not count (it did, so
// every send took the paste way and brought Muse to the front)
const box = textarea(), other = n('AXTextField');
const isBox = f => f === box;
ok(C.otherInputCount(0, [box], isBox) === 0, 'the box found by the text-field search is not another input');
ok(C.otherInputCount(0, [], isBox) === 0, 'no text fields: none');
ok(C.otherInputCount(0, [box, other], isBox) === 1, 'a real second text field still counts');
ok(C.otherInputCount(1, [box], isBox) === 1, 'a sheet still counts');
ok(C.otherInputCount(0, null, isBox) === 1, 'a page that could not be searched counts as one');
ok(C.otherInputCount(0, [textarea()], isBox) === 1, 'another text area (not the box) counts');
// focus: only the text area, only when it does not already have it; the legacy button is never focused
ok(C.needsFocus(true, false) && C.needsFocus(true, undefined), 'text area without focus gets it');
ok(!C.needsFocus(true, true), 'text area that has the focus is left alone');
ok(!C.needsFocus(false, false), 'the legacy button is never focused');
// after setting the focus: keys only when it is there; a focus that could not be set sends no key (paste instead)
ok(C.keysAfterFocus('kept') === '' && C.keysAfterFocus('set') === '' && C.keysAfterFocus('none') === '', 'focus there: keys');
ok(C.keysAfterFocus('not-set') === 'focus-not-set', 'focus not set: no keys, switch to paste');
ok(C.keysAfterFocus(undefined) === 'focus-not-set' && C.keysAfterFocus('') === 'focus-not-set', 'unknown focus: no keys');

if (failed) { console.error(failed + ' failed'); process.exit(1); }
console.log('muse composer finder: ok');
