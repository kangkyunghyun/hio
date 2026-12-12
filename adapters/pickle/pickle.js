// hio's Pickle adapter, the part that talks to the app. JavaScript for Automation; run by adapter.sh:
//   osascript -l JavaScript pickle.js status    <bundle id>
//   osascript -l JavaScript pickle.js preflight <bundle id>
//   osascript -l JavaScript pickle.js send      <bundle id> <message file> <press marker file> <seconds allowed>
//                                               <folder of send-rules.js> <real|dry> <ax|paste> [state file]
//   osascript -l JavaScript pickle.js read      <bundle id> <tag> <folder of reply.js> [state file]
//   osascript -l JavaScript pickle.js trusted
//
// Pickle has no conversation hio could have to itself, so this works on the user's main chat ("기본 채팅"), and
// adapter.sh refuses to run it unless the user turned that on.
// - Sending (ax, the default): the message is set as the input box's value through Accessibility and the Send button
//   next to the box is pressed. Pickle is not brought to the front, and the keyboard, the pointer, and the clipboard
//   are not used. It starts only when Pickle is not frontmost, the main chat is shown, and the box is empty; it
//   presses Send only after a last check (send-rules.js gateAx). Nothing inside the message list is ever pressed.
// - Sending (paste, HIO_PICKLE_SEND=paste): brings Pickle to the front for about two seconds, clicks the input box,
//   pastes the message, and presses Send; then puts back the front app, the pointer, and the clipboard (gateKeys).
// - Reading looks at the rows of the message list. Only the user row carrying this attempt's request line and the
//   rows after it are looked at (reply.js); no text of another row is ever printed.
// - Showing the window (ax sends only): Pickle does not bring in replies while its window is covered and it is not the
//   frontmost app (measured: the reply was there at once when the window was shown). So while a reply is still
//   missing, read minimizes Pickle's window and restores it, which shows it on top of other windows without making
//   Pickle the frontmost app, at most as often as send-rules.js refreshDue allows. A window the user minimized is
//   never restored.
//
// Output: one result line (see docs/adapters.md), then key=value lines for the record.

ObjC.import('AppKit');
ObjC.import('ApplicationServices');
ObjC.import('CoreGraphics');

var LABELS = {
  main: ['기본 채팅', 'Main chat'],
  input: ['메시지 보내기', 'Send a message', 'Message'],
  send: ['보내기', 'Send']
};

function attr(e, n) {
  var r = Ref();
  return $.AXUIElementCopyAttributeValue(e, $(n), r) === 0 ? ObjC.castRefToObject(r[0]) : null;
}
function str(e, n) {
  try { var v = attr(e, n); if (!v) return ''; var o = ObjC.unwrap(v); return typeof o === 'string' ? o : ''; } catch (x) { return ''; }
}
function arr(e, n) {
  var a = attr(e, n), out = [];
  if (!a || !a.count) return out;
  for (var i = 0; i < a.count; i++) out.push(a.objectAtIndex(i));
  return out;
}
function num(e, n, key) {
  var v = attr(e, n);
  if (!v) return null;
  var m = new RegExp(key + ':(-?[0-9.]+)').exec(ObjC.unwrap(v.description));
  return m ? parseFloat(m[1]) : null;
}
function bool(e, n) { var v = attr(e, n); try { return v ? ObjC.unwrap(v) === true : false; } catch (x) { return false; } }
function settable(e, n) { try { var r = Ref(); return $.AXUIElementIsAttributeSettable(e, $(n), r) === 0 && r[0] === true; } catch (x) { return false; } }
function same(a, b) { return !!a && !!b && $.CFEqual(a, b); }
function label(e) { return str(e, 'AXDescription') || str(e, 'AXTitle'); }
function now() { return Date.now() / 1000; }
function waitFor(fn, seconds) {
  var end = now() + seconds;
  while (now() < end) { if (fn()) return true; delay(0.1); }
  return fn();
}
function readFile(path) {
  var s = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
  return s && !s.isNil() ? ObjC.unwrap(s) : null;
}
function writeFile(path, text) { $(text).writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null); }

function pickleApp(id) {
  var apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(id);
  if (!apps || apps.count === 0) return null;
  return { ax: $.AXUIElementCreateApplication(apps.objectAtIndex(0).processIdentifier) };
}

