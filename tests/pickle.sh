#!/usr/bin/env bash
# Tests for the Pickle adapter's shell part with a fake osascript (never touches Pickle), and one ask through the core.
# shellcheck disable=SC2015  # "test && test || fail" is intended: fail exits
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd -P)
a="$repo/adapters/pickle/adapter.sh"
h="$repo/bin/hio"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
export HIO_OSASCRIPT="$tmp/osa" HIO_OSA_TIMEOUT=3
unset HIO_PICKLE_MAIN_CHAT HAND_IT_OFF_PICKLE_MAIN_CHAT HIO_PICKLE_SEND HAND_IT_OFF_PICKLE_SEND
export TMPDIR="$tmp/td"; mkdir -m 700 "$TMPDIR"   # where read keeps its record between reads
pass=0
ok() { pass=$((pass + 1)); }
fail() { echo "FAIL: $*" >&2; exit 1; }
osa() { # osa <case body>: fake osascript; $c is the pickle.js command, the rest are its arguments
  cat > "$tmp/osa" <<EOF2
#!/bin/sh
shift 3   # -l JavaScript <path to pickle.js>
c=\$1; shift
echo "\$c \$*" >> "$tmp/calls"
case \$c in
$1
esac
EOF2
  chmod +x "$tmp/osa"
}

# Off unless HIO_PICKLE_MAIN_CHAT=yes: nothing runs, every command says so, and preflight explains why
: > "$tmp/calls"; osa 'status) printf "ready\nfrontmost=no\ninput=empty\n" ;; send) echo sent ;; read) echo waiting ;;'
for c in status open send read; do
  [ "$("$a" "$c" x)" = error:main-chat-off ] || fail "$c should refuse while off"; ok
done
[ ! -s "$tmp/calls" ] || fail "the app was touched while off: $(cat "$tmp/calls")"; ok
"$a" preflight | grep -q '^fail main-chat .*HIO_PICKLE_MAIN_CHAT=yes' || fail "preflight while off"; ok
"$a" explain error:main-chat-off | grep -q 'HIO_PICKLE_MAIN_CHAT=yes' || fail "explain main-chat-off"; ok
for v in no 1 true YES Yes on ' yes' 'yes ' ''; do
  [ "$(HIO_PICKLE_MAIN_CHAT="$v" "$a" status)" = error:main-chat-off ] || fail "HIO_PICKLE_MAIN_CHAT='$v' must leave it off"; ok
  [ "$(HIO_PICKLE_MAIN_CHAT="$v" "$a" send x)" = error:main-chat-off ] || fail "send with HIO_PICKLE_MAIN_CHAT='$v'"; ok
  HIO_PICKLE_MAIN_CHAT="$v" "$a" preflight | grep -q '^fail main-chat ' || fail "preflight with HIO_PICKLE_MAIN_CHAT='$v'"; ok
done
[ ! -s "$tmp/calls" ] || fail "the app was touched while off: $(cat "$tmp/calls")"; ok
"$a" about | grep -q 'off until a request names it with --app pickle, or HIO_PICKLE_MAIN_CHAT=yes' || fail "about while off"; ok
# named for this call: HIO_NAMED_APP=pickle (bin/hio sets it only from --app on its command line) turns it on without the
# setting; another app's name or any other spelling leaves it off and touches nothing
: > "$tmp/calls"
for v in muse duet Pickle PICKLE ' pickle' 'pickle ' 1 yes ''; do
  [ "$(HIO_NAMED_APP="$v" "$a" status)" = error:main-chat-off ] || fail "HIO_NAMED_APP='$v' must leave it off"; ok
  [ "$(HIO_NAMED_APP="$v" "$a" send x)" = error:main-chat-off ] || fail "send with HIO_NAMED_APP='$v'"; ok
  HIO_NAMED_APP="$v" "$a" preflight | grep -q '^fail main-chat ' || fail "preflight with HIO_NAMED_APP='$v'"; ok
done
[ ! -s "$tmp/calls" ] || fail "the app was touched while not named: $(cat "$tmp/calls")"; ok
[ "$(HIO_NAMED_APP=pickle "$a" status | head -n 1)" = ready ] || fail "HIO_NAMED_APP=pickle should turn it on"; ok
grep -qx 'ok main-chat-allowed' <<<"$(HIO_NAMED_APP=pickle "$a" preflight)" || fail "preflight when named: $(HIO_NAMED_APP=pickle "$a" preflight)"; ok
HIO_NAMED_APP=pickle "$a" about | grep -q 'named with --app pickle for this call' || fail "about when named"; ok
"$a" explain error:main-chat-off | grep -q -- '--app pickle' || fail "explain main-chat-off names --app"; ok

