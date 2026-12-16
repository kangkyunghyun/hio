#!/usr/bin/env bash
# Tests for the Muse adapter's shell part with a fake osascript (never touches Muse), and one ask through the core.
# shellcheck disable=SC2015  # "test && test || fail" is intended: fail exits
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd -P)
a="$repo/adapters/muse/adapter.sh"
h="$repo/bin/hio"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
export TMPDIR="$tmp/td"; mkdir -m 700 "$TMPDIR"   # where read keeps its record between reads
export HIO_OSASCRIPT="$tmp/osa" HIO_OSA_TIMEOUT=3
unset HIO_MUSE_MAIN_CHAT HAND_IT_OFF_MUSE_MAIN_CHAT HIO_MUSE_SEND HAND_IT_OFF_MUSE_SEND
pass=0
ok() { pass=$((pass + 1)); }
fail() { echo "FAIL: $*" >&2; exit 1; }
osa() { # osa <case body>: fake osascript; $c is the muse.js command, the rest are its arguments
  cat > "$tmp/osa" <<EOF2
#!/bin/sh
shift 3   # -l JavaScript <path to muse.js>
c=\$1; shift
echo "\$c \$*" >> "$tmp/calls"
case \$c in
$1
esac
EOF2
  chmod +x "$tmp/osa"
}

# Off unless HIO_MUSE_MAIN_CHAT=yes: nothing runs, every command says so, and preflight explains why
: > "$tmp/calls"; osa 'status) printf "ready\nfrontmost=no\ninput=empty\n" ;; send) echo sent ;; read) echo waiting ;;'
for c in status open send read; do
  [ "$("$a" "$c" x)" = error:main-chat-off ] || fail "$c should refuse while off"; ok
done
[ ! -s "$tmp/calls" ] || fail "the app was touched while off: $(cat "$tmp/calls")"; ok
"$a" preflight | grep -q '^fail main-chat .*HIO_MUSE_MAIN_CHAT=yes' || fail "preflight while off"; ok
"$a" explain error:main-chat-off | grep -q 'HIO_MUSE_MAIN_CHAT=yes' || fail "explain main-chat-off"; ok
for v in no 1 true YES Yes on ' yes' 'yes ' ''; do
  [ "$(HIO_MUSE_MAIN_CHAT="$v" "$a" status)" = error:main-chat-off ] || fail "HIO_MUSE_MAIN_CHAT='$v' must leave it off"; ok
  [ "$(HIO_MUSE_MAIN_CHAT="$v" "$a" send x)" = error:main-chat-off ] || fail "send with HIO_MUSE_MAIN_CHAT='$v'"; ok
  HIO_MUSE_MAIN_CHAT="$v" "$a" preflight | grep -q '^fail main-chat ' || fail "preflight with HIO_MUSE_MAIN_CHAT='$v'"; ok
done
[ ! -s "$tmp/calls" ] || fail "the app was touched while off: $(cat "$tmp/calls")"; ok
"$a" about | grep -q 'off until a request names it with --app muse, or HIO_MUSE_MAIN_CHAT=yes' || fail "about while off"; ok
# named for this call: HIO_NAMED_APP=muse (bin/hio sets it only from --app on its command line) turns it on without the
# setting; another app's name or any other spelling leaves it off and touches nothing
: > "$tmp/calls"
for v in pickle duet Muse MUSE ' muse' 'muse ' 1 yes ''; do
  [ "$(HIO_NAMED_APP="$v" "$a" status)" = error:main-chat-off ] || fail "HIO_NAMED_APP='$v' must leave it off"; ok
  [ "$(HIO_NAMED_APP="$v" "$a" send x)" = error:main-chat-off ] || fail "send with HIO_NAMED_APP='$v'"; ok
  HIO_NAMED_APP="$v" "$a" preflight | grep -q '^fail main-chat ' || fail "preflight with HIO_NAMED_APP='$v'"; ok