// The parts of the window hio uses, found outside the message list (the list is never searched for controls):
// the main chat button in the sidebar, the input box, the Send button, and the message list.
function parts(win) {
  var p = { mains: [], inputs: [], sends: [], table: null };
  (function walk(e, d) {
    if (d > 12) return;
    var r = str(e, 'AXRole'), s = str(e, 'AXSubrole');
    if (r === 'AXTable') { if (!p.table) p.table = e; return; }
    if (r === 'AXScrollBar' || s === 'AXOpaqueProviderList') return;
    if (r === 'AXButton') {
      var l = label(e);
      if (LABELS.main.indexOf(l) >= 0) p.mains.push(e);
      if (LABELS.send.indexOf(l) >= 0) p.sends.push(e);
      return;
    }
    if (r === 'AXTextArea' && settable(e, 'AXValue')) { p.inputs.push(e); return; }
    arr(e, 'AXChildren').forEach(function (k) { walk(k, d + 1); });
  })(win, 0);
  return p;
}
function findWindow(app) {
  var ws = arr(app.ax, 'AXWindows').filter(function (w) { return str(w, 'AXSubrole') === 'AXStandardWindow'; });
  for (var i = 0; i < ws.length; i++) { var p = parts(ws[i]); if (p.inputs.length && p.table) return { win: ws[i], parts: p }; }
  return null;
}
// the one minimized window, when no window is shown (a minimized window shows nothing inside it to Accessibility)
function minimizedWindow(app) {
  var ws = arr(app.ax, 'AXWindows').filter(function (w) { return bool(w, 'AXMinimized'); });
  return ws.length === 1 ? ws[0] : null;
}
// the one input box: the only settable text area outside the list, with a known label when there are several
function inputBox(p) {
  if (p.inputs.length === 1) return p.inputs[0];
  var known = p.inputs.filter(function (e) { return LABELS.input.indexOf(str(e, 'AXDescription')) >= 0; });
  return known.length === 1 ? known[0] : null;
}
function mainShown(p) { return p.mains.length === 1 && bool(p.mains[0], 'AXSelected'); }
// the one Send button that sits next to the input box (same parent as the box's scroll area)
function sendButton(p, box) {
  var holder = attr(attr(box, 'AXParent'), 'AXParent');
  var near = p.sends.filter(function (b) { return same(attr(b, 'AXParent'), holder); });
  return near.length === 1 ? near[0] : null;
}

// ---- status, preflight ----

function check(id) {   // -> {err} or {app, win, p, box}
  if (!$.AXIsProcessTrusted()) return { err: 'error:accessibility' };
  var app = pickleApp(id);
  if (!app) return { err: 'error:app-not-running' };
  var w = findWindow(app);
  if (!w) return minimizedWindow(app) ? { err: 'error:window-minimized' } : { err: 'error:no-window' };
  var box = inputBox(w.parts);
  if (!box) return { err: w.parts.inputs.length ? 'error:input-not-unique' : 'error:input-not-found' };
  if (w.parts.mains.length !== 1) return { err: 'error:main-chat-not-found' };
  if (!mainShown(w.parts)) return { err: 'error:main-chat-not-shown' };
  return { app: app, win: w.win, p: w.parts, box: box };
}

function status(id) {
  var c = check(id);
  if (c.err) return c.err;
  return ['ready', 'frontmost=' + (bool(c.app.ax, 'AXFrontmost') ? 'yes' : 'no'), 'input=' + (str(c.box, 'AXValue') === '' ? 'empty' : 'text')].join('\n');
}

function preflight(id) {
  var out = [];
  var url = $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier(id);
  if (!url || url.isNil()) return 'fail installed';
  out.push('ok installed');
  var app = pickleApp(id);
  if (!app) { out.push('fail running'); return out.join('\n'); }
  out.push('ok running');
  if (!$.AXIsProcessTrusted()) { out.push('fail accessibility'); return out.join('\n'); }
  out.push('ok accessibility');
  var w = findWindow(app);
  if (!w) { out.push(minimizedWindow(app) ? 'fail window minimized' : 'fail window'); return out.join('\n'); }
  out.push('ok window');
  if (w.parts.mains.length !== 1) { out.push('fail main-chat not-found'); return out.join('\n'); }
  if (!mainShown(w.parts)) { out.push('fail main-chat not-shown'); return out.join('\n'); }
  out.push('ok main-chat');
  if (!inputBox(w.parts)) { out.push('fail input'); return out.join('\n'); }
  out.push('ok input');
  out.push('ok messages');
  return out.join('\n');
}

// ---- send: Pickle in front, click, paste, Send button (the same safeguards as the Muse adapter) ----

