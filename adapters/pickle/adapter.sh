#!/usr/bin/env bash
# hio adapter for the Pickle Mac app (unofficial; not affiliated with Pickle). Interface: docs/adapters.md.
# Pickle has no conversation hio could use on its own, so this adapter types into the user's main Pickle chat and
# reads it. It does nothing until the user turns that on. A send sets the input box through Accessibility and presses
# Send, without bringing Pickle to the front; while the reply is awaited, read may minimize Pickle's window and restore
# it so that Pickle brings the reply in. Settings (environment only; the core exports config file values):
#   HIO_PICKLE_MAIN_CHAT  exactly yes: allow hio to use the main Pickle chat for every request (any other value: no).
#                         Without it, only a call that names Pickle (hio ... --app pickle) uses it: bin/hio then passes
#                         HIO_NAMED_APP=pickle, taken from its command line only, never from a setting.
#   HIO_PICKLE_SEND       ax (default, also when empty) or paste: bring Pickle to the front, paste through the
#                         clipboard, and put the front app, the pointer, and the clipboard back. Any other value refuses.
#   HIO_PICKLE_APP_ID     Pickle bundle id                                   default com.pickle.desktop
#   HIO_OSA_TIMEOUT       seconds one script may run before it is killed     default 30, at least 20
#   HIO_OSASCRIPT         replaces osascript in tests
#   HIO_PICKLE_DRY_RUN    for checking a Mac: send does everything except pressing Send, clears the box, and answers
#                         error:dry-run (nothing is sent)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
APP_ID=${HIO_PICKLE_APP_ID:-com.pickle.desktop}
OSA=${HIO_OSASCRIPT:-osascript}
# only the exact word yes turns it on; 1, true, YES, on, and anything else leave it off
ON=""; [ "${HIO_PICKLE_MAIN_CHAT:-}" != yes ] || ON=setting
# a call that named Pickle with --app on the hio command line: the user chose Pickle for this request (bin/hio sets it)
[ -n "$ON" ] || [ "${HIO_NAMED_APP:-}" != pickle ] || ON=named
WAY=${HIO_PICKLE_SEND:-ax}; case $WAY in ax|paste) ;; *) WAY="" ;; esac   # "": a value that is refused

# state <tag>: the file where read keeps what it needs between reads of one request (when it was sent, how often the
# window was shown), in a folder only this user can use; empty when there is no such folder
state() {
  local d="${TMPDIR:-/tmp}"; d="${d%/}/hio-pickle-$(id -u)"
  [[ ${1:-} =~ ^[A-Za-z0-9._-]+$ ]] || return 0
  [ -e "$d" ] || mkdir -m 700 "$d" 2>/dev/null || return 0
  [ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ] || return 0
  find "$d" -name '*.json' -type f -mtime +2 -delete 2>/dev/null || true   # left over by requests never read to the end
  printf '%s/%s.json' "$d" "$1"
}

TIMEOUT=${HIO_OSA_TIMEOUT:-30}
[[ $TIMEOUT =~ ^[1-9][0-9]*$ ]] || TIMEOUT=30
MIN_TIMEOUT=20; raised=""
if [ "$OSA" = osascript ] && [ "$TIMEOUT" -lt "$MIN_TIMEOUT" ]; then raised=$TIMEOUT; TIMEOUT=$MIN_TIMEOUT; fi
raised_note() { [ -z "$raised" ] || printf 'HIO_OSA_TIMEOUT=%s is below the minimum of %ss; using %ss' "$raised" "$MIN_TIMEOUT" "$TIMEOUT"; }

# js <args...>: run pickle.js with a time limit, in its own process group; on the limit prints error:timeout
js() {
  local out rc
  set +e
  # shellcheck disable=SC2016  # perl code, not shell
  out=$(perl -e '
    my $t = shift; my $p = fork; defined $p or exit 127;
    if (!$p) { setpgrp(0, 0); exec @ARGV or exit 127 }
    $SIG{ALRM} = sub { kill "KILL", -$p; kill "KILL", $p; exit 142 };
    alarm $t; waitpid($p, 0); alarm 0;
    exit($? & 127 ? 128 + ($? & 127) : $? >> 8);' "$TIMEOUT" "$OSA" -l JavaScript "$here/pickle.js" "$@" 2>&1)
  rc=$?
  set -e
  if [ "$rc" = 142 ]; then echo "error:timeout"; else printf '%s\n' "$out"; fi
}

code() { # map pickle.js output (first line) to an interface result code
  case $1 in
    *"-1719"*|*"-25211"*|*assistive*|*"보조 접근"*|*"손쉬운 사용"*) echo error:accessibility ;;
    busy:frontmost|busy:slow) echo "$1" ;;
    busy:user-active) echo busy:slow ;;   # the core waits and tries again, as for slow
    ready|sent|uncertain|uncertain:*|waiting|waiting:*|partial|error:*) echo "$1" ;;
    *) echo error:unexpected ;;
  esac
}