done
[ ! -s "$tmp/calls" ] || fail "the app was touched while not named: $(cat "$tmp/calls")"; ok
[ "$(HIO_NAMED_APP=muse "$a" status | head -n 1)" = ready ] || fail "HIO_NAMED_APP=muse should turn it on"; ok
grep -qx 'ok main-chat' <<<"$(HIO_NAMED_APP=muse "$a" preflight)" || fail "preflight when named: $(HIO_NAMED_APP=muse "$a" preflight)"; ok
HIO_NAMED_APP=muse "$a" about | grep -q 'named with --app muse for this call' || fail "about when named"; ok
"$a" explain error:main-chat-off | grep -q -- '--app muse' || fail "explain main-chat-off names --app"; ok

export HIO_MUSE_MAIN_CHAT=yes
# muse.js output -> interface result code
for m in "status|ready|ready" "status|busy:slow|busy:slow" "status|error:no-window|error:no-window" \
         "send|sent|sent" "send|busy:frontmost|busy:frontmost" "send|busy:user-active|busy:slow" "send|busy:slow|busy:slow" \
         "send|error:input-not-empty|error:input-not-empty" "send|error:paste-failed|error:paste-failed" \
         "send|uncertain:input-not-cleared|uncertain:input-not-cleared" "send|osascript is not allowed assistive access. (-25211)|error:accessibility" \
         "send|something odd|error:unexpected" "read|waiting|waiting" "read|partial|partial" "read|error:reply-split|error:reply-split" \
         "read|error:duplicate-tag	messages=2|error:duplicate-tag	messages=2" \
         "read|waiting:window-minimized	refresh=0|waiting:window-minimized	refresh=0" "read|partial	refresh=1|partial	refresh=1"; do
  IFS='|' read -r cmd raw want <<<"$m"
  osa "$cmd) printf '%s\n' \"$raw\" ;; trusted) echo trusted ;;"
  got=$("$a" "$cmd" x | head -n 1)
  [ "$got" = "$want" ] || fail "$cmd '$raw' -> '$got', want '$want'"; ok
done
# every error and busy answer has an explanation
for c in busy:slow busy:frontmost error:main-chat-off error:accessibility error:app-not-running error:no-window error:input-not-found \
         error:input-not-unique error:input-not-empty error:input-unreadable error:activate-failed error:focus-not-input error:paste-failed \
         error:input-changed error:clipboard-unsaveable error:clipboard-changed error:clipboard-write-failed error:clipboard-not-restored error:paste-failed-not-cleared error:input-changed-not-cleared \
         error:user-active-not-cleared error:slow-not-cleared error:message-unreadable error:script-error error:timeout \
         error:duplicate-tag error:reply-split error:end-not-last error:reply-too-large error:reader-missing error:unexpected \
         error:send-mode error:input-not-exact error:input-not-exact-not-cleared error:keys-not-cleared error:keys-unclear \
         error:frontmost-not-cleared error:dry-run error:dry-run-not-cleared error:keys-text-kept error:keys-focus-lost \
         error:keys-late; do
  [ -n "$("$a" explain "$c")" ] || fail "no explanation for $c"; ok
  [ -n "$("$a" explain "$c" read)" ] || fail "no read explanation for $c"; ok
done
"$a" explain error:no-window read | grep -q 'do not send it again' || fail "a read error must say not to send again"; ok
"$a" explain window-minimized read | grep -q 'does not restore a window you minimized' || fail "explain window-minimized"; ok
# read keeps its record (when it showed the window) in a file named after the tag, in a folder of this user's only
: > "$tmp/calls"; osa 'read) echo waiting ;;'; "$a" read t-7 >/dev/null
st="$TMPDIR/hio-muse-$(id -u)/t-7.json"
grep -qxF "read com.meta.endo t-7 $repo/adapters/muse $st" "$tmp/calls" || fail "read record file: $(cat "$tmp/calls")"; ok
[ -n "$(find "$TMPDIR/hio-muse-$(id -u)" -maxdepth 0 -type d -perm 700)" ] || fail "the record folder is this user's only"; ok
: > "$tmp/calls"; "$a" read '../x' >/dev/null
grep -qE '^read com.meta.endo \.\./x /.+/adapters/muse $' "$tmp/calls" || fail "odd tag: $(cat "$tmp/calls")"; ok
mkdir -m 700 "$tmp/td2" "$tmp/elsewhere"; ln -s "$tmp/elsewhere" "$tmp/td2/hio-muse-$(id -u)"
: > "$tmp/calls"; TMPDIR="$tmp/td2" "$a" read t-7 >/dev/null
grep -qE '^read com.meta.endo t-7 /.+/adapters/muse $' "$tmp/calls" || fail "linked record folder: $(cat "$tmp/calls")"; ok