var IDLE_BEFORE = 2.0;   // seconds without keyboard or mouse input before send takes the focus
function idle() { return $.CGEventSourceSecondsSinceLastEventType(1, 0xFFFFFFFF); }
function key(src, code, flags) {
  var d = $.CGEventCreateKeyboardEvent(src, code, true), u = $.CGEventCreateKeyboardEvent(src, code, false);
  if (flags) { $.CGEventSetFlags(d, flags); $.CGEventSetFlags(u, flags); }
  $.CGEventPost(0, d); $.CGEventPost(0, u);
}
function click(src, x, y) {
  var old = $.CGEventGetLocation($.CGEventCreate(null)), p = $.CGPointMake(x, y);
  $.CGEventPost(0, $.CGEventCreateMouseEvent(src, $.kCGEventMouseMoved, p, 0));
  delay(0.03);
  $.CGEventPost(0, $.CGEventCreateMouseEvent(src, $.kCGEventLeftMouseDown, p, 0));
  delay(0.03);
  $.CGEventPost(0, $.CGEventCreateMouseEvent(src, $.kCGEventLeftMouseUp, p, 0));
  delay(0.03);
  $.CGWarpMouseCursorPosition(old);
  $.CGAssociateMouseAndMouseCursorPosition(true);
}
// the clipboard's change count as a number (JXA hands it over as a string)
function changes(pb) { var n = Number(ObjC.unwrap(pb.changeCount)); return isFinite(n) ? n : null; }
// every item of the clipboard with every type and its bytes; missing counts the types whose data could not be read
function saveBoard(pb) {
  var before = changes(pb), items = [], missing = 0, its = pb.pasteboardItems;
  // readable: the item list itself was read (nil means it could not be; an empty list is an empty clipboard)
  var count = its && !its.isNil() ? Number(ObjC.unwrap(its.count)) : NaN, readable = isFinite(count) && count >= 0;
  for (var i = 0; i < (readable ? count : 0); i++) {
    var it = its.objectAtIndex(i), types = it.types, m = [];
    for (var j = 0; j < (types && !types.isNil() ? types.count : 0); j++) {
      var t = types.objectAtIndex(j), d = it.dataForType(t);
      if (d && !d.isNil()) m.push([t, d]); else missing++;
    }
    items.push(m);
  }
  return { items: items, missing: missing, readable: readable, before: before, after: changes(pb) };
}
function restoreBoard(pb, items) {
  pb.clearContents;
  if (!items.length) { var its = pb.pasteboardItems; return !!its && !its.isNil() && Number(ObjC.unwrap(its.count)) === 0; }
  var a = $.NSMutableArray.alloc.init;
  items.forEach(function (m) {
    var it = $.NSPasteboardItem.alloc.init;
    m.forEach(function (td) { it.setDataForType(td[1], td[0]); });
    a.addObject(it);
  });
  if (!pb.writeObjects(a)) return false;
  var b = saveBoard(pb), back = b.items;
  if (b.missing || back.length !== items.length) return false;
  for (var i = 0; i < items.length; i++) {
    if (back[i].length !== items[i].length) return false;
    for (var j = 0; j < items[i].length; j++) {
      if (!back[i][j][0].isEqualToString(items[i][j][0]) || !back[i][j][1].isEqualToData(items[i][j][1])) return false;
    }
  }
  return true;
}
function bringFront(bundleId) { $.NSTask.launchedTaskWithLaunchPathArguments('/usr/bin/open', $(['-b', bundleId])); }

