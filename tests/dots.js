// Run the JXA logic against fake Accessibility elements only.
const assert = require('assert');
const vm = require('vm');
const ctx = { ObjC: { import() {}, unwrap: x => x.value === undefined ? x : x.value }, delay() {} };
vm.runInNewContext(require('fs').readFileSync('adapters/dots/dots.js', 'utf8'), ctx);
const user = {user:true, text:() => '[hio request t-1]\nrequest'};
const dot = text => ({dot:true, text:() => text});
const answer = '[result:t-1]\nok\n[end:t-1]';
const reply = dot(answer);
const check = (rows, expected) => assert.strictEqual(ctx.pick(rows, 't-1'), expected);
const old = {dot:true, text() { throw Error('read old reply'); }};
check([old, user, reply], 'reply\n' + answer);
check([old, reply], 'waiting');
check([user, dot(answer.replace('result','failed'))], 'reply\n' + answer.replace('result','failed'));
check([user, user, reply], 'error:duplicate');
check([user, reply, reply], 'error:duplicate');
check([user, dot(answer + '\nprivate')], 'error:trailing');
check([user, dot('[result:t-1]\nsecret')], 'partial');
check([user, {text:() => 'private'}, reply], 'error:interrupted');
check([user, dot(answer.replace(/t-1/g, 't-2'))], 'waiting');

const send = {role:'AXButton', label:'Send', cls:'size-token-button-composer', AXEnabled:true};
const box = {role:'AXTextArea', cls:'ProseMirror', AXEnabled:true, AXFocused:true, AXValue:'request'};
const profile = {role:'AXButton', label:'내 dot의 프로필 열기'};
const main = {AXSubrole:'AXLandmarkMain', kids:[profile, box, send]};
box.AXParent = main;
const win = {label:'Dot', AXMinimized:{value:false}, kids:[main]};
const app = {AXWindows:[win]};
let keys = 0;
Object.assign(ctx, {
  role:e => e.role, children:e => e.kids || [], label:e => e.label,
  str:(e,k) => e[k], bool:(e,k) => !!e[k], attr:(e,k) => e[k],
  arr:(e,k) => e[k] || [], hasClass:(e,c) => e.cls === c,
  settable:() => true, same:(a,b) => a === b, front:() => !!app.front,
  $:{CGEventSourceCreate(){}, CGEventCreateKeyboardEvent(){}, CGEventSetFlags(){},
    CGEventPostToPid(pid) { assert.strictEqual(pid, 42); keys++; }}
});
const submit = () => ctx.submit(app, 42, {box}, 'request');
for (const [obj,key,value] of [
  [win,'label','Codex'], [win,'AXMinimized',true], [app,'AXWindows',[win,win]],
  [profile,'label','ChatGPT'], [main,'kids',[profile,box,send,send]],
  [box,'AXFocused',false], [box,'AXValue','draft'], [send,'AXEnabled',false],
  [app,'front',true], [send,'label','Approve']
]) {
  const before = obj[key];
  obj[key] = value;
  assert.throws(submit);
  obj[key] = before;
}
assert.strictEqual(keys, 0);
submit();
assert.strictEqual(keys, 2);
console.log('dots: gates, send and reply checks passed');

// Drive the complete send path, including the exact-content guard and
// marker ordering. No application or keyboard is involved.
let marker, typed, pressed;
const editor = {box, send};
const api = Object.assign(value => value !== "pressing" ? value : ({
  writeToFileAtomicallyEncodingError() { marker = value; return true; }
}), ctx.$, {
  AXUIElementSetAttributeValue(target, attribute, text) {
    assert.strictEqual(target, box);
    typed = text;
    box.AXValue = text;
    send.AXEnabled = !!text;
    box.kids = text ? [] : [{cls:'placeholder'}];
    return 0;
  },
  CGEventPostToPid(pid) {
    assert.strictEqual(pid, 42);
    assert.strictEqual(marker, 'pressing');
    pressed++;
    api.AXUIElementSetAttributeValue(box, null, '');
  }
});
Object.assign(ctx, {$:api, readFile:() => 'request\n', attr:(e,k) =>
  k === 'AXEnabled' ? {value:e[k]} : e[k]});
function handoff() {
  marker = typed = undefined;
  pressed = 0;
  return ctx.send(app, 42, editor, 'file', 'marker', Date.now() + 5000);
}
assert.strictEqual(handoff(), 'error:draft');
assert.strictEqual(typed, undefined);
api.AXUIElementSetAttributeValue(box, null, '');
assert.strictEqual(handoff(), 'sent');
assert.strictEqual(pressed, 2);
ctx.delay = () => { box.AXValue = 'edited'; };
assert.strictEqual(handoff(), 'uncertain:input');
assert.strictEqual(box.AXValue, 'edited');
assert.strictEqual(pressed, 0);
console.log('dots: complete send and changed draft checks passed');