# arguments: bundle id, message file, a press marker file, the time limit, real or dry, the adapter folder, the way
# (keys by default)
: > "$tmp/calls"; osa 'send) echo sent ;;'; "$a" send /tmp/msg >/dev/null
grep -qE '^send com.meta.endo /tmp/msg /.+ 3 real /.+/adapters/muse keys$' "$tmp/calls" || fail "send arguments: $(cat "$tmp/calls")"; ok
: > "$tmp/calls"; HIO_MUSE_DRY_RUN=1 "$a" send /tmp/msg >/dev/null
grep -qE ' 3 dry /.+/adapters/muse keys$' "$tmp/calls" || fail "dry-run arguments: $(cat "$tmp/calls")"; ok
# keys when not set, or set to keys
: > "$tmp/calls"; ( unset HIO_MUSE_SEND; "$a" send /tmp/msg >/dev/null )
grep -qE ' real /.+/adapters/muse keys$' "$tmp/calls" || fail "HIO_MUSE_SEND not set should send by keys: $(cat "$tmp/calls")"; ok
: > "$tmp/calls"; HIO_MUSE_SEND="keys" "$a" send /tmp/msg >/dev/null
grep -qE ' real /.+/adapters/muse keys$' "$tmp/calls" || fail "HIO_MUSE_SEND=keys: $(cat "$tmp/calls")"; ok
: > "$tmp/calls"; HIO_MUSE_SEND="paste" "$a" send /tmp/msg >/dev/null
grep -qE ' real /.+/adapters/muse paste$' "$tmp/calls" || fail "HIO_MUSE_SEND=paste: $(cat "$tmp/calls")"; ok
# only exactly keys or paste: anything else refuses before Muse is touched, and preflight says so
: > "$tmp/calls"
for v in '' KEYS Keys PASTE 1 true ' keys' 'paste ' ax; do
  [ "$(HIO_MUSE_SEND="$v" "$a" send /tmp/msg)" = error:send-mode ] || fail "HIO_MUSE_SEND='$v' must refuse"; ok
  grep -q '^fail send-mode ' <<<"$(HIO_MUSE_SEND="$v" "$a" preflight)" || fail "preflight with HIO_MUSE_SEND='$v'"; ok
done
[ ! -s "$tmp/calls" ] || fail "Muse was touched with a refused HIO_MUSE_SEND: $(cat "$tmp/calls")"; ok
"$a" explain error:send-mode | grep -q 'neither keys nor paste' || fail "explain send-mode"; ok
osa 'preflight) printf "ok installed\n" ;;'
grep -qx 'ok send-mode (keys)' <<<"$("$a" preflight)" || fail "preflight names the send way: $("$a" preflight)"; ok
grep -qx 'ok send-mode (paste)' <<<"$(HIO_MUSE_SEND="paste" "$a" preflight)" || fail "preflight with paste"; ok
# an empty value is refused, and the explanation says so; the new answers say whether text may be left in the box
"$a" explain error:send-mode | grep -q 'empty value is refused' || fail "explain send-mode names the empty value"; ok
"$a" explain error:keys-text-kept | grep -q 'did not delete it and sent nothing' || fail "explain keys-text-kept"; ok
"$a" explain error:keys-focus-lost | grep -q 'pressed no more keys and sent nothing' || fail "explain keys-focus-lost"; ok
"$a" explain error:keys-late | grep -q 'deleted it and sent nothing' || fail "explain keys-late"; ok
for c in keys-text-kept keys-focus-lost keys-late; do
  osa "send) echo error:$c ;;"
  [ "$("$a" send x)" = "error:$c" ] || fail "send passes error:$c on"; ok