// sendAx: the message is set as the box's value and the Send button next to the box is pressed, all through
// Accessibility, with Pickle where it is. Return is never used (in Pickle it does not send; it changes the text).
// window= records whether the window was minimized when the send started.
function sendAx(id, file, mark, limit, dir, dry) {
  var started = now();
  var rulesSrc = readFile(dir + '/send-rules.js');
  if (rulesSrc === null) return 'error:reader-missing';
  var S = eval(rulesSrc + '\n;PickleSendRules');
  var msg = readFile(file);
  if (msg === null || msg === '') return 'error:message-unreadable';
  var c = check(id);
  if (c.err) return c.err;
  if (bool(c.app.ax, 'AXFrontmost')) return 'busy:frontmost';
  if (str(c.box, 'AXValue') !== '') return 'error:input-not-empty';
  var spare = Math.min(10, limit / 2), pressed = false;
  var fields = ['window=' + (bool(c.win, 'AXMinimized') ? 'minimized' : 'shown')];
  var setValue = function (v) { return $.AXUIElementSetAttributeValue(c.box, $('AXValue'), $(v)) === 0; };
  var clear = function () {   // only while the box holds exactly the message
    if (str(c.box, 'AXValue') !== msg) return false;
    setValue('');
    return waitFor(function () { return str(c.box, 'AXValue') === ''; }, 2);
  };
  var steps = function () {
    if (!setValue(msg) || !waitFor(function () { return str(c.box, 'AXValue') === msg; }, 2)) {
      return clear() || str(c.box, 'AXValue') === '' ? 'error:input-not-set' : 'error:input-not-set-not-cleared';
    }
    // Pickle shows the Send button only once it has taken the new text, which can take a moment while it is behind
    var btn = null, mainBtn = null;
    waitFor(function () {
      var p = parts(c.win);
      btn = sendButton(p, c.box); mainBtn = p.mains.length === 1 ? p.mains[0] : null;
      return !!btn && bool(btn, 'AXEnabled');
    }, 3);
    if (!btn) return clear() ? 'error:send-button-not-found' : 'error:send-button-not-found-not-cleared';
    var holder = attr(attr(c.box, 'AXParent'), 'AXParent');
    // the press marker, then the last check, then the press, with nothing else in between
    writeFile(mark, 'pressing');
    var g = S.gateAx({
      frontmost: bool(c.app.ax, 'AXFrontmost'), mainShown: !!mainBtn && bool(mainBtn, 'AXSelected'),
      value: str(c.box, 'AXValue'), message: msg,
      button: same(attr(btn, 'AXParent'), holder) && LABELS.send.indexOf(label(btn)) >= 0 && bool(btn, 'AXEnabled'),
      elapsed: now() - started, limit: limit, spare: spare
    });
    if (g === 'press' && dry) { writeFile(mark, ''); return clear() ? 'error:dry-run' : 'error:dry-run-not-cleared'; }   // HIO_PICKLE_DRY_RUN
    if (g !== 'press') {
      writeFile(mark, '');
      if (g === 'input-changed') return 'error:input-changed';   // someone typed: the box is left alone
      if (g === 'frontmost') return clear() ? 'busy:frontmost' : 'error:frontmost-not-cleared';
      if (g === 'slow') return clear() ? 'busy:slow' : 'error:slow-not-cleared';
      if (g === 'main-chat-not-shown') return clear() ? 'error:main-chat-not-shown' : 'error:main-chat-not-shown-not-cleared';
      return clear() ? 'error:send-button-not-found' : 'error:send-button-not-found-not-cleared';
    }
    var pr = $.AXUIElementPerformAction(btn, $('AXPress'));
    pressed = true;
    if (pr !== 0) return 'uncertain:press-failed';
    if (waitFor(function () { return str(c.box, 'AXValue') === ''; }, 6)) { fields.push('by=input-cleared'); return 'sent'; }
    return 'uncertain:input-not-cleared';
  };
  var result;
  try { result = steps(); } catch (e) { result = pressed ? 'uncertain:script-error' : 'error:script-error'; }
  return [result].concat(fields).join('\n');
}

