// hio's Muse adapter, the part that talks to the app. JavaScript for Automation; run by adapter.sh:
//   osascript -l JavaScript muse.js status    <bundle id>
//   osascript -l JavaScript muse.js preflight <bundle id>
//   osascript -l JavaScript muse.js send      <bundle id> <message file> <press marker file> <seconds allowed>
//   osascript -l JavaScript muse.js read      <bundle id> <tag> <folder of reply.js> [state file]
//   osascript -l JavaScript muse.js trusted
//
// Muse has no separate conversation for hio, so this works on the user's main chat (adapter.sh refuses to run it
// unless the user turned that on). What it touches:
// - Reading uses the accessibility tree only: no click, no key, no scrolling, and Muse is never made the frontmost app.
//   Only the user message carrying this attempt's request line and what comes after it are read (reply.js);
//   everything before it is skipped, and no text of other messages is ever printed. Muse does not draw a covered
//   window, so while the reply is missing, read minimizes and restores Muse's window (on top, Muse not frontmost) at
//   most as often as send-rules.js refreshDue allows; a window the user minimized is never restored.
// - Sending is not done through accessibility: older Muse shows its input box and Send button as one button with
//   nothing inside; current Muse shows a text area, which send only gives the focus inside the page (AXFocused, when
//   it does not have it; this does not bring Muse to the front). Two ways (HIO_MUSE_SEND, see send-rules.js):
//   keys (the default): Muse stays where it is. The whole message goes to Muse's process as one keyboard event
//   carrying the text (CGEventPostToPid; nothing reaches the app in front, the pointer and the clipboard are not
//   used). It lands only if the box already has the focus inside Muse's page. Before each key, the page's selection
//   proves where it lands: a caret whose bounds lie inside the box (before typing, selecting, and Return), or a
//   selection that starts inside it (before reading and Backspace); below the box only when nothing but empty
//   groups lies below it and within the height hio's text can take (send-rules.js caretOk, selectionOk). Without
//   that proof no key is sent. The box is then read back through
//   the selection (select to the start, read, move to the end) and Return is pressed only if it holds exactly this
//   request and Muse is still not in front. Text is deleted only if it is exactly what hio typed, or its start;
//   anything else is left alone and nothing is sent. If the key path cannot be used, nothing landed, or what landed
//   was not exact (and was deleted again), send switches to paste in the same attempt.
//   paste: brings Muse to the front for about two seconds, clicks the middle of the input box, pastes the message,
//   presses Return, and then puts back the app that was in front, the pointer position, and everything that was
//   on the clipboard (every item and type). It starts only when Muse is not in front and the keyboard and mouse
//   have been idle for a while, and it presses Return only if Muse is still in front, the focus is in the input box,
//   the box carries this request line exactly once (read back as above), and no key or mouse event came after its
//   own last one.
//   Neither way ever presses any other button, or the input box element itself (that opens the file picker).
//
// Output: one result line (see docs/adapters.md), then key=value lines for the record.

ObjC.import('AppKit');
ObjC.import('ApplicationServices');
ObjC.import('CoreGraphics');
// takes the text as UTF-16 bytes (the bridge does not pass a string as UniChar *)
ObjC.bindFunction('CGEventKeyboardSetUnicodeString', ['void', ['void *', 'unsigned long', 'void *']]);