export HIO_PICKLE_MAIN_CHAT=yes
# pickle.js output -> interface result code
for m in "status|ready|ready" "status|error:main-chat-not-shown|error:main-chat-not-shown" "status|error:no-window|error:no-window" \
         "send|sent|sent" "send|busy:frontmost|busy:frontmost" "send|busy:slow|busy:slow" \
         "send|error:input-not-empty|error:input-not-empty" "send|error:send-button-not-found|error:send-button-not-found" \
         "send|uncertain:input-not-cleared|uncertain:input-not-cleared" "send|osascript is not allowed assistive access. (-25211)|error:accessibility" \
         "send|something odd|error:unexpected" "read|waiting|waiting" "read|waiting:main-chat-not-shown|waiting:main-chat-not-shown" "read|partial|partial" "read|error:reply-split|error:reply-split" \
         "read|error:duplicate-tag	messages=2|error:duplicate-tag	messages=2" "read|waiting	refresh=2|waiting	refresh=2" \
         "read|waiting:window-minimized	refresh=0|waiting:window-minimized	refresh=0" "send|error:input-not-set|error:input-not-set"; do
  IFS='|' read -r cmd raw want <<<"$m"
  osa "$cmd) printf '%s\n' \"$raw\" ;; trusted) echo trusted ;;"
  got=$("$a" "$cmd" x | head -n 1)
  [ "$got" = "$want" ] || fail "$cmd '$raw' -> '$got', want '$want'"; ok
done
# every error and busy answer has an explanation
for c in busy:slow busy:frontmost error:main-chat-off error:accessibility error:app-not-running error:no-window \
         error:main-chat-not-found error:main-chat-not-shown error:input-not-found error:input-not-unique error:input-not-empty \
         error:send-button-not-found error:send-button-not-found-not-cleared error:dry-run error:dry-run-not-cleared error:activate-failed error:focus-not-input error:paste-failed error:paste-failed-not-cleared error:user-active-not-cleared error:clipboard-unsaveable error:clipboard-changed error:clipboard-write-failed error:clipboard-not-restored \
         error:input-changed error:frontmost-not-cleared error:slow-not-cleared error:main-chat-not-shown-not-cleared error:message-unreadable error:script-error error:timeout error:duplicate-tag error:reply-split \
         error:end-not-last error:reader-missing error:unexpected error:send-mode error:input-not-set error:input-not-set-not-cleared \
         error:window-minimized; do
  [ -n "$("$a" explain "$c")" ] || fail "no explanation for $c"; ok
  [ -n "$("$a" explain "$c" read)" ] || fail "no read explanation for $c"; ok
done
"$a" explain error:no-window read | grep -q 'do not send it again' || fail "a read error must say not to send again"; ok

# arguments: bundle id, message file, a press marker file, the time limit, the way (ax by default), the record file
: > "$tmp/calls"; osa 'send) echo sent ;;'; "$a" send /tmp/msg >/dev/null
grep -qE '^send com.pickle.desktop /tmp/msg /.+ 3 /.+/adapters/pickle real ax $' "$tmp/calls" || fail "send arguments: $(cat "$tmp/calls")"; ok
: > "$tmp/calls"; HIO_PICKLE_DRY_RUN=1 "$a" send /tmp/msg >/dev/null
grep -qE ' 3 /.+/adapters/pickle dry ax $' "$tmp/calls" || fail "dry-run arguments: $(cat "$tmp/calls")"; ok
for v in ax ''; do
  : > "$tmp/calls"; HIO_PICKLE_SEND="$v" "$a" send /tmp/msg >/dev/null
  grep -qE ' real ax $' "$tmp/calls" || fail "HIO_PICKLE_SEND='$v' should send through accessibility: $(cat "$tmp/calls")"; ok
done
: > "$tmp/calls"; HIO_PICKLE_SEND="paste" "$a" send /tmp/msg >/dev/null
grep -qE ' real paste $' "$tmp/calls" || fail "HIO_PICKLE_SEND=paste: $(cat "$tmp/calls")"; ok
# only exactly ax or paste: anything else refuses before Pickle is touched, and preflight says so
: > "$tmp/calls"
for v in PASTE Paste AX 1 true ' ax' 'paste ' keys; do
  [ "$(HIO_PICKLE_SEND="$v" "$a" send /tmp/msg)" = error:send-mode ] || fail "HIO_PICKLE_SEND='$v' must refuse"; ok
  grep -q '^fail send-mode ' <<<"$(HIO_PICKLE_SEND="$v" "$a" preflight)" || fail "preflight with HIO_PICKLE_SEND='$v'"; ok