// sendKeys: the message goes in through real input (a click into the box and a paste), with Pickle brought to the
// front; then the Send button next to the box is pressed (Return does not send in Pickle: it changes the text
// instead). Clipboard rules are shared with the Muse adapter (adapters/muse/send-rules.js: usableBoard, pasteAllowed,
// restoreAction, finish).
function sendKeys(id, file, mark, limit, dir, dry) {
  var started = now();
  var rulesSrc = readFile(dir + '/send-rules.js'), clipSrc = readFile(dir + '/../muse/send-rules.js');
  if (rulesSrc === null || clipSrc === null) return 'error:reader-missing';
  var S = eval(rulesSrc + '\n;PickleSendRules'), C = eval(clipSrc + '\n;MuseSendRules');
  var msg = readFile(file);
  if (msg === null || msg === '') return 'error:message-unreadable';
  var c = check(id);
  if (c.err) return c.err;
  if (bool(c.app.ax, 'AXFrontmost')) return 'busy:frontmost';
  if (str(c.box, 'AXValue') !== '') return 'error:input-not-empty';
  if (idle() < IDLE_BEFORE) return 'busy:user-active';
  var spare = Math.min(10, limit / 2);
  var pb = $.NSPasteboard.generalPasteboard, snapshot = saveBoard(pb), saved = snapshot.items, touched = false, ours = null;
  if (snapshot.before !== snapshot.after) return 'error:clipboard-changed';
  if (!C.usableBoard(snapshot)) return 'error:clipboard-unsaveable';
  var ws = $.NSWorkspace.sharedWorkspace, prev = ws.frontmostApplication;
  var prevId = prev && !prev.isNil() ? ObjC.unwrap(prev.bundleIdentifier) : '';
  var prevAx = prev && !prev.isNil() ? $.AXUIElementCreateApplication(prev.processIdentifier) : null;
  var src = $.CGEventSourceCreate(1), lastEvent = 0, tookFocus = 0, pressed = false, fields = [], result = 'error:unexpected';
  var userMoved = function () { return idle() + 0.05 < now() - lastEvent; };
  var focusInBox = function () { var f = attr(c.app.ax, 'AXFocusedUIElement'); return !!f && same(f, c.box); };
  var clear = function () {   // only while the focus is in the box and it holds exactly the message: select all, delete
    if (!bool(c.app.ax, 'AXFrontmost') || !focusInBox() || str(c.box, 'AXValue') !== msg) return false;
    key(src, 0, $.kCGEventFlagMaskCommand); delay(0.05); key(src, 51);
    return waitFor(function () { return str(c.box, 'AXValue') === ''; }, 2);
  };
  var steps = function () {
    tookFocus = now();
    bringFront(id);
    if (!waitFor(function () { return bool(c.app.ax, 'AXFrontmost'); }, 2)) return 'error:activate-failed';
    delay(0.15);
    if (!mainShown(parts(c.win))) return 'error:main-chat-not-shown';
    if (str(c.box, 'AXValue') !== '') return 'error:input-not-empty';
    var x = num(c.box, 'AXPosition', 'x'), y = num(c.box, 'AXPosition', 'y'), w = num(c.box, 'AXSize', 'w'), h = num(c.box, 'AXSize', 'h');
    if ([x, y, w, h].some(function (v) { return v === null; }) || w < 40 || h < 10) return 'error:input-not-found';
    click(src, x + w / 2, y + h / 2); lastEvent = now();
    delay(0.3);
    if (!waitFor(focusInBox, 1)) return 'error:focus-not-input';
    if (userMoved()) return 'busy:user-active';   // nothing typed yet
    touched = true;   // from here on, any way out puts the clipboard back
    pb.clearContents;
    if (!pb.setStringForType($(msg), $.NSPasteboardTypeString)) return 'error:clipboard-write-failed';
    ours = changes(pb);
    if (!C.pasteAllowed(ours, changes(pb))) return 'error:clipboard-changed';
    key(src, 9, $.kCGEventFlagMaskCommand); lastEvent = now();
    if (!waitFor(function () { return str(c.box, 'AXValue') === msg; }, 2)) return clear() ? 'error:paste-failed' : 'error:paste-failed-not-cleared';
    // Find everything the last check needs first (the tree walk takes time), so that only quick reads of these same
    // elements stand between that check and the press. Send is the button next to the box: in Pickle, Return does
    // not send (it changes the text instead).
    var p3 = parts(c.win), btn = sendButton(p3, c.box), mainBtn = p3.mains.length === 1 ? p3.mains[0] : null;
    if (!btn) return clear() ? 'error:send-button-not-found' : 'error:send-button-not-found-not-cleared';
    var holder = attr(attr(c.box, 'AXParent'), 'AXParent');
    // the press marker, then the last check, then the press, with nothing else in between
    writeFile(mark, 'pressing');
    var g = S.gateKeys({
      frontmost: bool(c.app.ax, 'AXFrontmost'), focusInBox: focusInBox(), mainShown: !!mainBtn && bool(mainBtn, 'AXSelected'),
      value: str(c.box, 'AXValue'), message: msg,
      button: same(attr(btn, 'AXParent'), holder) && LABELS.send.indexOf(label(btn)) >= 0 && bool(btn, 'AXEnabled'),
      elapsed: now() - started, limit: limit, spare: spare, sincePaste: now() - lastEvent, idle: idle()
    });
    if (g === 'press' && dry) { writeFile(mark, ''); return clear() ? 'error:dry-run' : 'error:dry-run-not-cleared'; }   // HIO_PICKLE_DRY_RUN
    if (g === 'press') {
      var pr = $.AXUIElementPerformAction(btn, $('AXPress'));
      pressed = true;
      if (pr !== 0) return 'uncertain:press-failed';
    } else {
      writeFile(mark, '');
      if (g === 'user-active') return clear() ? 'busy:user-active' : 'error:user-active-not-cleared';
      if (g === 'slow') return clear() ? 'busy:slow' : 'error:slow-not-cleared';
      if (g === 'main-chat-not-shown') return clear() ? 'error:main-chat-not-shown' : 'error:main-chat-not-shown-not-cleared';
      if (g === 'send-button-not-found') return clear() ? 'error:send-button-not-found' : 'error:send-button-not-found-not-cleared';
      return 'error:input-changed';
    }
    if (waitFor(function () { return str(c.box, 'AXValue') === ''; }, 6)) { fields.push('by=input-cleared'); return 'sent'; }
    return 'uncertain:input-not-cleared';
  };
  var clipboard = 'not-used', front = 'not-needed';
  try { result = steps(); } catch (e) { result = pressed ? 'uncertain:script-error' : 'error:script-error'; }
  try {
    var act = C.restoreAction(touched, ours, changes(pb));
    if (act === 'restore') clipboard = restoreBoard(pb, saved) ? 'restored' : 'not-restored';
    else if (act === 'keep-newer') clipboard = 'newer-kept';
  } catch (e) { if (touched) clipboard = 'not-restored'; }
  if (tookFocus && prevId && prevId !== id) {
    try {
      bringFront(prevId);
      front = waitFor(function () { return prevAx ? bool(prevAx, 'AXFrontmost') : false; }, 2) ? 'restored' : 'not-restored';
    } catch (e) { front = 'not-restored'; }
  }
  return C.finish({ result: result, pressed: pressed, clipboard: clipboard, front: front, extra: fields,
    focusMs: tookFocus ? (now() - tookFocus) * 1000 : null });
}