var IDLE_BEFORE = 2.0;   // seconds without keyboard or mouse input before send takes the focus
var LABELS = {
  attach: ['파일 첨부', 'Attach file'],
  send: ['보내기', 'Send'],
  stop: ['중지', 'Stop']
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
function classes(e) {
  var a = attr(e, 'AXDOMClassList'), c = [];
  if (!a || !a.count) return c;
  for (var i = 0; i < a.count; i++) { var s = ObjC.unwrap(a.objectAtIndex(i)); if (typeof s === 'string') c.push(s); }
  return c;
}
function num(e, n, key) {
  var v = attr(e, n);
  if (!v) return null;
  var m = new RegExp(key + ':(-?[0-9.]+)').exec(ObjC.unwrap(v.description));
  return m ? parseFloat(m[1]) : null;
}
function bool(e, n) { var v = attr(e, n); return v ? ObjC.unwrap(v) === true : false; }
function idle() { return $.CGEventSourceSecondsSinceLastEventType(1, 0xFFFFFFFF); }
function now() { return Date.now() / 1000; }

function museApp(id) {
  var apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(id);
  if (!apps || apps.count === 0) return null;
  var p = apps.objectAtIndex(0);
  return { proc: p, ax: $.AXUIElementCreateApplication(p.processIdentifier) };
}
// the main chat window: the one with accessibility identifier hatch-full
function mainWindow(app) {
  var w = arr(app.ax, 'AXWindows').filter(function (x) { return str(x, 'AXIdentifier') === 'hatch-full'; });
  return w.length === 1 ? w[0] : null;
}
// which element is the input box: composer.js, loaded by run() from muse.js's own folder
var MC = null;
function settable(e, n) { var r = Ref(); return $.AXUIElementIsAttributeSettable(e, $(n), r) === 0 && r[0] === true; }
var AXIO = {
  role: function (e) { return str(e, 'AXRole'); },
  subrole: function (e) { return str(e, 'AXSubrole'); },
  classes: classes,
  enabled: function (e) { return bool(e, 'AXEnabled'); },
  editable: function (e) { return bool(e, 'AXEditable'); },
  valueSettable: function (e) { return settable(e, 'AXValue'); },
  children: function (e) { return arr(e, 'AXChildren'); }
};
function isTextAreaComposer(e) { return MC.isTextArea(e, AXIO); }
function isComposer(e) { return MC.isComposer(e, AXIO); }
// every input box outside the message log (the log is never searched)
function composers(win) { return MC.find(win, AXIO); }
// the title ends with one of these labels, after any kind of white space (Muse does not join labels with a plain space)
function endsWithAny(s, list) {
  for (var i = 0; i < list.length; i++) {
    var l = list[i];
    if (s === l) return true;
    if (s.length > l.length && s.slice(-l.length) === l && /\s/.test(s.charAt(s.length - l.length - 1))) return true;
  }
  return false;
}
// what the input box shows, from its accessibility title (its labels, never its text): empty when the last label is
// Attach file, text when Send shows, working while Muse answers (Stop shows), unknown otherwise
function boxState(c) {
  if (isTextAreaComposer(c)) {
    var v = attr(c, 'AXValue');
    if (!v) return 'unknown';
    var value; try { value = ObjC.unwrap(v); } catch (x) { return 'unknown'; }
    return MC.textAreaState(value);
  }
  var t = str(c, 'AXTitle').trim();
  if (endsWithAny(t, LABELS.stop)) return 'working';
  if (endsWithAny(t, LABELS.send)) return 'text';
  if (endsWithAny(t, LABELS.attach)) return 'empty';
  return 'unknown';
}
// whether the input box's labels are in a language this adapter knows (any of its known labels shows up)
function knownLegacyLanguage(c) {
  var t = str(c, 'AXTitle'), all = LABELS.attach.concat(LABELS.send, LABELS.stop);
  for (var i = 0; i < all.length; i++) if (t.indexOf(all[i]) >= 0) return true;
  return false;
}
function findLog(win) {
  var log = null;
  (function walk(e, d) {
    if (log || d > 20) return;
    if (str(e, 'AXSubrole') === 'AXApplicationLog') { log = e; return; }
    arr(e, 'AXChildren').forEach(function (k) { walk(k, d + 1); });
  })(win, 0);
  return log;
}

// ---- status, preflight ----

function status(id) {
  if (!$.AXIsProcessTrusted()) return 'error:accessibility';
  var app = museApp(id);
  if (!app) return 'error:app-not-running';
  var win = mainWindow(app);
  if (!win) return 'error:no-window';
  var c = composers(win);
  if (c.length === 0) return 'error:input-not-found';
  if (c.length > 1) return 'error:input-not-unique';
  var st = boxState(c[0]);
  // working: Muse is answering. unknown: another state of the box (for a moment, for example while it changes);
  // both make the core wait and ask again
  if (st === 'working' || st === 'unknown') return 'busy:slow';
  return ['ready', 'frontmost=' + (bool(app.ax, 'AXFrontmost') ? 'yes' : 'no'), 'input=' + (st === 'empty' ? 'empty' : st === 'text' ? 'text' : 'unknown')].join('\n');
}

function preflight(id) {
  var out = [];
  var url = $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier(id);
  if (!url || url.isNil()) { out.push('fail installed'); return out.join('\n'); }
  out.push('ok installed');
  var app = museApp(id);
  if (!app) { out.push('fail running'); return out.join('\n'); }
  out.push('ok running');
  if (!$.AXIsProcessTrusted()) { out.push('fail accessibility'); return out.join('\n'); }
  out.push('ok accessibility');
  var target = MC.checkWindow(arr(app.ax, 'AXWindows'), function () {
    return [attr(app.ax, 'AXMainWindow'), attr(app.ax, 'AXFocusedWindow')];
  }, function (w) {
    var pid = Ref();
    return $.AXUIElementGetPid(w, pid) === 0 && Number(pid[0]) === Number(app.proc.processIdentifier) &&
      str(w, 'AXRole') === 'AXWindow' && str(w, 'AXIdentifier') === 'hatch-full';
  }, function (a, b) { return $.CFEqual(a, b); });
  if (!target) { out.push('fail window'); return out.join('\n'); }
  var win = target.win;
  out.push(target.listed ? 'ok window' : 'ok window switch to the Muse Space before sending');
  var c = MC.checkInput(win, AXIO);
  if (c.length !== 1) { out.push('fail input ' + (c.length ? 'not-unique' : 'not-found')); return out.join('\n'); }
  if (MC.isLegacy(c[0], AXIO) && !knownLegacyLanguage(c[0])) {
    out.push('fail input unknown-language'); return out.join('\n');
  }
  out.push('ok input');
  if (!findLog(win)) { out.push('fail messages'); return out.join('\n'); }
  out.push('ok messages');
  return out.join('\n');
}

// ---- send ----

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
// every item of the clipboard with every type and its bytes; missing counts the types whose data could not be read
// (the clipboard then cannot be put back as it was, so send does not use it)
// the clipboard's change count as a number (JXA hands it over as a string)
function changes(pb) { var n = Number(ObjC.unwrap(pb.changeCount)); return isFinite(n) ? n : null; }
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
  // check it back: the same number of items, each with the same types and bytes, and nothing unreadable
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
function waitFor(fn, seconds) {
  var end = now() + seconds;
  while (now() < end) { if (fn()) return true; delay(0.05); }
  return fn();
}
function readFile(path) {
  var s = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
  return s && !s.isNil() ? ObjC.unwrap(s) : null;
}
function writeFile(path, text) {
  $(text).writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null);
}