done
[ ! -s "$tmp/calls" ] || fail "Pickle was touched with a refused HIO_PICKLE_SEND: $(cat "$tmp/calls")"; ok
"$a" explain error:send-mode | grep -q 'neither ax nor paste' || fail "explain send-mode"; ok
osa 'preflight) printf "ok installed\n" ;;'
grep -qx 'ok send-mode (ax)' <<<"$("$a" preflight)" || fail "preflight names the send way: $("$a" preflight)"; ok
grep -qx 'ok send-mode (paste)' <<<"$(HIO_PICKLE_SEND="paste" "$a" preflight)" || fail "preflight with paste"; ok
# the record file is named after the request line's tag, in a folder of this user's only; read gets the same file
printf '[hio request t-7]\nbody\n' > "$tmp/msg7"
: > "$tmp/calls"; osa 'send) echo sent ;; read) echo waiting ;;'; "$a" send "$tmp/msg7" >/dev/null; "$a" read t-7 >/dev/null
st="$TMPDIR/hio-pickle-$(id -u)/t-7.json"
grep -qxF "send com.pickle.desktop $tmp/msg7 $(sed -n 's/^send [^ ]* [^ ]* \([^ ]*\) .*/\1/p' "$tmp/calls") 3 $repo/adapters/pickle real ax $st" "$tmp/calls" || fail "send record file: $(cat "$tmp/calls")"; ok
grep -qxF "read com.pickle.desktop t-7 $repo/adapters/pickle $st" "$tmp/calls" || fail "read record file: $(cat "$tmp/calls")"; ok
[ -n "$(find "$TMPDIR/hio-pickle-$(id -u)" -maxdepth 0 -type d -perm 700)" ] || fail "the record folder is this user's only"; ok
# a tag that is not a plain name, or a folder that is a link, gives no record file
: > "$tmp/calls"; "$a" read '../x' >/dev/null
grep -qE '^read com.pickle.desktop \.\./x /.+/adapters/pickle $' "$tmp/calls" || fail "odd tag: $(cat "$tmp/calls")"; ok
mkdir -m 700 "$tmp/td2" "$tmp/elsewhere"; ln -s "$tmp/elsewhere" "$tmp/td2/hio-pickle-$(id -u)"
: > "$tmp/calls"; TMPDIR="$tmp/td2" "$a" read t-7 >/dev/null
grep -qE '^read com.pickle.desktop t-7 /.+/adapters/pickle $' "$tmp/calls" || fail "linked record folder: $(cat "$tmp/calls")"; ok
# after sent, only the by= line is passed on
osa "send) printf 'sent\nwindow=shown\nby=input-cleared\nnoise line\n' ;;"
[ "$("$a" send x)" = "$(printf 'sent\nwindow=shown\nby=input-cleared')" ] || fail "send record lines: $("$a" send x)"; ok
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
osa "read) printf 'reply\tskipped=1\n[result:%s]\nbody\n[end:%s]\n' \"\$2\" \"\$2\" ;;"
[ "$("$a" read t-1)" = "$(printf 'reply\tskipped=1\n[result:t-1]\nbody\n[end:t-1]')" ] || fail "read reply"; ok
# an accessibility error while reading is only final if the permission is really missing
osa "read) echo 'error -1719' ;; trusted) echo trusted ;;"
[ "$("$a" read t-1)" = waiting:read-interrupted ] || fail "transient -1719 while reading"; ok
osa "read) echo 'error -1719' ;; trusted) echo not-trusted ;;"
[ "$("$a" read t-1)" = error:accessibility ] || fail "missing accessibility while reading"; ok

