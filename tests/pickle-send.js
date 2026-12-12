// Tests for adapters/pickle/send-rules.js: the last check before pressing Send (paste and accessibility paths), and
// when read shows Pickle's window.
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
// accessibility path: Pickle must stay behind; a box someone changed is left alone (input-changed comes first)
const x = { frontmost: false, mainShown: true, value: 'msg', message: 'msg', button: true, elapsed: 3, limit: 30, spare: 10 };
const ga = (o) => S.gateAx(Object.assign({}, x, o));
eq(ga({}), 'press', 'ax: all fine');
eq(ga({ frontmost: true }), 'frontmost', 'ax: Pickle came to the front');
eq(ga({ frontmost: undefined }), 'frontmost', 'ax: front state unknown');
eq(ga({ value: 'msg typed' }), 'input-changed', 'ax: box changed');
eq(ga({ value: 'msg typed', frontmost: true }), 'input-changed', 'ax: a changed box wins over the front');
eq(ga({ value: '' }), 'input-changed', 'ax: box emptied');
eq(ga({ message: '', value: '' }), 'input-changed', 'ax: empty message');
eq(ga({ mainShown: false }), 'main-chat-not-shown', 'ax: another conversation');
eq(ga({ button: false }), 'send-button-not-found', 'ax: no Send button');
eq(ga({ elapsed: 21 }), 'slow', 'ax: not enough time left');
eq(ga({ elapsed: NaN }), 'slow', 'ax: unknown time');

// showing the window: only while no reply has started, Pickle is behind, the window is not minimized, within the rules
const R = S.REFRESH;
const w = { code: 'waiting', minimized: false, frontmost: false, sinceSend: R.first, sinceLast: Infinity, count: 0 };
const rd = (o) => S.refreshDue(Object.assign({}, w, o));
eq(rd({}), 'refresh', 'refresh: first time');
eq(rd({ sinceSend: R.first - 1 }), 'too-soon', 'refresh: right after the send');
eq(rd({ sinceSend: NaN }), 'too-soon', 'refresh: unknown send time');
eq(rd({ count: 1, sinceLast: R.gap - 1, sinceSend: 999 }), 'too-soon', 'refresh: within the gap');
eq(rd({ count: 1, sinceLast: R.gap, sinceSend: 999 }), 'refresh', 'refresh: after the gap');
eq(rd({ count: R.max, sinceLast: 1e6, sinceSend: 1e6 }), 'max', 'refresh: at most max times');
eq(rd({ minimized: true }), 'minimized', 'refresh: never restore a window the user minimized');
eq(rd({ minimized: undefined }), 'minimized', 'refresh: unknown minimized state');
eq(rd({ frontmost: true }), 'frontmost', 'refresh: Pickle in front needs none');
eq(rd({ frontmost: true, minimized: true }), 'frontmost', 'refresh: front wins over minimized');
['partial', 'reply', 'waiting:main-chat-not-shown', 'error:no-window'].forEach((c) => eq(rd({ code: c }), 'not-waiting', 'refresh: not for ' + c));
eq(R.first >= 0 && R.gap > 0 && R.max >= 1, true, 'refresh: sane limits');
// never undo the user's minimize: read again right before hiding; mark only once hio's minimize took; restore a
// leftover only from a recent mark
eq(S.hideStep(false), 'hide', 'hide: shown right before');
eq(S.hideStep(true), 'leave', 'hide: the user minimized it between the decision and the hide');
eq(S.hideStep(undefined), 'leave', 'hide: unknown state is left alone');
eq(S.hiddenStep(true), 'mark', 'mark: hio\'s minimize took');
eq(S.hiddenStep(false), 'not-hidden', 'mark: it did not minimize, so no mark');
const W = S.RECOVER.within, t0 = 1000;
eq(S.recoverDue({ minimized: true, markAt: t0, now: t0 + 5 }), 'restore', 'recover: recent mark, still minimized');
eq(S.recoverDue({ minimized: true, markAt: t0, now: t0 + W }), 'restore', 'recover: at the limit');
eq(S.recoverDue({ minimized: true, markAt: t0, now: t0 + W + 1 }), 'stale', 'recover: old mark (hio stopped, then the user may have minimized it)');
eq(S.recoverDue({ minimized: true, markAt: t0, now: t0 - 1 }), 'stale', 'recover: mark from the future');
eq(S.recoverDue({ minimized: true, markAt: 0, now: t0 }), 'stale', 'recover: no time in the mark');
eq(S.recoverDue({ minimized: true, markAt: undefined, now: t0 }), 'stale', 'recover: an older record without a time');
eq(S.recoverDue({ minimized: true, markAt: NaN, now: t0 }), 'stale', 'recover: unreadable time');
eq(S.recoverDue({ minimized: false, markAt: t0, now: t0 + 5 }), 'drop', 'recover: the window is shown again');
eq(S.recoverDue({ minimized: undefined, markAt: t0, now: t0 + 5 }), 'drop', 'recover: unknown state is never restored');
eq(W > 15 && W <= 60, true, 'recover: a limit of some tens of seconds');
console.log('pickle send rules: ' + pass + ' checks passed');
