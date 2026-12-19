ObjC.import('AppKit');
ObjC.import('ApplicationServices');
ObjC.import('CoreGraphics');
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
function bool(e, n) { var v = attr(e, n); try { return v ? ObjC.unwrap(v) === true : false; } catch (x) { return false; } }
function settable(e, n) { try { var r = Ref(); return $.AXUIElementIsAttributeSettable(e, $(n), r) === 0 && r[0] === true; } catch (x) { return false; } }
function same(a, b) { return !!a && !!b && $.CFEqual(a, b); }
function label(e) { return str(e, 'AXDescription') || str(e, 'AXTitle'); }
function readFile(path) {
  var s = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
  return s && !s.isNil() ? ObjC.unwrap(s) : null;
}

function children(e) { return arr(e, 'AXChildren'); }
function role(e) { return str(e, 'AXRole'); }
function article(e) { return str(e, 'AXSubrole') === 'AXDocumentArticle'; }
function find(root, test) {
  var found = [];
  function visit(e, depth) {
    if (depth > 55) throw Error();
    if (test(e)) found.push(e);
    else if (!article(e)) children(e).forEach(function (x) { visit(x, depth + 1); });
  }
  visit(root, 0);
  return found;
}
function one(list) {
  if (list.length !== 1) throw Error();
  return list[0];
}
function hasClass(e, name) {
  return arr(e, 'AXDOMClassList').some(function (v) { return ObjC.unwrap(v) === name; });
}
function front(app) {
  var v = attr(app, 'AXFrontmost');
  return !v || ObjC.unwrap(v) !== false;
}
// Only the open Dot view. Never search articles or the sidebar for controls.
function view(app) {
  var w = one(arr(app, 'AXWindows'));
  var minimized = attr(w, 'AXMinimized');
  if (label(w) !== 'Dot' || !minimized || ObjC.unwrap(minimized) !== false || arr(w, 'AXSheets').length) throw Error();
  var main = one(find(w, function (e) { return str(e, 'AXSubrole') === 'AXLandmarkMain'; }));
  one(find(main, function (e) {
    return role(e) === 'AXButton' && /^(내 dot의 프로필 열기|Open my dot['’]s profile)$/i.test(label(e));
  }));
  var box = one(find(main, function (e) { return role(e) === 'AXTextArea'; }));
  if (!hasClass(box, 'ProseMirror') || !settable(box, 'AXValue') || !bool(box, 'AXEnabled')) throw Error();
  var send = one(children(attr(box, 'AXParent')).filter(function (e) {
    return role(e) === 'AXButton' && /^(보내기|Send)$/.test(label(e)) && hasClass(e, 'size-token-button-composer');
  }));
  return {main:main, box:box, send:send};
}
function empty(v) {
  var nodes = children(v.box), enabled = attr(v.send, 'AXEnabled');
  return enabled && ObjC.unwrap(enabled) === false && nodes.length === 1 && hasClass(nodes[0], 'placeholder');
}
function send(app, pid, v, file, mark, deadline) {
  var msg = (readFile(file) || '').replace(/\n+$/, '');
  if (!msg) return 'error:message';
  if (front(app)) return 'error:frontmost';
  if (!empty(v)) return 'error:draft';
  function set(text) { return $.AXUIElementSetAttributeValue(v.box, $('AXValue'), $(text)) === 0; }
  function matches() { return str(v.box, 'AXValue') === msg; }
  if (Date.now() > deadline) return 'error:timeout';
  if (!set(msg)) return 'error:input';
  try {
    delay(0.5);
    var current = view(app);
    if (!same(current.box, v.box) || !matches()) return 'uncertain:input';
    if (!bool(current.box, 'AXFocused') || !bool(current.send, 'AXEnabled') || Date.now() > deadline || front(app)) throw Error();
    if (!$('pressing').writeToFileAtomicallyEncodingError(mark, true, $.NSUTF8StringEncoding, null)) throw Error();
  } catch (x) {
    if (!matches() || !set('')) return 'uncertain:input';
    delay(0.3);
    return empty(view(app)) ? 'error:cancelled' : 'uncertain:input';
  }
  // The marker is armed. Any interruption from here on is uncertain.
  submit(app, pid, v, msg);
  for (var i = 0; i < 10; i++) {
    delay(0.4);
    try { if (empty(view(app))) return 'sent'; } catch (ignore) {}
  }
  return 'uncertain:press';
}
// Only inspect the first text fragment to locate a request or detect a duplicate.
// Convert the full article only for the Dot response immediately after our request.
function body(row, firstOnly) {
  var lines = [];
  function visit(e) {
    if (firstOnly && lines.length) return;
    if (/^AX(Heading|Button|PopUpButton|Toolbar)$/.test(role(e))) return;
    if (role(e) === 'AXStaticText') lines.push(str(e, 'AXValue'));
    else children(e).forEach(visit);
  }
  children(row).forEach(visit);
  return lines.join('\n').trim();
}
function pick(rows, tag) {
  var request = '[hio request ' + tag + ']', index = -1;
  rows.forEach(function (row, i) {
    if (row.user && row.text(true).split('\n')[0] === request) index = index === -1 ? i : -2;
  });
  if (index === -2) return 'error:duplicate';
  if (index < 0 || index + 1 === rows.length) return 'waiting';
  if (!rows[index + 1].dot) return 'error:interrupted';
  var answer = rows[index + 1].text(), lines = answer.split('\n');
  if (lines[0] !== '[result:' + tag + ']' && lines[0] !== '[failed:' + tag + ']') return 'waiting';
  var end = lines.indexOf('[end:' + tag + ']');
  if (end < 0) return index + 2 < rows.length ? 'error:interrupted' : 'partial';
  for (var i = index + 2; i < rows.length; i++) {
    if (rows[i].dot && rows[i].text(true).split('\n')[0] === lines[0]) return 'error:duplicate';
  }
  if (end !== lines.length - 1) return 'error:trailing';
  return 'reply\n' + answer;
}
function run(args) {
  var deadline = Date.now() + (Number(args[4]) - 10) * 1000;
  try {
    var id = args[1];
    if ($.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier(id).isNil()) return 'error:app-not-running';
    var apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(id);
    if (Number(apps.count) !== 1) return 'error:app-not-running';
    if (!$.AXIsProcessTrusted()) return 'error:accessibility';
    var app = $.AXUIElementCreateApplication(apps.objectAtIndex(0).processIdentifier);
    var v = view(app);
    switch (args[0]) {
      case 'status': return 'ready\nfrontmost=' + (front(app) ? 'yes' : 'no') + '\ninput=' + (empty(v) ? 'empty' : 'text');
      case 'send': return send(app, apps.objectAtIndex(0).processIdentifier, v, args[2], args[3], deadline);
      case 'read': return pick(find(v.main, article).map(function (row) {
        var sender = label(row);
        return {dot:sender === 'dot', user:/^(나|Me|You)$/.test(sender), text:function (firstOnly) { return body(row, firstOnly); }};
      }), args[2]);
    }
  } catch (x) { return 'error:dot-view'; }
}

// ChatGPT exposes Send without AXPress. Like Muse, post Return only to the
// app process, with the one window and the focused editor checked again.
function submit(app, pid, v, msg) {
  var current = view(app);
  if (!same(current.box, v.box) || !bool(current.box, 'AXFocused') ||
      !bool(current.send, 'AXEnabled') || str(current.box, 'AXValue') !== msg || front(app)) throw Error();
  var source = $.CGEventSourceCreate(-1);
  [true, false].forEach(function (down) {
    var event = $.CGEventCreateKeyboardEvent(source, 36, down);
    $.CGEventSetFlags(event, 0);
    $.CGEventPostToPid(pid, event);
    if (down) delay(0.03);
  });
}