// ---- the key path: keyboard events posted to Muse's process (it stays where it is) ----

// the window server's number for Muse's main window (0 if not found): the key events carry it, which made them land
// every time in tests (without it, about 1 in 6 long events did not)
function windowNumber(app, win) {
  var x = num(win, 'AXPosition', 'x'), y = num(win, 'AXPosition', 'y'), w = num(win, 'AXSize', 'w'), h = num(win, 'AXSize', 'h');
  if ([x, y, w, h].some(function (v) { return v === null; })) return 0;
  var list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(0, 0))) || [];
  for (var i = 0; i < list.length; i++) {
    var e = list[i], b = e.kCGWindowBounds;
    if (e.kCGWindowOwnerPID !== app.pid || e.kCGWindowLayer !== 0 || !b) continue;
    if (Math.abs(b.X - x) < 2 && Math.abs(b.Y - y) < 2 && Math.abs(b.Width - w) < 2 && Math.abs(b.Height - h) < 2) return e.kCGWindowNumber;
  }
  return 0;
}
// one key, down then up 30 ms later, carrying text (the text, not the key code, is what Muse's page takes), posted to
// Muse's process only. code: the key code; flags: modifier flags (0: none, whatever the keyboard holds)
var MOD_CMD = 0x100000, MOD_SHIFT = 0x20000;
// when hio last posted a key: these events count in the system's idle time like the user's own keys do
var lastPidKey = 0;
function pidKey(pid, wid, code, text, flags) {
  var d = $(text).dataUsingEncoding($.NSUTF16LittleEndianStringEncoding), n = Number(d.length) / 2, src = $.CGEventSourceCreate(-1);
  [true, false].forEach(function (down) {
    var e = $.CGEventCreateKeyboardEvent(src, code, down);
    $.CGEventKeyboardSetUnicodeString(e, n, d.bytes);
    $.CGEventSetFlags(e, flags || 0);
    if (wid) $.CGEventSetIntegerValueField(e, 51, wid);   // the event's window number
    $.CGEventPostToPid(pid, e);
    lastPidKey = now();
    if (down) delay(0.03);
  });
}
function keyReturn(pid, wid) { pidKey(pid, wid, 36, '\r', 0); }
function keyToEnd(pid, wid) { pidKey(pid, wid, 125, '', MOD_CMD); }                 // Cmd+Down
function keySelectToStart(pid, wid) { pidKey(pid, wid, 126, '', MOD_CMD | MOD_SHIFT); }   // Shift+Cmd+Up
function keyBackspace(pid, wid) { pidKey(pid, wid, 51, '\b', 0); }
function webArea(win) {
  var web = null;
  (function walk(e, d) { if (web || d > 12) return; if (str(e, 'AXRole') === 'AXWebArea') { web = e; return; } arr(e, 'AXChildren').forEach(function (k) { walk(k, d + 1); }); })(win, 0);
  return web;
}
function stringOfRange(web, range) {
  var r = Ref();
  if (!range || $.AXUIElementCopyParameterizedAttributeValue(web, $('AXStringForTextMarkerRange'), range, r) !== 0) return null;
  try { var o = ObjC.unwrap(ObjC.castRefToObject(r[0])); return typeof o === 'string' ? o : null; } catch (x) { return null; }
}
function rectOf(v) {
  if (!v) return null;
  try { var m = /x:(-?[0-9.]+) y:(-?[0-9.]+) w:(-?[0-9.]+) h:(-?[0-9.]+)/.exec(ObjC.unwrap(v.description)); return m ? m.slice(1).map(parseFloat) : null; } catch (x) { return null; }
}
// io: the app for the key path in send-rules.js (keysSend, readBack, clearOwn, afterSwitchWait). The page's
// selection (its text and bounds) is what proves the caret is in the input box before each key; its text is only
// compared, never printed.
function museIo(app, wid, win, mark) {
  var web = webArea(win);
  var one = function () { var c = composers(win); return c.length === 1 ? c[0] : null; };
  return {
    box: function () { var c = one(); return c ? boxState(c) : 'unknown'; },
    boxFrame: function () {
      var c = one(); if (!c) return null;
      var f = [num(c, 'AXPosition', 'x'), num(c, 'AXPosition', 'y'), num(c, 'AXSize', 'w'), num(c, 'AXSize', 'h')];
      return f.some(function (v) { return v === null; }) ? null : f;
    },
    selection: function () {
      if (!web) return null;
      var sel = attr(web, 'AXSelectedTextMarkerRange');
      if (!sel) return null;
      var r = Ref(), b = null;
      if ($.AXUIElementCopyParameterizedAttributeValue(web, $('AXBoundsForTextMarkerRange'), sel, r) === 0) b = rectOf(ObjC.castRefToObject(r[0]));
      return { text: stringOfRange(web, sel), bounds: b };
    },
    webFrame: function () {
      if (!web) return null;
      var f = [num(web, 'AXPosition', 'x'), num(web, 'AXPosition', 'y'), num(web, 'AXSize', 'w'), num(web, 'AXSize', 'h')];
      return f.some(function (v) { return v === null; }) ? null : f;
    },
    // what the page shows lower than the box, other than the box and what contains it: role, subrole, child count,
    // and frame only (no text). Messages count as the log's children, without looking inside them.
    below: function () {
      var c = one(); if (!web || !c) return null;
      var bf = [num(c, 'AXPosition', 'x'), num(c, 'AXPosition', 'y'), num(c, 'AXSize', 'w'), num(c, 'AXSize', 'h')];
      if (bf.some(function (v) { return v === null; })) return null;
      var out = [], n = 0, over = false;
      (function walk(e, d, inLog) {
        if (over) return;
        if (d > 30 || ++n > 5000) { over = true; return; }
        if (isComposer(e)) return;
        var f = [num(e, 'AXPosition', 'x'), num(e, 'AXPosition', 'y'), num(e, 'AXSize', 'w'), num(e, 'AXSize', 'h')];
        var kids = arr(e, 'AXChildren');
        if (e !== web && f.every(function (v) { return v !== null; }) && f[3] > 0 && f[1] + f[3] > bf[1] + bf[3] + 1) {
          var contains = f[0] <= bf[0] && f[1] <= bf[1] && f[0] + f[2] >= bf[0] + bf[2] && f[1] + f[3] >= bf[1] + bf[3];
          if (!contains) out.push({ role: str(e, 'AXRole'), subrole: str(e, 'AXSubrole'), kids: kids.length, frame: f });
        }
        if (inLog) return;
        var log = str(e, 'AXSubrole') === 'AXApplicationLog';
        kids.forEach(function (k) { walk(k, d + 1, log); });
      })(web, 0, false);
      return over ? null : out;   // too much to look at: no exception
    },
    frontmost: function () { return bool(app.ax, 'AXFrontmost'); },
    type: function (t) { pidKey(app.pid, wid, 0, t, 0); },
    selectToStart: function () { keySelectToStart(app.pid, wid); },
    toEnd: function () { keyToEnd(app.pid, wid); },
    backspace: function () { keyBackspace(app.pid, wid); },
    pressReturn: function () { keyReturn(app.pid, wid); },
    sleep: function (sec) { delay(sec); },
    now: now,
    mark: function (t) { writeFile(mark, t); }
  };
}
// text fields other than the input box, and sheets, in Muse's main window: typed text could land in one of them.
// The box itself (a text area on current Muse) is found by the page's text-field search too, so it is left out.
function otherInputs(win, box) {
  var sheets = arr(win, 'AXSheets').length, web = webArea(win), fields = [];
  if (web) {
    var pred = $.NSDictionary.dictionaryWithDictionary({ AXSearchKey: 'AXTextFieldSearchKey', AXResultsLimit: 20, AXDirection: 'AXDirectionNext', AXVisibleOnly: false, AXImmediateDescendantsOnly: false });
    var r = Ref();
    if ($.AXUIElementCopyParameterizedAttributeValue(web, $('AXUIElementsForSearchPredicate'), pred, r) === 0) {
      var a = ObjC.castRefToObject(r[0]), n = a && a.count ? Number(a.count) : 0;
      for (var i = 0; i < n; i++) fields.push(a.objectAtIndex(i));
    } else fields = null;   // could not look: counted as one, so the key path is not used
  }
  return MC.otherInputCount(sheets, fields, function (f) { return !!box && $.CFEqual(f, box); });
}
// Give the text area the focus inside Muse's page through accessibility (AXFocused), which does not bring Muse to
// the front, so the key path can type into it. -> 'kept' (already focused), 'set', 'not-set', or 'none' (not a
// text area). Whether the caret really is in the box is still proven by the key path before any key.
function focusBox(app, box) {
  var ta = isTextAreaComposer(box);
  if (!MC.needsFocus(ta, bool(box, 'AXFocused'))) return ta ? 'kept' : 'none';
  if ($.AXUIElementSetAttributeValue(box, $('AXFocused'), $.NSNumber.numberWithBool(true)) !== 0) return 'not-set';
  delay(0.3);
  return bool(box, 'AXFocused') ? 'set' : 'not-set';
}
// how many user messages carry this request line (-1 if it could not be counted); text is never printed
function countRequest(win, tag, R) {
  try {
    var log = findLog(win);
    if (!log || !tag) return -1;
    var line = R.requestLine(tag), n = 0;
    arr(log, 'AXChildren').forEach(function (e) {
      var s = shallow(e, R);
      if (s.kind !== 'user') return;
      var lines = String(s.text || '').split(/\r?\n/);
      for (var i = 0; i < lines.length; i++) if (lines[i].trim() === line) { n++; return; }
    });
    return n;
  } catch (x) { return -1; }
}