// ---- read ----

function param(e, n, p) {
  var r = Ref();
  return $.AXUIElementCopyParameterizedAttributeValue(e, $(n), p, r) === 0 ? ObjC.castRefToObject(r[0]) : null;
}
// the text areas of a row's bubble, in order (a reply can be drawn as several: text, a table, more text)
function areasOf(top) {
  var out = [];
  (function walk(e, d) {
    if (d > 10) return;
    if (str(e, 'AXRole') === 'AXTextArea') { out.push(e); return; }
    arr(e, 'AXChildren').forEach(function (k) { walk(k, d + 1); });
  })(top, 0);
  return out;
}
// one row of the message list -> {speaker, text}. A row Pickle draws (on screen) holds a bubble with text areas;
// the bubble's side tells who wrote it. A row off screen is one text (identifier ChatRowView) without a side.
function row(r) {
  var cell = arr(r, 'AXChildren')[0];
  var top = cell ? arr(cell, 'AXChildren')[0] : null;
  if (!top) return { speaker: 'other', text: '' };
  if (str(top, 'AXRole') === 'AXStaticText' && str(top, 'AXIdentifier') === 'ChatRowView') return { speaker: 'unknown', text: str(top, 'AXValue') };
  var areas = areasOf(top);
  if (!areas.length) return { speaker: 'other', text: '' };
  var bubble = attr(areas[0], 'AXParent');
  var hx = num(top, 'AXPosition', 'x'), hw = num(top, 'AXSize', 'w'), bx = num(bubble, 'AXPosition', 'x'), bw = num(bubble, 'AXSize', 'w');
  var speaker = 'unknown';
  if ([hx, hw, bx, bw].every(function (v) { return v !== null; })) {
    var left = bx - hx, right = (hx + hw) - (bx + bw);
    if (right + 40 < left) speaker = 'user';
    else if (left + 40 < right) speaker = 'pickle';
  }
  return { speaker: speaker, text: areas.map(function (a) { return str(a, 'AXValue'); }).join('\n'), el: top };
}
// the styled content of one row's text areas, for reply.js renderRow: font runs and links of each text area, and the
// cells of a table (a text area inside a scroll area, one cell per line) with the top of each cell's line
function styled(top) {
  return areasOf(top).map(function (a) {
    var v = str(a, 'AXValue');
    if (str(attr(a, 'AXParent'), 'AXRole') === 'AXScrollArea') {
      var cells = [], s = 0;
      v.split('\n').forEach(function (line) {
        var rg = param(a, 'AXRangeForIndex', $(s)), b = rg ? param(a, 'AXBoundsForRange', rg) : null;
        var m = b ? /y:(-?[0-9.]+)/.exec(ObjC.unwrap(b.description)) : null;
        cells.push({ t: line, y: m ? Math.round(parseFloat(m[1])) : s });
        s += line.length + 1;
      });
      return { kind: 'table', cells: cells };
    }
    var runs = [], idx = 0, guard = 0;
    while (idx < v.length && guard++ < 2000) {
      var rg = param(a, 'AXStyleRangeForIndex', $(idx));
      var m = rg ? /location:(\d+) length:(\d+)/.exec(ObjC.unwrap(rg.description)) : null;
      if (!m || +m[2] === 0) { runs.push({ t: v.slice(idx), font: '', size: 0 }); break; }
      var loc = +m[1], len = +m[2], font = '', size = 0;
      var as = param(a, 'AXAttributedStringForRange', rg);
      if (as) {
        var f = as.attributesAtIndexEffectiveRange(0, null).objectForKey('AXFont');
        if (f && !f.isNil()) {
          var fn = f.objectForKey('AXFontName'), fs = f.objectForKey('AXFontSize');
          font = fn && !fn.isNil() ? ObjC.unwrap(fn) : ''; size = fs && !fs.isNil() ? Number(ObjC.unwrap(fs)) : 0;
        }
      }
      if (loc > idx) runs.push({ t: v.slice(idx, loc), font: '', size: 0 });
      runs.push({ t: v.substr(loc, len), font: font, size: size });
      idx = loc + len;
    }
    var links = arr(a, 'AXChildren').filter(function (l) { return str(l, 'AXRole') === 'AXLink'; }).map(function (l) {
      var u = attr(l, 'AXURL'); return { t: str(l, 'AXTitle'), u: u ? ObjC.unwrap(u.absoluteString) : '' };
    });
    return { kind: 'text', runs: runs, links: links };
  });
}