off() { echo "error:main-chat-off"; exit 0; }

cmd=${1:-}; shift || true
case $cmd in
  about)
    if [ -n "$ON" ]; then echo "Pickle (unofficial): types into and reads the user's main Pickle chat ($([ "$ON" = named ] && echo 'named with --app pickle for this call' || echo 'HIO_PICKLE_MAIN_CHAT=yes')); script time limit ${TIMEOUT}s${raised:+ ($(raised_note))}"
    else echo "Pickle (unofficial): off until a request names it with --app pickle, or HIO_PICKLE_MAIN_CHAT=yes (hio would use the user's main Pickle chat)"; fi ;;
  template) cat "$here/reply.md" ;;
  status)
    [ -n "$ON" ] || off
    r=$(js status "$APP_ID"); c=$(code "${r%%$'\n'*}")
    echo "$c"
    [ "$c" != ready ] || printf '%s\n' "$r" | grep -E '^(frontmost|input)=' || true ;;
  open)
    # The main chat is there while Pickle shows its window; nothing is opened or changed.
    [ -n "$ON" ] || off
    r=$(js status "$APP_ID"); c=$(code "${r%%$'\n'*}"); echo "$c" ;;
  send)
    [ -n "$ON" ] || off
    # pickle.js writes "pressing" to the marker right before its last check; it empties it again if that check fails,
    # so a marker left means Send may have been pressed: any failure is then uncertain.
    mark=$(mktemp); trap 'rm -f "$mark"' EXIT
    mode=real; [ -z "${HIO_PICKLE_DRY_RUN:-}" ] || mode=dry
    [ -n "$WAY" ] || { echo "error:send-mode"; exit 0; }
    # the request line "[hio request <tag>]" names the request, for read's record
    tag=$(head -n 1 "${1:?send <file>}" 2>/dev/null | sed -n 's/^\[hio request \([A-Za-z0-9._-]*\)\]$/\1/p' || true)
    r=$(js send "$APP_ID" "$1" "$mark" "$TIMEOUT" "$here" "$mode" "$WAY" "$(state "$tag")")
    c=$(code "${r%%$'\n'*}")
    if [ -s "$mark" ] && [ "$c" != sent ]; then case $c in uncertain*) ;; *) c="uncertain:${c#error:}" ;; esac; fi
    echo "$c"
    # for the record: what showed it went out, whether the clipboard and the front app came back, how long it took
    f=$(printf '%s\n' "$r" | sed 1d | grep -E '^(by|clipboard|front|focus-ms|window)=[a-z0-9-]+$' || true)
    # other answers are one line (docs/adapters.md); their fields go to standard error, for someone checking by hand
    case $c in sent|uncertain*) [ -z "$f" ] || printf '%s\n' "$f" ;; *) [ -z "$f" ] || printf '%s\n' "$f" | sed 's/^/pickle: /' >&2 ;; esac ;;
  read)
    [ -n "$ON" ] || off
    tag=${1:?read <tag>}
    r=$(js read "$APP_ID" "$tag" "$here" "$(state "$tag")")
    head=${r%%$'\n'*}
    case $head in
      reply|reply$'\t'*) printf '%s\n' "$r" ;;
      *)
        c=$(code "${head%%$'\t'*}"); f=${head#"${head%%$'\t'*}"}
        # -1719 also comes when an element vanishes while Pickle is still writing; only a missing permission is final
        if [ "$c" = error:accessibility ] && [ "$(js trusted | head -n 1)" = trusted ]; then c=waiting:read-interrupted; f=""; fi
        echo "$c$f" ;;
    esac ;;
  preflight)
    if [ "$OSA" = osascript ] && { [ "$(uname -s)" != Darwin ] || ! command -v osascript >/dev/null; }; then
      echo "fail macos hio drives Mac apps; run it on macOS."; exit 0
    fi
    echo "ok macos"
    [ -z "$raised" ] || echo "ok time-limit ($(raised_note))"
    if [ -z "$ON" ]; then
      echo "fail main-chat Pickle has no conversation hio can use on its own, so hio would type into your main Pickle chat and read it (it reads only its own request and the reply after it). To allow that for one request, name Pickle with --app pickle on the command (hio ask --app pickle); to allow it for every request, set HIO_PICKLE_MAIN_CHAT=yes (exactly yes) in ~/.config/hio/config."
      exit 0
    fi
    echo "ok main-chat-allowed"
    [ -n "$WAY" ] || { echo "fail send-mode HIO_PICKLE_SEND is '${HIO_PICKLE_SEND}'; it must be exactly ax (the default) or paste."; exit 0; }
    echo "ok send-mode ($WAY)"
    r=$(js preflight "$APP_ID")
    case ${r%%$'\n'*} in
      ok\ *|fail\ *) ;;
      *) echo "fail check could not run the Pickle check ($(code "${r%%$'\n'*}")): $("$0" explain "$(code "${r%%$'\n'*}")")"; exit 0 ;;
    esac
    printf '%s\n' "$r" | while read -r st name detail; do
      if [ "$st" = ok ]; then echo "ok $name${detail:+ ($detail)}"; continue; fi
      case $name in
        installed) echo "fail installed Install the Pickle Mac app and sign in (bundle id $APP_ID; another id: set HIO_PICKLE_APP_ID)." ;;
        running) echo "fail running Open Pickle and sign in. hio never starts it for you." ;;
        accessibility) echo "fail accessibility Turn on Accessibility for the app that runs hio (Terminal, iTerm, or your agent app): System Settings > Privacy & Security > Accessibility. Restart that app afterwards." ;;
        window)
          case $detail in
            minimized) echo "fail window Pickle's window is minimized; hio does not restore it. Click Pickle in the Dock so its window is open (it may stay behind other windows)." ;;
            *) echo "fail window Pickle shows no chat window with an input box. Click Pickle in the Dock so its window is open (it may stay behind other windows)." ;;
          esac ;;
        main-chat)
          case $detail in
            not-shown) echo "fail main-chat Pickle shows another conversation. Click the main chat (기본 채팅) in Pickle's sidebar; hio never switches conversations itself." ;;
            *) echo "fail main-chat The main chat button (기본 채팅) was not found in Pickle's sidebar. A Pickle update may have changed its window." ;;
          esac ;;
        input) echo "fail input Pickle's input box was not found, or more than one was. Show the main chat in Pickle." ;;
        *) echo "fail $name $detail" ;;
      esac
    done ;;
  explain)
    if [ "${2:-}" = read ]; then
      sent="The request was already sent; do not send it again."
      case ${1#error:} in
        accessibility) echo "Accessibility permission is missing, so the reply could not be read. $sent Enable the app that runs this command in System Settings > Privacy & Security > Accessibility, then wait for the reply." ;;
        app-not-running) echo "Pickle is not running, so the reply could not be read. $sent Open Pickle, then wait for the reply." ;;
        no-window) echo "Pickle shows no chat window, so the reply could not be read. $sent Click Pickle in the Dock, then wait for the reply." ;;
        main-chat-not-found) echo "the main chat was not found in Pickle, so the reply could not be read. $sent Show the main chat (기본 채팅), then wait for the reply." ;;
        main-chat-off) echo "HIO_PICKLE_MAIN_CHAT is not yes and Pickle was not named with --app pickle, so the main Pickle chat was not read. $sent Run wait again with --app pickle (or set HIO_PICKLE_MAIN_CHAT=yes again), then wait for the reply." ;;
        timeout) echo "reading Pickle did not finish within ${TIMEOUT}s. $sent Check that Pickle responds, then wait for the reply." ;;
        window-minimized|waiting:window-minimized) echo "Pickle's window is minimized, and hio does not restore a window you minimized; Pickle may not bring the reply in until its window is shown. $sent Click Pickle in the Dock (or wait for the reply there), then wait again." ;;
        *) "$0" explain "$1" ;;
      esac
      exit 0
    fi
    case ${1:-} in
      busy:slow|slow) echo "the keyboard or mouse was in use, or there was not enough time left to press Send, so nothing was sent (any text hio put in the box was cleared). Wait a moment without typing, then run again." ;;
      busy:*|frontmost) echo "Pickle was the frontmost app, so nothing was typed (you may be using it). Switch to another app and run again." ;;
      send-mode) echo "HIO_PICKLE_SEND is '${HIO_PICKLE_SEND:-}', which is neither ax nor paste, so nothing was sent. Set it to ax (the default: Pickle stays where it is) or paste (Pickle comes to the front for about two seconds), or remove it." ;;
      input-not-set) echo "Pickle's input box did not take the request, so nothing was sent (the box is empty). Look at Pickle, then run again." ;;
      input-not-set-not-cleared) echo "Pickle's input box did not take the request exactly, so nothing was sent, but part of it may be in the box. Clear it in Pickle before running again." ;;
      window-minimized) echo "Pickle's window is minimized, and hio does not restore a window you minimized, so nothing was sent. Click Pickle in the Dock so its window is open (it may stay behind other windows), then run again." ;;
      error:*) "$0" explain "${1#error:}" ;;
      main-chat-off) echo "the Pickle adapter is off: Pickle has no conversation of its own for hio, so it would use your main Pickle chat. To allow that for one request, name Pickle with --app pickle; for every request, set HIO_PICKLE_MAIN_CHAT=yes (exactly yes; other values such as 1 or true leave it off) in ~/.config/hio/config. Nothing was sent or read." ;;
      accessibility) echo "Accessibility permission is missing. Enable the app that runs this command (Terminal, iTerm, your agent app) in System Settings > Privacy & Security > Accessibility, then run again." ;;
      app-not-running) echo "Pickle is not running. Open Pickle and sign in, then run again (bundle id $APP_ID; change it with HIO_PICKLE_APP_ID)." ;;
      no-window) echo "Pickle shows no chat window with an input box. Click Pickle in the Dock so its window is open, then run again." ;;
      main-chat-not-found) echo "the main chat button (기본 채팅) was not found in Pickle's sidebar, so nothing was sent. A Pickle update may have changed its window." ;;
      frontmost-not-cleared|slow-not-cleared|main-chat-not-shown-not-cleared) echo "nothing was sent, but the message may still be in Pickle's input box. Clear it in Pickle before running again." ;;
      main-chat-not-shown) echo "Pickle shows another conversation, so nothing was sent. Click the main chat (기본 채팅) in Pickle, then run again." ;;
      input-not-found|input-not-unique) echo "Pickle's input box was not found (or more than one was), so nothing was sent. Show the main chat in Pickle, then run again." ;;
      input-not-empty) echo "Pickle's input box already has text, which may be a draft, so nothing was typed. Send or clear it in Pickle, then run again." ;;
      send-button-not-found-not-cleared) echo "nothing was sent, but the message may still be in Pickle's input box. Clear it in Pickle before running again." ;;
      send-button-not-found) echo "the Send button next to Pickle's input box was not found, so nothing was sent (the box was cleared). A Pickle update may have changed its window." ;;
      input-changed) echo "Pickle's input box changed before Send was pressed, so nothing was sent and the box was left as it is. Someone may be typing in Pickle; look at it, then run again." ;;
      activate-failed) echo "Pickle could not be brought to the front, so nothing was typed. Run again." ;;
      focus-not-input) echo "after clicking Pickle's input box, the focus was not in it, so nothing was typed. Look at Pickle (a dialog may be open), then run again." ;;
      paste-failed) echo "pasting into Pickle's input box did not work, so nothing was sent (the box was cleared). Run again." ;;
      paste-failed-not-cleared|user-active-not-cleared) echo "nothing was sent, but text hio pasted may still be in Pickle's input box. Clear it in Pickle before running again." ;;
      clipboard-unsaveable) echo "the clipboard holds something hio cannot save and put back exactly (for example a file promise), so nothing was typed and the clipboard was not touched. Copy some plain text, or anything else, then run again." ;;
      clipboard-changed) echo "the clipboard changed while hio was using it (something was copied), so nothing was pasted or sent, and the newer clipboard was kept. Run again." ;;
      clipboard-write-failed) echo "hio could not put the request on the clipboard, so nothing was pasted or sent; the clipboard was put back. Run again." ;;
      clipboard-not-restored) echo "nothing was sent, but the clipboard could not be put back as it was; it may now hold the hio request. Copy what you need again." ;;
      dry-run) echo "HIO_PICKLE_DRY_RUN is set, so the message was put in the box and cleared again without pressing Send; nothing was sent." ;;
      dry-run-not-cleared) echo "HIO_PICKLE_DRY_RUN is set; nothing was sent, but the message may still be in Pickle's input box. Clear it in Pickle." ;;
      message-unreadable) echo "the message file could not be read, so nothing was sent." ;;
      script-error) echo "the Pickle script stopped with an error before sending, so nothing was sent. Look at Pickle and run again." ;;
      timeout) echo "a Pickle script did not finish within ${TIMEOUT}s and was stopped; nothing was pressed. Check that Pickle responds (HIO_OSA_TIMEOUT sets the limit), then run again." ;;
      duplicate-tag) echo "Pickle's chat shows this request twice, or two replies with its marker, so nothing was saved. Pickle did answer: look at the main Pickle chat." ;;
      reply-split) echo "Pickle's reply runs over more than one message, so it was not saved. Pickle did answer: the reply is in the main Pickle chat." ;;
      end-not-last) echo "Pickle wrote more after the end marker line, so the reply was not saved. Pickle did answer: the reply is in the main Pickle chat." ;;
      reader-missing) echo "adapters/pickle/reply.js is missing; reinstall hio." ;;
      unexpected) echo "the Pickle script returned something unexpected. Look at Pickle and run again." ;;
      *) echo "" ;;
    esac ;;
  *) echo "error:unknown-command" ;;
esac