function send(id, file, mark, limit, dry, dir, way) {
  var started = now();
  var rulesSrc = readFile(dir + '/send-rules.js'), replySrc = readFile(dir + '/reply.js');
  if (rulesSrc === null || replySrc === null) return 'error:reader-missing';
  var S = eval(rulesSrc + '\n;MuseSendRules'), R = eval(replySrc + '\n;MuseReply');
  if (way !== 'keys' && way !== 'paste') return 'error:send-mode';
  var msg = readFile(file);
  if (msg === null || msg === '') return 'error:message-unreadable';
  var tagMatch = /^\[hio request ([A-Za-z0-9._-]+)\]$/.exec(msg.split(/\r?\n/)[0].trim()), tag = tagMatch ? tagMatch[1] : '';
  if (!$.AXIsProcessTrusted()) return 'error:accessibility';
  var app = museApp(id);
  if (!app) return 'error:app-not-running';
  app.pid = app.proc.processIdentifier;
  var win = mainWindow(app);
  if (!win) return 'error:no-window';
  var c = composers(win);
  if (c.length !== 1) return c.length ? 'error:input-not-unique' : 'error:input-not-found';
  if (bool(app.ax, 'AXFrontmost')) return 'busy:frontmost';
  var st = boxState(c[0]);
  if (st === 'working' || st === 'unknown') return 'busy:slow';
  if (st === 'text') return 'error:input-not-empty';
  // press only with time to spare, so the caller's time limit does not stop this right after the press
  var spare = Math.min(10, limit / 2);
  var wid = windowNumber(app, win), lead = [];

  var io = museIo(app, wid, win, mark);

  if (way === 'keys') {
    var why = S.keysBlocked({ box: st, message: msg, windowId: wid, otherInputs: otherInputs(win, c[0]) }), k = null;
    if (!why) {
      // keys posted to Muse's process land only in its main window (it stops being main after a restore, see showWindow)
      var main = makeMain(win);
      var focus = focusBox(app, c[0]);
      lead = ['main=' + main, 'focus=' + focus];
      if (bool(app.ax, 'AXFrontmost')) return 'busy:frontmost';   // Muse came to the front: nothing typed
      // the focus could not be given: no key at all; paste (which clicks the box and checks the focus itself)
      why = MC.keysAfterFocus(focus);
    }
    if (!why) {
      try {
        k = S.keysSend(io, { msg: msg, dry: dry, limit: limit, spare: spare, started: started });
      } catch (e) {
        if (readFile(mark) === 'pressing') return 'uncertain:script-error';
        // nothing pressed: delete hio's own text, if it is there and exactly hio's (the rules prove each key)
        try { var cl = S.clearOwn(io, msg); return cl === 'cleared' ? 'error:script-error' : S.keptCode(cl); } catch (x) { return 'error:keys-not-cleared'; }
      }
      if (!k.switched) {
        if (k.pressed) k.fields.push(S.messagesField(waitCount(win, tag, R)));
        return S.finish({ result: k.result, pressed: k.pressed, clipboard: 'not-used', front: 'not-needed', focusMs: null, extra: ['way=keys'].concat(lead, k.fields) });
      }
      why = k.switched;
    }
    lead = ['way=paste-after-keys', 'switched=' + why].concat(lead);
  } else lead = ['way=paste'];
  // hio's own key events reset the system's idle time: count the user's idle time only from after them
  if (lastPidKey) { var until = lastPidKey + IDLE_BEFORE + 0.1; while (now() < until) delay(0.1); }
  if (lastPidKey) {
    // the box must be empty again before anything is pasted (a late copy of the typed text, or someone's)
    var late = S.afterSwitchWait(io, msg);
    if (late) return late;
  }
  c = composers(win);
  if (c.length !== 1) return c.length ? 'error:input-not-unique' : 'error:input-not-found';
  if (bool(app.ax, 'AXFrontmost')) return 'busy:frontmost';
  st = boxState(c[0]);
  if (st === 'working' || st === 'unknown') return 'busy:slow';
  if (st === 'text') return 'error:input-not-empty';
  if (idle() < IDLE_BEFORE) return 'busy:user-active';

  var ws = $.NSWorkspace.sharedWorkspace, prev = ws.frontmostApplication;
  var prevId = prev && !prev.isNil() ? ObjC.unwrap(prev.bundleIdentifier) : '';
  var prevAx = prev && !prev.isNil() ? $.AXUIElementCreateApplication(prev.processIdentifier) : null;
  var pb = $.NSPasteboard.generalPasteboard, snapshot = saveBoard(pb), saved = snapshot.items, touched = false, ours = null;
  // a clipboard that cannot be saved whole cannot be put back: fail before touching anything
  if (snapshot.before !== snapshot.after) return 'error:clipboard-changed';   // copied to while being saved
  if (!S.usableBoard(snapshot)) return 'error:clipboard-unsaveable';
  var src = $.CGEventSourceCreate(1), lastEvent = 0, tookFocus = 0, pressed = false;
  var result = 'error:unexpected', fields = lead.slice();
  var userMoved = function () { return idle() + 0.05 < now() - lastEvent; };
  var focusedComposer = function () { var f = attr(app.ax, 'AXFocusedUIElement'); return !!f && isComposer(f); };
  var clear = function () {   // only while the focus is in the input box: select all of it, delete
    if (!bool(app.ax, 'AXFrontmost') || !focusedComposer()) return false;
    key(src, 0, $.kCGEventFlagMaskCommand); delay(0.05); key(src, 51); delay(0.3);
    var cc = composers(win);
    return cc.length === 1 && boxState(cc[0]) === 'empty';
  };
  var steps = function () {
      tookFocus = now();
      bringFront(id);
      if (!waitFor(function () { return bool(app.ax, 'AXFrontmost'); }, 2)) { return 'error:activate-failed'; }
      delay(0.15);
      c = composers(win);
      if (c.length !== 1) return 'error:input-not-found';
      var st2 = boxState(c[0]);
      if (st2 === 'text') return 'error:input-not-empty';
      if (st2 !== 'empty') return 'error:input-unreadable';   // no retry: a retry would take the focus again
      var x = num(c[0], 'AXPosition', 'x'), y = num(c[0], 'AXPosition', 'y'), w = num(c[0], 'AXSize', 'w'), h = num(c[0], 'AXSize', 'h');
      if ([x, y, w, h].some(function (v) { return v === null; }) || w < 120 || h < 20) return 'error:input-not-found';
      click(src, x + w / 2, y + h / 2); lastEvent = now();
      delay(0.3);   // the click moves the focus from the box's frame into its text field
      if (!waitFor(focusedComposer, 1)) return 'error:focus-not-input';
      if (userMoved()) return 'busy:user-active';   // nothing typed yet
      touched = true;   // from here on, any way out puts the clipboard back
      pb.clearContents;
      if (!pb.setStringForType($(msg), $.NSPasteboardTypeString)) return 'error:clipboard-write-failed';
      ours = changes(pb);
      if (!S.pasteAllowed(ours, changes(pb))) return 'error:clipboard-changed';
      key(src, 9, $.kCGEventFlagMaskCommand); lastEvent = now();
      var filled = waitFor(function () { var cc = composers(win); return cc.length === 1 && boxState(cc[0]) === 'text'; }, 2);
      delay(0.2);
      var cc = composers(win);
      fields.push('box-height=' + Math.round(num(cc.length === 1 ? cc[0] : c[0], 'AXSize', 'h') || 0) + '-from-' + Math.round(h));
      if (!filled || cc.length !== 1) return clear() ? 'error:paste-failed' : 'error:paste-failed-not-cleared';
      // The press marker goes first, so that nothing but the last check stands between that check and Return. If
      // the check fails, the marker is emptied again: nothing was pressed.
      writeFile(mark, 'pressing');
      // read the box back right before Return: this request line exactly once and no other (a late copy of text
      // typed on the key path would make two); the box showing text is not enough
      var rb = S.readBack(io, msg, focusedComposer);   // the proof here: Muse in front, accessibility focus in the box
      var content = rb.proven === true && S.pasteMatches(rb.text, msg);
      lastEvent = now();   // the read's own keys are not the user's
      var f = attr(app.ax, 'AXFocusedUIElement'), inBox = !!f && isComposer(f);
      var g = S.gate({
        frontmost: bool(app.ax, 'AXFrontmost'), focusInBox: inBox, box: inBox ? boxState(f) : 'unknown', content: content,
        elapsed: now() - started, limit: limit, spare: spare, sincePaste: now() - lastEvent, idle: idle()
      });
      if (g === 'press' && !dry) {
        key(src, 36);   // Return sends from Muse's input box
        pressed = true;
        lastEvent = now();
      } else {
        writeFile(mark, '');
        if (dry && g === 'press') return clear() ? 'error:dry-run' : 'error:dry-run-not-cleared';   // HIO_MUSE_DRY_RUN
        if (g === 'user-active') return clear() ? 'busy:user-active' : 'error:user-active-not-cleared';
        if (g === 'slow') return clear() ? 'busy:slow' : 'error:slow-not-cleared';
        if (g === 'input-not-exact') return clear() ? 'error:input-not-exact' : 'error:input-not-exact-not-cleared';
        return clear() ? 'error:input-changed' : 'error:input-changed-not-cleared';
      }
      var gone = waitFor(function () { var d = composers(win); return d.length === 1 && boxState(d[0]) !== 'text'; }, 6);
      if (gone) fields.push('by=input-cleared');
      return gone ? 'sent' : 'uncertain:input-not-cleared';
  };
  var clipboard = 'not-used', front = 'not-needed';
  try {
    result = steps();
  } catch (e) {
    result = pressed ? 'uncertain:script-error' : 'error:script-error';
  }
  // Put everything back. Each part is tried on its own, so a failure of one does not skip the other.
  try {
    var act = S.restoreAction(touched, ours, changes(pb));
    if (act === 'restore') clipboard = restoreBoard(pb, saved) ? 'restored' : 'not-restored';
    else if (act === 'keep-newer') clipboard = 'newer-kept';
  } catch (e) { if (touched) clipboard = 'not-restored'; }
  if (tookFocus && prevId && prevId !== id) {
    try {
      bringFront(prevId);
      front = waitFor(function () { return prevAx ? bool(prevAx, 'AXFrontmost') : false; }, 2) ? 'restored' : 'not-restored';
    } catch (e) { front = 'not-restored'; }
  }
  if (pressed) { try { fields.push(S.messagesField(waitCount(win, tag, R))); } catch (e) { fields.push(S.messagesField(-1)); } }
  return S.finish({ result: result, pressed: pressed, clipboard: clipboard, front: front, extra: fields,
    focusMs: tookFocus ? (now() - tookFocus) * 1000 : null });
}
// after Return: wait up to 3 s for the request's message to show, then count it
function waitCount(win, tag, R) {
  var n = -1, end = now() + 3;
  do { n = countRequest(win, tag, R); if (n >= 1) break; delay(0.25); } while (now() < end);
  return n;
}