function readOnce(id, tag, R) {
  var c = check(id);
  if (c.err === 'error:main-chat-not-shown') return 'waiting:main-chat-not-shown';
  if (c.err === 'error:window-minimized') return 'waiting:window-minimized';   // hio does not restore it
  if (c.err) return c.err;
  var rows = arr(c.p.table, 'AXRows').map(row);
  var st = R.findStart(rows, tag);
  if (st.code !== 'found') { rows = null; return st.code === 'waiting' ? 'waiting' : 'error:' + st.code; }
  var after = rows.slice(st.index + 1), r = R.selectReply(after, tag);
  if (r.code === 'reply' && after[r.at] && after[r.at].el) {
    // the reply row is on screen: rebuild its Markdown from the fonts, links, and table it is drawn with
    var md = R.selectReply([{ speaker: 'pickle', text: R.renderRow(styled(after[r.at].el)) }], tag);
    if (md.code === 'reply') { r.text = md.text; r.fields.source = 'drawn'; } else r.fields.source = 'plain';
  } else if (r.code === 'reply') r.fields.source = 'plain';
  rows = null; after = null;
  var f = r.fields || {};
  var fieldText = Object.keys(f).map(function (k) { return '\t' + k + '=' + f[k]; }).join('');
  if (r.code === 'reply') return 'reply' + fieldText + '\n' + r.text;
  if (r.code === 'waiting' || r.code === 'partial') return r.code;
  return 'error:' + r.code + fieldText;
}

// ---- the state of one request between reads (ax sends only): when it was sent, how its window was, the refreshes ----

function loadState(path) {
  if (!path) return null;
  var s = readFile(path);
  if (s === null) return null;
  try { var o = JSON.parse(s); return o && typeof o === 'object' ? o : null; } catch (e) { return null; }
}
function saveState(path, o) { if (path) writeFile(path, JSON.stringify(o)); }
function dropState(path) { if (path) $.NSFileManager.defaultManager.removeItemAtPathError(path, null); }
// the first line of an answer with one more tab-separated field
function withField(res, field) { var i = res.indexOf('\n'); return i < 0 ? res + '\t' + field : res.slice(0, i) + '\t' + field + res.slice(i); }

// restore a minimized window -> true when it reads back shown (tried twice)
function unhide(win) {
  var back = function () {
    $.AXUIElementSetAttributeValue(win, $('AXMinimized'), $(false));
    return waitFor(function () { return !bool(win, 'AXMinimized'); }, 3);
  };
  return back() || back();
}
// minimize Pickle's window and restore it: it shows on top of other windows without Pickle becoming the frontmost
// app. If Pickle does become frontmost, the app that was in front is put back. A window that is minimized right before
// hio would hide it is the user's and is left alone (S.hideStep). mark() is called only once the window reads back
// minimized after hio set it (S.hiddenStep), and unmark() right after it is restored.
// -> 'shown', 'leave' (minimized by someone else: not touched), 'not-hidden' (it did not minimize), 'not-restored'
function showWindow(id, app, win, S, mark, unmark) {
  var prev = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  var prevId = prev && !prev.isNil() ? ObjC.unwrap(prev.bundleIdentifier) : '';
  if (S.hideStep(bool(win, 'AXMinimized')) !== 'hide') return 'leave';
  $.AXUIElementSetAttributeValue(win, $('AXMinimized'), $(true));
  if (S.hiddenStep(waitFor(function () { return bool(win, 'AXMinimized'); }, 2)) !== 'mark') return 'not-hidden';
  mark();
  var ok = unhide(win);
  if (ok) unmark();
  if (bool(app.ax, 'AXFrontmost') && prevId && prevId !== id) { try { bringFront(prevId); } catch (e) { } }
  return ok ? 'shown' : 'not-restored';
}