# one ask through the core: preflight, open, status gate, send, read; the record keeps the send fields
work="$tmp/work"; mkdir -p "$work"
osa "preflight) printf 'ok installed\nok running\nok accessibility\nok window\nok main-chat\nok input\nok messages\n' ;;
status) printf 'ready\nfrontmost=no\ninput=empty\n' ;;
send) cp \"\$2\" \"$tmp/sent-message\"; printf 'sent\nby=input-cleared\n' ;;
read) printf 'reply\tskipped=1\n[result:%s]\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n[end:%s]\n' \"\$2\" \"\$2\" ;;"
out=$(printf 'Compare two public APIs.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask q1 30 1 --app pickle 2>"$tmp/err") || fail "ask failed: $(cat "$tmp/err")"
[ "$(cat "$work/outbox/q1.md")" = "$(printf '| a | b |\n| --- | --- |\n| 1 | 2 |')" ] || fail "ask result: $out"; ok
grep -qF '| 1 | 2 |' <<<"$out" || fail "ask prints the result: $out"; ok
head -n 1 "$tmp/sent-message" | grep -qx '\[hio request q1-1\]' || fail "the message starts with the request line"; ok
grep -qx 'by=input-cleared' "$work/outbox/q1.sent" || fail "record: $(cat "$work/outbox/q1.sent")"; ok
grep -qx 'skipped=1' "$work/outbox/q1.read" || fail "read record: $(cat "$work/outbox/q1.read")"; ok
# a reason for still waiting that has an explanation (the window is minimized) is told once, and the read fields of
# the reply (refresh=) are kept
n="$tmp/reads"; : > "$n"
osa "preflight) printf 'ok installed\nok running\nok accessibility\nok window\nok main-chat\nok input\nok messages\n' ;;
status) printf 'ready\nfrontmost=no\ninput=empty\n' ;;
send) printf 'sent\nwindow=shown\nby=input-cleared\n' ;;
read) echo x >> \"$n\"; if [ \$(wc -l < \"$n\") -lt 4 ]; then printf 'waiting:window-minimized\trefresh=0\n'; else printf 'reply\tskipped=0\trefresh=1\n[result:%s]\nok\n\n[end:%s]\n' \"\$2\" \"\$2\"; fi ;;"
printf 'One line.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask q4 30 1 --app pickle >/dev/null 2>"$tmp/err" || fail "ask q4: $(cat "$tmp/err")"
[ "$(grep -c "still waiting: Pickle's window is minimized" "$tmp/err")" = 1 ] || fail "the minimized window is told once: $(cat "$tmp/err")"; ok
grep -qx 'refresh=1' "$work/outbox/q4.read" && grep -qx 'window=shown' "$work/outbox/q4.sent" || fail "q4 records: $(cat "$work/outbox/q4.read" "$work/outbox/q4.sent")"; ok
# post only (hand it over without waiting): sent, and nothing read
: > "$tmp/calls"
printf 'Fire and forget.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" new q2 --app pickle >/dev/null 2>&1
HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" post q2 --app pickle 2>/dev/null || fail "post failed"
grep -q '^send ' "$tmp/calls" && ! grep -q '^read ' "$tmp/calls" || fail "post should send and not read: $(cat "$tmp/calls")"; ok
# while off and not named with --app (HIO_APP=pickle only), ask stops at the setup check (exit 6) and sends nothing
: > "$tmp/calls"
set +e; printf 'x\n' | HIO_PICKLE_MAIN_CHAT='' HIO_APP=pickle HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask q3 >/dev/null 2>"$tmp/err"; rc=$?; set -e
[ "$rc" = 6 ] || fail "ask while off: exit $rc"; ok
grep -q 'HIO_PICKLE_MAIN_CHAT=yes' "$tmp/err" && grep -q -- '--app pickle' "$tmp/err" || fail "ask while off should say how to turn it on"; ok
! grep -qE '^(status|send|read) ' "$tmp/calls" || fail "nothing is sent while off: $(cat "$tmp/calls")"; ok

# Naming the app with --app on the command line is the consent for that call: no setting needed
unset HIO_PICKLE_MAIN_CHAT
: > "$tmp/calls"
printf 'One line.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask n1 30 1 --app pickle >/dev/null 2>"$tmp/err" || fail "named ask failed: $(cat "$tmp/err")"
[ -s "$work/outbox/n1.md" ] && [ -f "$work/outbox/n1.done" ] || fail "named ask result"; ok
grep -qx 'named=yes' "$work/outbox/n1.sent" || fail "a named send is recorded: $(cat "$work/outbox/n1.sent")"; ok
grep -q '^send ' "$tmp/calls" && grep -q '^read ' "$tmp/calls" || fail "named ask should send and read: $(cat "$tmp/calls")"; ok
# --app=pickle counts the same
printf 'One line.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask n2 30 1 --app=pickle >/dev/null 2>"$tmp/err" || fail "--app=pickle ask failed: $(cat "$tmp/err")"; ok
# a request posted with --app pickle is read by wait without --app (the record says it was named); wait on a request
# that was not named, without the setting, stops at the setup check
printf 'Later.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" new n3 --app pickle >/dev/null 2>&1
HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" post n3 --app pickle 2>/dev/null || fail "named post failed"
HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" wait n3 30 1 >/dev/null 2>"$tmp/err" || fail "wait without --app after a named post: $(cat "$tmp/err")"; ok
printf 'Later.\n' | HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" new n4 --app pickle >/dev/null 2>&1
HIO_PICKLE_MAIN_CHAT=yes HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" post n4 2>/dev/null || true   # HIO_APP not set: goes to duet, not pickle
[ "$(HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" status | grep '^n4 ')" != "n4 sent pickle" ] || fail "post without --app must not go to pickle"; ok
HIO_PICKLE_MAIN_CHAT=yes HIO_APP=pickle HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" post n4 2>/dev/null || fail "post through the setting"
! grep -q '^named=' "$work/outbox/n4.sent" || fail "a send through the setting is not recorded as named"; ok
set +e; HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" wait n4 5 1 >/dev/null 2>&1; rc=$?; set -e
[ "$rc" = 6 ] || fail "wait on a request sent through the setting, after it was turned off: exit $rc"; ok
# HIO_NAMED_APP from the environment or the config file never opens the gate (bin/hio drops it); the old prefix neither.
# A setup check that passed for a named call is not reused for a call that is not named.
HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" check --app pickle >/dev/null 2>&1 || fail "named check"
printf 'HIO_NAMED_APP=pickle\nHIO_APP=pickle\n' > "$tmp/named-config"
for how in env old config; do
  : > "$tmp/calls"
  set +e
  case $how in
    env) printf 'x\n' | HIO_NAMED_APP=pickle HIO_APP=pickle HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask >/dev/null 2>"$tmp/err" ;;
    old) printf 'x\n' | HAND_IT_OFF_NAMED_APP=pickle HIO_APP=pickle HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask >/dev/null 2>"$tmp/err" ;;
    config) printf 'x\n' | HIO_WORKDIR="$work" HIO_CONFIG="$tmp/named-config" "$h" ask >/dev/null 2>"$tmp/err" ;;
  esac
  rc=$?; set -e
  [ "$rc" = 6 ] && grep -q 'HIO_PICKLE_MAIN_CHAT=yes' "$tmp/err" || fail "HIO_NAMED_APP from $how opened the gate: exit $rc $(cat "$tmp/err")"; ok
  ! grep -qE '^(status|send|read) ' "$tmp/calls" || fail "HIO_NAMED_APP from $how touched the app: $(cat "$tmp/calls")"; ok