// ---- read ----

var MR = null;    // reply.js, once read() loaded it
var WEB = null;   // the web area, for reading a code block's text as one string (with its spaces and line breaks)
function param(e, n, p) {
  var r = Ref();
  return $.AXUIElementCopyParameterizedAttributeValue(e, $(n), p, r) === 0 ? ObjC.castRefToObject(r[0]) : null;
}
function wholeText(e) {
  if (!WEB) return null;
  try {
    var range = param(WEB, 'AXTextMarkerRangeForUIElement', e);
    if (!range) return null;
    var s = param(WEB, 'AXStringForTextMarkerRange', range);
    var o = s ? ObjC.unwrap(s) : null;
    return typeof o === 'string' ? o : null;
  } catch (x) { return null; }
}
function snap(e, depth, budget) {
  if (budget.n-- <= 0 || depth > 40) { budget.over = true; return { r: 'AXUnknown' }; }
  var n = { r: str(e, 'AXRole') };
  var s = str(e, 'AXSubrole'); if (s) n.s = s;
  var c = classes(e); if (c.length) n.c = c;
  if (n.r === 'AXStaticText' || n.r === 'AXListMarker') n.v = str(e, 'AXValue');
  if (n.r === 'AXLink') { var u = attr(e, 'AXURL'); if (u) { try { n.u = ObjC.unwrap(u.absoluteString); } catch (x) {} } }
  if (n.r === 'AXHeading') { var lv = attr(e, 'AXValue'); try { var l = ObjC.unwrap(lv); if (typeof l === 'number') n.h = l; } catch (x) {} }
  var k = arr(e, 'AXChildren');
  if (k.length) n.k = k.map(function (x) { return snap(x, depth + 1, budget); });
  // a code block, or a paragraph: also its text as drawn, as one string, which keeps the line breaks and spaces
  // that the separate pieces lose
  if (n.s === 'AXPreformattedStyleGroup' || (n.r === 'AXGroup' && !n.s && MR && MR.isParagraph(n))) {
    var w = wholeText(e); if (w !== null) n.x = w;
  }
  return n;
}
// the shallow view of one log child: its kind and, for a user message only, its text (to find the request line)
function shallow(e, R) {
  var node = { r: str(e, 'AXRole') };
  var s = str(e, 'AXSubrole'); if (s) node.s = s;
  var c = classes(e); if (c.length) node.c = c;
  if (node.r === 'AXStaticText') node.v = str(e, 'AXValue');
  var kind = R.kind(node);
  if (kind === 'user') {
    if (node.r !== 'AXStaticText') node = snap(e, 0, { n: 400 });
    return { kind: 'user', text: R.userText(node) };
  }
  return { kind: kind };
}