done
# record lines after sent are passed on; anything else is not
osa "send) printf 'sent\nby=input-cleared\nclipboard=restored\nfront=restored\nfocus-ms=900\nnoise line\n' ;;"
out=$("$a" send x)
[ "$out" = "$(printf 'sent\nby=input-cleared\nclipboard=restored\nfront=restored\nfocus-ms=900')" ] || fail "send record lines: $out"; ok
# the key path's record: the way, how long typing took, and how many messages carry the request line
osa "send) printf 'sent\nway=keys\ntype-ms=212\nby=input-cleared\nmessages=1\n' ;;"
[ "$("$a" send x)" = "$(printf 'sent\nway=keys\ntype-ms=212\nby=input-cleared\nmessages=1')" ] || fail "key path record: $("$a" send x)"; ok
# a switch to paste in the same attempt: the way, why, and the paste record
osa "send) printf 'sent\nway=paste-after-keys\nswitched=no-text\nbox-height=58-from-58\nby=input-cleared\nmessages=1\nclipboard=restored\nfront=restored\nfocus-ms=1500\n' ;;"
out=$("$a" send x)
grep -qx 'way=paste-after-keys' <<<"$out" && grep -qx 'switched=no-text' <<<"$out" && grep -qx 'focus-ms=1500' <<<"$out" || fail "switch record: $out"; ok
# a field with characters outside a-z, 0-9, - is dropped (no text can come through a field)
osa "send) printf 'sent\nway=keys\nswitched=Some Text\nmessages=1\n' ;;"
! grep -q '^switched=' <<<"$("$a" send x)" || fail "a field with text must be dropped"; ok
# errors that are not sent keep their fields off the answer (standard error only)
osa "send) printf 'error:input-not-exact\nway=paste-after-keys\nswitched=not-exact\n' ;;"
[ "$("$a" send x 2>/dev/null)" = error:input-not-exact ] || fail "error answer is one line"; ok
# after the press marker is written, every failure is uncertain; before it, errors stay errors
osa "send) printf pressing > \"\$3\"; echo error:script-error ;;"
[ "$("$a" send x | head -n 1)" = uncertain:script-error ] || fail "error after press should be uncertain"; ok
osa "send) echo error:script-error ;;"
[ "$("$a" send x | head -n 1)" = error:script-error ] || fail "error before press"; ok
# a hung script is stopped at the time limit; after the press marker that is uncertain
osa "send) printf pressing > \"\$3\"; sleep 30 ;; read) sleep 30 ;;"
s0=$(date +%s)
[ "$("$a" send x | head -n 1)" = uncertain:timeout ] || fail "timeout after press should be uncertain"; ok
[ "$("$a" read t-1)" = error:timeout ] || fail "read timeout"; ok
[ $(( $(date +%s) - s0 )) -lt 15 ] || fail "time limit not applied"; ok
# read passes the reply on as it is, with its fields
osa "read) printf 'reply\tskipped=1\tsource=drawn\n[result:%s]\nbody\n[end:%s]\n' \"\$2\" \"\$2\" ;;"
[ "$("$a" read t-1)" = "$(printf 'reply\tskipped=1\tsource=drawn\n[result:t-1]\nbody\n[end:t-1]')" ] || fail "read reply"; ok
# an accessibility error while reading is only final if the permission is really missing
osa "read) echo 'error -1719' ;; trusted) echo trusted ;;"
[ "$("$a" read t-1)" = waiting:read-interrupted ] || fail "transient -1719 while reading"; ok
osa "read) echo 'error -1719' ;; trusted) echo not-trusted ;;"
[ "$("$a" read t-1)" = error:accessibility ] || fail "missing accessibility while reading"; ok