// read: one read; while the reply of an ax send is still missing, show the window when send-rules.js refreshDue says
// so, then read again. The first line carries refresh=<n> (how often the window was shown for this request).
function read(id, tag, dir, statePath) {
  var src = readFile(dir + '/reply.js'), rules = readFile(dir + '/send-rules.js');
  if (src === null || rules === null) return 'error:reader-missing';
  var R = eval(src + '\n;PickleReply'), S = eval(rules + '\n;PickleSendRules');
  var res = readOnce(id, tag, R), st = loadState(statePath);
  if (!st || st.way !== 'ax') return res;   // a paste send (Pickle was in front) or no record: read only
  var codeOf = function (r) { return r.split('\n')[0].split('\t')[0]; }, code = codeOf(res);
  if (code === 'reply') { dropState(statePath); return withField(res, 'refresh=' + (st.count || 0)); }
  if (st.hiddenAt || st.busy) {
    // a mark left by a read that stopped while hio had the window minimized: restore it only if the mark is recent
    // (S.recoverDue); otherwise it may be the user's minimize, so the mark is cleared and the read keeps waiting
    var app = pickleApp(id), mw = app && code === 'waiting:window-minimized' ? minimizedWindow(app) : null;
    var rv = S.recoverDue({ minimized: !!mw, markAt: st.hiddenAt, now: now() });
    if (rv === 'restore' && unhide(mw)) { st.hiddenAt = 0; st.busy = 0; saveState(statePath, st); delay(1.5); res = readOnce(id, tag, R); code = codeOf(res); }
    else if (rv !== 'restore') { st.hiddenAt = 0; st.busy = 0; saveState(statePath, st); }
  }
  var c = check(id);
  if (c.err) return withField(res, 'refresh=' + (st.count || 0));
  var t = now(), d = S.refreshDue({
    code: code, minimized: bool(c.win, 'AXMinimized'), frontmost: bool(c.app.ax, 'AXFrontmost'),
    sinceSend: t - (st.sent || t), sinceLast: st.last ? t - st.last : Infinity, count: st.count || 0
  });
  if (d === 'minimized') res = 'waiting:window-minimized';
  if (d === 'refresh') {
    var r = showWindow(id, c.app, c.win, S,
      function () { st.hiddenAt = now(); saveState(statePath, st); },
      function () { st.hiddenAt = 0; saveState(statePath, st); });
    if (r === 'leave') res = 'waiting:window-minimized';
    else {
      st.count = (st.count || 0) + 1; st.last = now(); saveState(statePath, st);
      delay(1.5);
      res = readOnce(id, tag, R);
      if (r === 'not-restored') res = withField(res, 'window=not-restored');
    }
  }
  if (codeOf(res) === 'reply') dropState(statePath);
  return withField(res, 'refresh=' + (st.count || 0));
}

function run(argv) {
  try {
    switch (argv[0]) {
      case 'trusted': return $.AXIsProcessTrusted() ? 'trusted' : 'not-trusted';
      case 'status': return status(argv[1]);
      case 'preflight': return preflight(argv[1]);
      case 'send': {
        var way = argv[7] === 'paste' ? 'paste' : 'ax', limit = parseFloat(argv[4]) || 30;
        var out = way === 'paste' ? sendKeys(argv[1], argv[2], argv[3], limit, argv[5], argv[6] === 'dry')
          : sendAx(argv[1], argv[2], argv[3], limit, argv[5], argv[6] === 'dry');
        // the record read uses between reads, kept only for a request that went out (or may have)
        if (argv[8] && /^(sent|uncertain)/.test(out)) {
          var w = /\nwindow=([a-z]+)/.exec(out);
          saveState(argv[8], { way: way, sent: now(), window: w ? w[1] : 'shown', count: 0, last: 0, hiddenAt: 0 });
        }
        return out;
      }
      case 'read': return read(argv[1], argv[2], argv[3], argv[4]);
      default: return 'error:unknown-command';
    }
  } catch (e) {
    // no message text: an exception here could carry what was being read. (For send, adapter.sh turns this into
    // uncertain if the press marker was written.)
    return 'error:script-error';
  }
}