// one read of the log, with nothing clicked, typed, or scrolled
function readOnce(win, tag, R) {
  WEB = null;
  var log = findLog(win);
  if (!log) return 'error:messages-not-found';
  (function walk(e, d) { if (WEB || d > 12) return; if (str(e, 'AXRole') === 'AXWebArea') { WEB = e; return; } arr(e, 'AXChildren').forEach(function (k) { walk(k, d + 1); }); })(win, 0);
  var items = arr(log, 'AXChildren');
  var sh = items.map(function (e) { return shallow(e, R); });
  var start = R.findStart(sh, tag);
  sh = null;
  if (start.code !== 'found') return start.code === 'waiting' ? 'waiting' : 'error:' + start.code;
  var budget = { n: 20000 };
  var after = items.slice(start.index + 1).map(function (e) { return snap(e, 0, budget); });
  if (budget.over) return 'error:reply-too-large';
  var r = R.selectReply(after, tag);
  after = null;
  var f = r.fields || {};
  var fieldText = Object.keys(f).map(function (k) { return '\t' + k + '=' + f[k]; }).join('');
  if (r.code === 'reply') return 'reply' + fieldText + '\n' + r.text;
  if (r.code === 'waiting' || r.code === 'partial') return r.code;
  return 'error:' + r.code + fieldText;
}