done
# the adapter itself answers error:main-chat-off when the core gives it an empty HIO_NAMED_APP
[ "$(HIO_NAMED_APP='' "$a" send x)" = error:main-chat-off ] || fail "empty HIO_NAMED_APP"; ok
# the setting still works on its own, without --app, and is not recorded as named
printf 'One line.\n' | HIO_PICKLE_MAIN_CHAT=yes HIO_APP=pickle HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" ask n5 30 1 >/dev/null 2>"$tmp/err" || fail "ask through the setting: $(cat "$tmp/err")"
! grep -q '^named=' "$work/outbox/n5.sent" || fail "n5 recorded as named"; ok
# no app named and no HIO_APP: Duet, as before
out=$(env -u HIO_APP HIO_WORKDIR="$work" HIO_CONFIG=/dev/null "$h" check 2>&1 || true)
grep -q 'app: duet' <<<"$(head -n 1 <<<"$out")" || fail "no app named should be duet: $(head -n 1 <<<"$out")"; ok
# named but App not running: the same setup step as through the setting; nothing is started, opened, or sent
osa "preflight) printf 'ok installed\nfail running\n' ;; *) echo unexpected ;;"
for how in named setting; do
  : > "$tmp/calls"
  set +e
  if [ "$how" = named ]; then printf 'x\n' | HIO_WORKDIR="$tmp/work-nr" HIO_CONFIG=/dev/null "$h" ask --app pickle >/dev/null 2>"$tmp/err-$how"
  else printf 'x\n' | HIO_PICKLE_MAIN_CHAT=yes HIO_WORKDIR="$tmp/work-nr" HIO_CONFIG=/dev/null "$h" ask --app pickle >/dev/null 2>"$tmp/err-$how"; fi
  rc=$?; set -e
  [ "$rc" = 6 ] && grep -q 'Open Pickle and sign in. hio never starts it for you.' "$tmp/err-$how" || fail "not running ($how): exit $rc $(cat "$tmp/err-$how")"; ok
  [ "$(cat "$tmp/calls")" = "preflight com.pickle.desktop" ] || fail "only the setup check may run ($how): $(cat "$tmp/calls")"; ok
done
diff "$tmp/err-named" "$tmp/err-setting" >/dev/null || fail "the not-running message differs: $(cat "$tmp/err-named" "$tmp/err-setting")"; ok
echo "pickle adapter: all $pass checks passed"
