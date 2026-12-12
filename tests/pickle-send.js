// Tests for adapters/pickle/send-rules.js: the last check before pressing Send.
// Pure functions under node; never touches Pickle.
'use strict';
const S = require('../adapters/pickle/send-rules.js');
let pass = 0;
function fail(m) { console.error('FAIL: ' + m); process.exit(1); }
function eq(got, want, what) { if (got !== want) fail(what + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want)); pass++; }
const k = { frontmost: true, focusInBox: true, mainShown: true, value: 'msg', message: 'msg', button: true, idle: 0.6, sincePaste: 0.55, elapsed: 3, limit: 30, spare: 10 };
const gk = (o) => S.gateKeys(Object.assign({}, k, o));
eq(gk({}), 'press', 'keys: all fine');
eq(gk({ idle: 0.1 }), 'user-active', 'keys: input after the paste');
eq(gk({ idle: NaN }), 'user-active', 'keys: unknown idle');
eq(gk({ idle: 0.1, frontmost: false }), 'user-active', 'keys: input wins');
eq(gk({ frontmost: false }), 'input-changed', 'keys: Pickle left the front');
eq(gk({ focusInBox: false }), 'input-changed', 'keys: focus left the box');
eq(gk({ mainShown: false }), 'main-chat-not-shown', 'keys: another conversation');
eq(gk({ value: 'msgX' }), 'input-changed', 'keys: box changed');
eq(gk({ elapsed: 25 }), 'slow', 'keys: not enough time left');
eq(gk({ button: false }), 'send-button-not-found', 'keys: the Send button changed or went away');
eq(gk({ button: undefined }), 'send-button-not-found', 'keys: button state unknown');
eq(gk({ button: false, value: 'other' }), 'input-changed', 'keys: a changed box wins over the button');
console.log('pickle send rules: ' + pass + ' checks passed');