// ---- showing the window while a reply is awaited ----
// Muse stops drawing its window while the window is covered and Muse is not the frontmost app: a reply it has already
// written does not show up in the accessibility tree (it stays at waiting, or partial: the start marker and no end).
// Measured: a reply stuck for over 20 minutes showed at once when the window was minimized and restored. That brings
// the window on top of other windows without making Muse the frontmost app. A window restored that way is no longer
// Muse's main window, and then keys posted to Muse's process land nowhere, so the window is made main again
// (AXMain, which does not activate Muse either).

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
// make the window Muse's main window again (Muse stays where it is) -> 'kept', 'set', or 'not-set'
function makeMain(win) {
  if (bool(win, 'AXMain')) return 'kept';
  $.AXUIElementSetAttributeValue(win, $('AXMain'), $.NSNumber.numberWithBool(true));
  return waitFor(function () { return bool(win, 'AXMain'); }, 1) ? 'set' : 'not-set';
}
// restore a minimized window -> true when it reads back shown (tried twice)
function unhide(win) {
  var back = function () {
    $.AXUIElementSetAttributeValue(win, $('AXMinimized'), $.NSNumber.numberWithBool(false));
    return waitFor(function () { return !bool(win, 'AXMinimized'); }, 3);
  };
  return back() || back();
}
// minimize the window and restore it, then make it main again. A window that is minimized right before hio would hide
// it is the user's and is left alone (S.hideStep). mark() is called only once the window reads back minimized after
// hio set it (S.hiddenStep), unmark() right after it is restored; a failed restore keeps the mark, and the caller stops
// showing the window for this request (S.offAfter). If Muse became frontmost right after this, and is still, the app
// that was in front is put back (S.frontBack). -> 'shown', 'leave', 'not-hidden', or 'not-restored'
function frontId() {
  var f = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  return f && !f.isNil() ? ObjC.unwrap(f.bundleIdentifier) : '';
}
function showWindow(id, app, win, S, mark, unmark) {
  var prevId = frontId(), museBefore = bool(app.ax, 'AXFrontmost');
  var prevAx = null;
  if (prevId && prevId !== id) { var pa = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(prevId); if (pa && pa.count) prevAx = $.AXUIElementCreateApplication(pa.objectAtIndex(0).processIdentifier); }
  if (S.hideStep(bool(win, 'AXMinimized')) !== 'hide') return 'leave';
  $.AXUIElementSetAttributeValue(win, $('AXMinimized'), $.NSNumber.numberWithBool(true));
  if (S.hiddenStep(waitFor(function () { return bool(win, 'AXMinimized'); }, 2)) !== 'mark') return 'not-hidden';
  mark();
  var ok = unhide(win);
  if (ok) { unmark(); makeMain(win); }
  var acted = now();
  // if Muse comes to the front, it does so within moments of the restore; then read the front again right before
  // putting anything back: only Muse in front, brought there by this, and the user still in no other app
  var museNow = waitFor(function () { return bool(app.ax, 'AXFrontmost'); }, 1);
  if (S.frontBack({ museFrontBefore: museBefore, museFrontNow: museNow && bool(app.ax, 'AXFrontmost'), prevId: prevId, museId: id,
    prevFrontNow: prevAx ? bool(prevAx, 'AXFrontmost') : true, sinceAction: now() - acted })) {
    try { bringFront(prevId); } catch (e) { }
  }
  return ok ? 'shown' : 'not-restored';
}