# one ask through the core: preflight, open, status gate, send, read; the record keeps the send fields
work="$tmp/work"; mkdir -p "$work"
osa "preflight) printf 'ok installed\nok running\nok accessibility\nok window\nok input\nok messages\n' ;;
status) printf 'ready\nfrontmost=no\ninput=empty\n' ;;
send) cp \"\$2\" \"$tmp/sent-message\"; printf 'sent\nway=paste-after-keys\nswitched=no-text\nby=input-cleared\nmessages=1\nclipboard=restored\nfront=restored\nfocus-ms=812\n' ;;
read) printf 'reply\tskipped=1\tsource=drawn\n[result:%s]\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n[end:%s]\n' \"\$2\" \"\$2\" ;;"
out=$(printf 'Compare two public APIs.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask q1 30 1 --app muse 2>"$tmp/err") || fail "ask failed: $(cat "$tmp/err")"
[ "$(cat "$work/outbox/q1.md")" = "$(printf '| a | b |\n| --- | --- |\n| 1 | 2 |')" ] || fail "ask result: $out"; ok
grep -qF '| 1 | 2 |' <<<"$out" || fail "ask prints the result: $out"; ok
head -n 1 "$tmp/sent-message" | grep -qx '\[hio request q1-1\]' || fail "the message starts with the request line"; ok
grep -qx 'clipboard=restored' "$work/outbox/q1.sent" && grep -qx 'focus-ms=812' "$work/outbox/q1.sent" || fail "record: $(cat "$work/outbox/q1.sent")"; ok
grep -qx 'way=paste-after-keys' "$work/outbox/q1.sent" && grep -qx 'switched=no-text' "$work/outbox/q1.sent" && grep -qx 'messages=1' "$work/outbox/q1.sent" || fail "record keeps the way: $(cat "$work/outbox/q1.sent")"; ok
grep -qx 'source=drawn' "$work/outbox/q1.read" || fail "read record: $(cat "$work/outbox/q1.read")"; ok
# post only (hand it over without waiting): sent, and nothing read
: > "$tmp/calls"
printf 'Fire and forget.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" new q2 --app muse >/dev/null 2>&1
HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" post q2 --app muse 2>/dev/null || fail "post failed"
grep -q '^send ' "$tmp/calls" && ! grep -q '^read ' "$tmp/calls" || fail "post should send and not read: $(cat "$tmp/calls")"; ok
# while off and not named with --app (HIO_APP=muse only), ask stops at the setup check (exit 6) and sends nothing
: > "$tmp/calls"
set +e; printf 'x\n' | HIO_MUSE_MAIN_CHAT='' HIO_APP=muse HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask q3 >/dev/null 2>"$tmp/err"; rc=$?; set -e
[ "$rc" = 6 ] || fail "ask while off: exit $rc"; ok
grep -q 'HIO_MUSE_MAIN_CHAT=yes' "$tmp/err" && grep -q -- '--app muse' "$tmp/err" || fail "ask while off should say how to turn it on"; ok
! grep -qE '^(status|send|read) ' "$tmp/calls" || fail "nothing is sent while off: $(cat "$tmp/calls")"; ok

# Naming the app with --app on the command line is the consent for that call: no setting needed
unset HIO_MUSE_MAIN_CHAT
: > "$tmp/calls"
printf 'One line.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask n1 30 1 --app muse >/dev/null 2>"$tmp/err" || fail "named ask failed: $(cat "$tmp/err")"
[ -s "$work/outbox/n1.md" ] && [ -f "$work/outbox/n1.done" ] || fail "named ask result"; ok
grep -qx 'named=yes' "$work/outbox/n1.sent" || fail "a named send is recorded: $(cat "$work/outbox/n1.sent")"; ok
grep -q '^send ' "$tmp/calls" && grep -q '^read ' "$tmp/calls" || fail "named ask should send and read: $(cat "$tmp/calls")"; ok
# --app=muse counts the same
printf 'One line.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask n2 30 1 --app=muse >/dev/null 2>"$tmp/err" || fail "--app=muse ask failed: $(cat "$tmp/err")"; ok
# a request posted with --app muse is read by wait without --app (the record says it was named); wait on a request
# that was not named, without the setting, stops at the setup check
printf 'Later.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" new n3 --app muse >/dev/null 2>&1
HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" post n3 --app muse 2>/dev/null || fail "named post failed"
HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" wait n3 30 1 >/dev/null 2>"$tmp/err" || fail "wait without --app after a named post: $(cat "$tmp/err")"; ok
printf 'Later.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" new n4 --app muse >/dev/null 2>&1
HIO_MUSE_MAIN_CHAT=yes HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" post n4 2>/dev/null || true   # HIO_APP not set: goes to duet, not muse
[ "$(HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" status | grep '^n4 ')" != "n4 sent muse" ] || fail "post without --app must not go to muse"; ok
HIO_MUSE_MAIN_CHAT=yes HIO_APP=muse HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" post n4 2>/dev/null || fail "post through the setting"
! grep -q '^named=' "$work/outbox/n4.sent" || fail "a send through the setting is not recorded as named"; ok
set +e; HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" wait n4 5 1 >/dev/null 2>&1; rc=$?; set -e
[ "$rc" = 6 ] || fail "wait on a request sent through the setting, after it was turned off: exit $rc"; ok
# HIO_NAMED_APP from the environment or the config file never opens the gate (bin/hio drops it); the old prefix neither.
# A setup check that passed for a named call is not reused for a call that is not named.
HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" check --app muse >/dev/null 2>&1 || fail "named check"
printf 'HIO_NAMED_APP=muse\nHIO_APP=muse\n' > "$tmp/named-config"
for how in env old config; do
  : > "$tmp/calls"
  set +e
  case $how in
    env) printf 'x\n' | HIO_NAMED_APP=muse HIO_APP=muse HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask >/dev/null 2>"$tmp/err" ;;
    old) printf 'x\n' | HAND_IT_OFF_NAMED_APP=muse HIO_APP=muse HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask >/dev/null 2>"$tmp/err" ;;
    config) printf 'x\n' | HIO_WORKDIR="$work" HIO_CONFIG="$tmp/named-config" "$h" ask >/dev/null 2>"$tmp/err" ;;
  esac
  rc=$?; set -e
  [ "$rc" = 6 ] && grep -q 'HIO_MUSE_MAIN_CHAT=yes' "$tmp/err" || fail "HIO_NAMED_APP from $how opened the gate: exit $rc $(cat "$tmp/err")"; ok
  ! grep -qE '^(status|send|read) ' "$tmp/calls" || fail "HIO_NAMED_APP from $how touched the app: $(cat "$tmp/calls")"; ok
