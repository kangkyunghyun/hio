// Muse input box finder (adapters/muse/composer.js) on made-up accessibility trees: roles, subroles, classes and
// flags only, no conversation content. Never touches Muse.
const C = require('../adapters/muse/composer.js');
let failed = 0;
function ok(x, m) { if (!x) { failed++; console.error('FAIL ' + m); } }

const io = {
  role: e => e.role || '',
  subrole: e => e.subrole || '',
  classes: e => e.classes || [],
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
ok(C.textAreaKnown('Ask Muse') && !C.textAreaKnown('') && !C.textAreaKnown(null), 'placeholder present');

if (failed) { console.error(failed + ' failed'); process.exit(1); }
console.log('muse composer finder: ok');