// read: one read; while the reply is still missing (waiting or partial), show the window when send-rules.js refreshDue
// says so, then read again. The first line carries refresh=<n> (how often the window was shown for this request).
function read(id, tag, dir, statePath) {
  var src = readFile(dir + '/reply.js'), rules = readFile(dir + '/send-rules.js');
  if (src === null || rules === null) return 'error:reader-missing';
  var R = eval(src + '\n;MuseReply'), S = eval(rules + '\n;MuseSendRules');
  MR = R;
  if (!$.AXIsProcessTrusted()) return 'error:accessibility';
  var app = museApp(id);
  if (!app) return 'error:app-not-running';
  var win = mainWindow(app);
  if (!win) return 'error:no-window';
  var st = loadState(statePath) || {};
  var codeOf = function (r) { return r.split('\n')[0].split('\t')[0]; };
  var count = function () { return 'refresh=' + (st.count || 0); };
  // a mark left by a read that stopped between hio's minimize and the restore: hio never restores on it (the user may
  // have opened and minimized the window since); it stops showing the window for this request (S.offAfter)
  if (S.offAfter({ markAt: st.hiddenAt })) { st.hiddenAt = 0; st.off = true; saveState(statePath, st); }
  if (S.markStep({ minimized: bool(win, 'AXMinimized') }) === 'leave') return withField('waiting:window-minimized', count());
  // Muse redraws its message list after the window is shown, and an element read in that moment can vanish: that read
  // waits and the next poll reads again (the message text never goes into the answer)
  var once = function () { try { return readOnce(win, tag, R); } catch (e) { return 'waiting:read-interrupted'; } };
  var res = once(), code = codeOf(res);
  var t = now(), d = !statePath ? 'no-record' : S.refreshDue({
    code: code, minimized: bool(win, 'AXMinimized'), frontmost: bool(app.ax, 'AXFrontmost'), off: st.off === true,
    sinceLast: st.last ? t - st.last : Infinity, count: st.count || 0
  });
  if (d === 'refresh') {
    var r;
    try {
      r = showWindow(id, app, win, S,
        function () { st.hiddenAt = now(); saveState(statePath, st); },
        function () { st.hiddenAt = 0; saveState(statePath, st); });
    } catch (e) {
      r = 'stopped';
      // stopped with hio's minimize marked: restore it now, in this same read, so nothing of the user's can come between
      try { if (st.hiddenAt && bool(win, 'AXMinimized') && unhide(win)) { st.hiddenAt = 0; saveState(statePath, st); } } catch (x) { }
    }
    // a restore that failed, or a stop with hio's minimize still marked: the window is the user's from now on
    if (S.offAfter({ markAt: st.hiddenAt, shown: r })) { st.hiddenAt = 0; st.off = true; saveState(statePath, st); }
    if (r === 'stopped') res = 'waiting:read-interrupted';
    else if (r === 'leave') res = 'waiting:window-minimized';
    else {
      st.count = (st.count || 0) + 1; st.last = now(); saveState(statePath, st);
      delay(0.5);
      res = once();
      if (r === 'not-restored') res = withField(res, 'window=not-restored');
    }
  }
  if (codeOf(res) === 'reply') dropState(statePath);
  return withField(res, count());
}

// the folder muse.js runs from (osascript's arguments carry the script path)
function scriptDir() {
  var a = $.NSProcessInfo.processInfo.arguments;
  for (var i = 0; i < a.count; i++) {
    var s = ObjC.unwrap(a.objectAtIndex(i));
    if (typeof s === 'string' && /(^|\/)muse\.js$/.test(s)) return s.replace(/\/?muse\.js$/, '') || '.';
  }
  return null;
}

function run(argv) {
  try {
    if (argv[0] !== 'trusted') {
      var dir = scriptDir(), src = dir ? readFile(dir + '/composer.js') : null;
      if (!src) return 'error:script-error';
      MC = eval(src + '\n;MuseComposer');
    }
    switch (argv[0]) {
      case 'trusted': return $.AXIsProcessTrusted() ? 'trusted' : 'not-trusted';
      case 'status': return status(argv[1]);
      case 'preflight': return preflight(argv[1]);
      case 'send': return send(argv[1], argv[2], argv[3], parseFloat(argv[4]) || 30, argv[5] === 'dry', argv[6], argv[7]);
      case 'read': return read(argv[1], argv[2], argv[3], argv[4]);
      default: return 'error:unknown-command';
    }
  } catch (e) {
    // no message text: an exception here could carry what was being read. (For send, adapter.sh turns this into
    // uncertain if the press marker was written.)
    return 'error:script-error';
  }
}