done
# the adapter itself answers error:main-chat-off when the core gives it an empty HIO_NAMED_APP
[ "$(HIO_NAMED_APP='' "$a" send x)" = error:main-chat-off ] || fail "empty HIO_NAMED_APP"; ok
# the setting still works on its own, without --app, and is not recorded as named
printf 'One line.\n' | HIO_MUSE_MAIN_CHAT=yes HIO_APP=muse HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask n5 30 1 >/dev/null 2>"$tmp/err" || fail "ask through the setting: $(cat "$tmp/err")"
! grep -q '^named=' "$work/outbox/n5.sent" || fail "n5 recorded as named"; ok
# no app named and no HIO_APP: Duet, as before
out=$(env -u HIO_APP HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" check 2>&1 || true)
grep -q 'app: duet' <<<"$(head -n 1 <<<"$out")" || fail "no app named should be duet: $(head -n 1 <<<"$out")"; ok
# named but App not running: the same setup step as through the setting; nothing is started, opened, or sent
osa "preflight) printf 'ok installed\nfail running\n' ;; *) echo unexpected ;;"
for how in named setting; do
  : > "$tmp/calls"
  set +e
  if [ "$how" = named ]; then printf 'x\n' | HIO_WORKDIR="$tmp/work-nr" HIO_CONFIG=/dev/null "$h" ask --app muse >/dev/null 2>"$tmp/err-$how"
  else printf 'x\n' | HIO_MUSE_MAIN_CHAT=yes HIO_WORKDIR="$tmp/work-nr" HIO_CONFIG=/dev/null "$h" ask --app muse >/dev/null 2>"$tmp/err-$how"; fi
  rc=$?; set -e
  [ "$rc" = 6 ] && grep -q 'Open Muse and sign in. hio never starts it for you.' "$tmp/err-$how" || fail "not running ($how): exit $rc $(cat "$tmp/err-$how")"; ok
  [ "$(cat "$tmp/calls")" = "preflight com.meta.endo" ] || fail "only the setup check may run ($how): $(cat "$tmp/calls")"; ok
done
diff "$tmp/err-named" "$tmp/err-setting" >/dev/null || fail "the not-running message differs: $(cat "$tmp/err-named" "$tmp/err-setting")"; ok
echo "muse adapter: all $pass checks passed"
