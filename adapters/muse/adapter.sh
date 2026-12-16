#!/usr/bin/env bash
# hio adapter for the Muse Mac app by Meta (unofficial; not affiliated with Meta). Interface: docs/adapters.md.
# Muse has no conversation hio could use on its own, so this adapter types into the user's main Muse chat and reads
# it. It does nothing until the user turns that on. Settings (environment only; the core exports config file values):
#   HIO_MUSE_MAIN_CHAT  exactly yes: allow hio to use the main Muse chat for every request (any other value: no).
#                       Without it, only a call that names Muse (hio ... --app muse) uses it: bin/hio then passes
#                       HIO_NAMED_APP=muse, taken from its command line only, never from a setting.
#   HIO_MUSE_SEND       keys (the default when not set): Muse stays where it is; the request goes to Muse's process as
#                       key events, and the send switches to paste in the same attempt when that cannot be used.
#                       paste: always bring Muse to the front and paste through the clipboard. Any other value,
#                       the empty one too, refuses (error:send-mode), so nothing is sent.
#   HIO_MUSE_APP_ID     Muse bundle id                                       default com.meta.endo
#   HIO_OSA_TIMEOUT     seconds one script may run before it is killed       default 30, at least 20
#   HIO_OSASCRIPT       replaces osascript in tests
#   HIO_MUSE_DRY_RUN    for checking a Mac: send does everything except pressing Return, clears the box, and answers
#                       error:dry-run (nothing is sent)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
APP_ID=${HIO_MUSE_APP_ID:-com.meta.endo}
OSA=${HIO_OSASCRIPT:-osascript}
# only the exact word yes turns it on; 1, true, YES, on, and anything else leave it off
ON=""; [ "${HIO_MUSE_MAIN_CHAT:-}" != yes ] || ON=setting
# a call that named Muse with --app on the hio command line: the user chose Muse for this request (bin/hio sets it)
[ -n "$ON" ] || [ "${HIO_NAMED_APP:-}" != muse ] || ON=named
WAY=${HIO_MUSE_SEND-keys}; case $WAY in keys|paste) ;; *) WAY="" ;; esac   # not set: keys; "" after this: a refused value (an empty one too)

# state <tag>: the file where read keeps what it needs between reads of one request (how often and when it showed the
# window), in a folder only this user can use; empty when there is no such folder
state() {
  local d="${TMPDIR:-/tmp}"; d="${d%/}/hio-muse-$(id -u)"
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

# js <args...>: run muse.js with a time limit, in its own process group; on the limit prints error:timeout
js() {
  local out rc
  set +e
  # shellcheck disable=SC2016  # perl code, not shell
  out=$(perl -e '
    my $t = shift; my $p = fork; defined $p or exit 127;
    if (!$p) { setpgrp(0, 0); exec @ARGV or exit 127 }
    $SIG{ALRM} = sub { kill "KILL", -$p; kill "KILL", $p; exit 142 };
    alarm $t; waitpid($p, 0); alarm 0;
    exit($? & 127 ? 128 + ($? & 127) : $? >> 8);' "$TIMEOUT" "$OSA" -l JavaScript "$here/muse.js" "$@" 2>&1)
  rc=$?
  set -e
  if [ "$rc" = 142 ]; then echo "error:timeout"; else printf '%s\n' "$out"; fi
}

code() { # map muse.js output (first line) to an interface result code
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
    if [ -n "$ON" ]; then echo "Muse by Meta (unofficial): types into and reads the user's main Muse chat ($([ "$ON" = named ] && echo 'named with --app muse for this call' || echo 'HIO_MUSE_MAIN_CHAT=yes')); sends by ${WAY:-nothing (HIO_MUSE_SEND is not keys or paste)}; script time limit ${TIMEOUT}s${raised:+ ($(raised_note))}"
    else echo "Muse by Meta (unofficial): off until a request names it with --app muse, or HIO_MUSE_MAIN_CHAT=yes (hio would use the user's main Muse chat)"; fi ;;
  template) cat "$here/reply.md" ;;
  status)
    [ -n "$ON" ] || off
    r=$(js status "$APP_ID"); c=$(code "${r%%$'\n'*}")
    echo "$c"
    [ "$c" != ready ] || printf '%s\n' "$r" | grep -E '^(frontmost|input)=' || true ;;
  open)
    # The main chat is always there while Muse shows its window; nothing is opened or changed.
    [ -n "$ON" ] || off
    r=$(js status "$APP_ID"); c=$(code "${r%%$'\n'*}"); echo "$c" ;;
  send)
    [ -n "$ON" ] || off
    # muse.js writes "pressing" to the marker right before it presses Return; after that any failure is uncertain.
    mark=$(mktemp); trap 'rm -f "$mark"' EXIT
    mode=real; [ -z "${HIO_MUSE_DRY_RUN:-}" ] || mode=dry
    [ -n "$WAY" ] || { echo "error:send-mode"; exit 0; }
    r=$(js send "$APP_ID" "${1:?send <file>}" "$mark" "$TIMEOUT" "$mode" "$here" "$WAY")
    c=$(code "${r%%$'\n'*}")
    if [ -s "$mark" ] && [ "$c" != sent ]; then case $c in uncertain*) ;; *) c="uncertain:${c#error:}" ;; esac; fi
    echo "$c"
    # for the record: which way it went (way=keys|paste|paste-after-keys, and why it switched), what showed it went
    # out, how many messages carry the request line, whether the clipboard and the front app came back, how long
    f=$(printf '%s\n' "$r" | sed 1d | grep -E '^(way|switched|main|focus|by|messages|type-ms|clipboard|front|focus-ms|box-height)=[a-z0-9-]+$' || true)
    # other answers are one line (docs/adapters.md); their fields go to standard error, for someone checking by hand
    case $c in sent|uncertain*) [ -z "$f" ] || printf '%s\n' "$f" ;; *) [ -z "$f" ] || printf '%s\n' "$f" | sed 's/^/muse: /' >&2 ;; esac ;;
  read)
    [ -n "$ON" ] || off
    tag=${1:?read <tag>}
    r=$(js read "$APP_ID" "$tag" "$here" "$(state "$tag")")
    head=${r%%$'\n'*}
    case $head in
      reply|reply$'\t'*) printf '%s\n' "$r" ;;
      *)
        c=$(code "${head%%$'\t'*}"); f=${head#"${head%%$'\t'*}"}
        # -1719 also comes when an element vanishes while Muse is still writing; only a missing permission is final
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
      echo "fail main-chat Muse has no conversation hio can use on its own, so hio would type into your main Muse chat and read it (it reads only its own request and the reply after it). To allow that for one request, name Muse with --app muse on the command (hio ask --app muse); to allow it for every request, set HIO_MUSE_MAIN_CHAT=yes (exactly yes) in ~/.config/hio/config. Sends leave Muse where it is when its input box has the focus inside Muse; otherwise a send brings Muse to the front for about two seconds and uses the clipboard (restored afterwards)."
      exit 0
    fi
    echo "ok main-chat"
    [ -n "$WAY" ] || { echo "fail send-mode HIO_MUSE_SEND is '${HIO_MUSE_SEND}'; it must be exactly keys (the default) or paste."; exit 0; }
    echo "ok send-mode ($WAY)"
    r=$(js preflight "$APP_ID")
    case ${r%%$'\n'*} in
      ok\ *|fail\ *) ;;
      *) echo "fail check could not run the Muse check ($(code "${r%%$'\n'*}")): $("$0" explain "$(code "${r%%$'\n'*}")")"; exit 0 ;;
    esac
    printf '%s\n' "$r" | while read -r st name detail; do
      if [ "$st" = ok ]; then echo "ok $name${detail:+ ($detail)}"; continue; fi
      case $name in
        installed) echo "fail installed Install the Muse Mac app and sign in (bundle id $APP_ID; another id: set HIO_MUSE_APP_ID)." ;;
        running) echo "fail running Open Muse and sign in. hio never starts it for you." ;;
        accessibility) echo "fail accessibility Turn on Accessibility for the app that runs hio (Terminal, iTerm, or your agent app): System Settings > Privacy & Security > Accessibility. Restart that app afterwards." ;;
        window) echo "fail window Muse shows no chat window. Click Muse in the Dock so its window is open (it may stay behind other windows)." ;;
        input)
          case $detail in
            unknown-language) echo "fail input Muse's input box was found but its labels are not in a language hio knows (English or Korean). Set Muse to English or Korean." ;;
            *) echo "fail input Muse's input box was not found in its window. Show the main chat in Muse (not a side chat or another page)." ;;
          esac ;;
        messages) echo "fail messages Muse's message list was not found. Show the main chat in Muse." ;;
        *) echo "fail $name $detail" ;;
      esac
    done ;;
  explain)
    if [ "${2:-}" = read ]; then
      sent="The request was already sent; do not send it again."
      case ${1#error:} in
        accessibility) echo "Accessibility permission is missing, so the reply could not be read. $sent Enable the app that runs this command in System Settings > Privacy & Security > Accessibility, then wait for the reply." ;;
        app-not-running) echo "Muse is not running, so the reply could not be read. $sent Open Muse, then wait for the reply." ;;
        no-window) echo "Muse shows no chat window, so the reply could not be read. $sent Click Muse in the Dock, then wait for the reply." ;;
        messages-not-found) echo "Muse's message list was not found, so the reply could not be read. $sent Show the main chat in Muse, then wait for the reply." ;;
        main-chat-off) echo "HIO_MUSE_MAIN_CHAT is not yes and Muse was not named with --app muse, so the main Muse chat was not read. $sent Run wait again with --app muse (or set HIO_MUSE_MAIN_CHAT=yes again), then wait for the reply." ;;
        timeout) echo "reading Muse did not finish within ${TIMEOUT}s. $sent Check that Muse responds, then wait for the reply." ;;
        window-minimized|waiting:window-minimized) echo "Muse's window is minimized, and hio does not restore a window you minimized; Muse may not show the reply until its window is shown. $sent Click Muse in the Dock (or wait for the reply there), then wait again." ;;
        *) "$0" explain "$1" ;;
      esac
      exit 0
    fi
    case ${1:-} in
      busy:slow|slow) echo "Muse was still answering, or the keyboard or mouse was in use, so nothing was sent (any text hio typed was cleared). Wait a moment without typing, then run again." ;;
      busy:*|frontmost) echo "Muse was the frontmost app, so nothing was typed. Switch to another app and run again." ;;
      error:*) "$0" explain "${1#error:}" ;;
      main-chat-off) echo "the Muse adapter is off: Muse has no conversation of its own for hio, so it would use your main Muse chat. To allow that for one request, name Muse with --app muse; for every request, set HIO_MUSE_MAIN_CHAT=yes (exactly yes; other values such as 1 or true leave it off) in ~/.config/hio/config. Nothing was sent or read." ;;
      accessibility) echo "Accessibility permission is missing. Enable the app that runs this command (Terminal, iTerm, your agent app) in System Settings > Privacy & Security > Accessibility, then run again." ;;
      app-not-running) echo "Muse is not running. Open Muse and sign in, then run again (bundle id $APP_ID; change it with HIO_MUSE_APP_ID)." ;;
      no-window) echo "Muse shows no chat window. Click Muse in the Dock so its window is open, then run again." ;;
      input-not-found|input-not-unique) echo "Muse's input box was not found (or more than one was). Show the main chat in Muse, then run again. If it keeps failing, a Muse update may have changed its window." ;;
      input-not-empty) echo "Muse's input box already has text, which may be a draft, so nothing was typed. Send or clear it in Muse, then run again." ;;
      input-unreadable) echo "could not tell whether Muse's input box is empty, so nothing was typed. Look at Muse, then run again." ;;
      activate-failed) echo "Muse could not be brought to the front, so nothing was typed. Run again." ;;
      focus-not-input) echo "after clicking Muse's input box, the focus was not in it, so nothing was typed. Look at Muse (a dialog may be open), then run again." ;;
      paste-failed) echo "pasting into Muse's input box did not work, so nothing was sent (the box was cleared). Run again." ;;
      input-changed) echo "Muse's input box changed before Return, so Return was not pressed and the box was cleared. Run again." ;;
      input-not-exact) echo "Muse's input box did not hold the request as expected (its request line missing, or there twice), so Return was not pressed and the box was cleared. Run again." ;;
      send-mode) echo "HIO_MUSE_SEND is '${HIO_MUSE_SEND:-}', which is neither keys nor paste, so nothing was sent. Set it to keys (the default: Muse stays where it is when it can) or paste (Muse comes to the front for about two seconds each time), or remove the line (an empty value is refused too)." ;;
      keys-not-cleared|input-not-exact-not-cleared) echo "nothing was sent, but text hio typed may still be in Muse's input box. Clear it in Muse before running again." ;;
      keys-text-kept) echo "after typing in the background, Muse's input box held text that is not exactly hio's request, so hio did not delete it and sent nothing. It may be hio's request with some characters changed by Muse, or text of yours. Look at Muse's input box and clear it if it is hio's, then run again." ;;
      keys-focus-lost) echo "after typing in the background, hio could no longer prove that the caret was in Muse's input box, so it pressed no more keys and sent nothing. The request may be in Muse's input box; clear it there, then run again." ;;
      keys-late) echo "the request typed in the background reached Muse's input box late, after hio had given up on it; hio deleted it and sent nothing (nothing was pasted). Run again." ;;
      keys-unclear) echo "after typing, Muse's input box showed neither text nor empty, so nothing was sent and the box was left as it is. Look at Muse (it may be answering, or the request may be in the box); clear the box if it holds the request, then run again." ;;
      frontmost-not-cleared) echo "Muse came to the front (you may be using it) after hio typed the request into its input box, so Return was not pressed and the box was left as it is. Clear the request from Muse's input box (or send it yourself), then run again." ;;
      clipboard-unsaveable) echo "the clipboard holds something hio cannot save and put back exactly (for example a file promise), so nothing was typed and the clipboard was not touched. Copy some plain text, or anything else, then run again." ;;
      clipboard-changed) echo "the clipboard changed while hio was using it (something was copied), so nothing was pasted or sent, and the newer clipboard was kept. Run again." ;;
      clipboard-write-failed) echo "hio could not put the request on the clipboard, so nothing was pasted or sent; the clipboard was put back. Run again." ;;
      clipboard-not-restored) echo "nothing was sent, but the clipboard could not be put back as it was; it may now hold the hio request. Copy what you need again." ;;
      paste-failed-not-cleared|input-changed-not-cleared|user-active-not-cleared|slow-not-cleared) echo "nothing was sent, but text hio typed or pasted may still be in Muse's input box. Clear it in Muse before running again." ;;
      dry-run) echo "HIO_MUSE_DRY_RUN is set, so the message was put in the box and cleared again without pressing Return; nothing was sent." ;;
      dry-run-not-cleared) echo "HIO_MUSE_DRY_RUN is set; nothing was sent, but the message may still be in Muse's input box. Clear it in Muse." ;;
      message-unreadable) echo "the message file could not be read, so nothing was sent." ;;
      script-error) echo "the Muse script stopped with an error before sending, so nothing was sent. Look at Muse and run again." ;;
      timeout) echo "a Muse script did not finish within ${TIMEOUT}s and was stopped; nothing was pressed. Check that Muse responds (HIO_OSA_TIMEOUT sets the limit), then run again." ;;
      duplicate-tag) echo "Muse's chat shows this request twice, or two replies with its marker, so nothing was saved. Muse did answer: look at the main Muse chat." ;;
      reply-split) echo "Muse's reply runs over more than one message, so it was not saved. Muse did answer: the reply is in the main Muse chat." ;;
      end-not-last) echo "Muse wrote more after the end marker line, so the reply was not saved. Muse did answer: the reply is in the main Muse chat." ;;
      reply-too-large) echo "the reply has more parts than hio reads at once, so it was not saved. Muse did answer: the reply is in the main Muse chat." ;;
      reader-missing) echo "adapters/muse/reply.js is missing; reinstall hio." ;;
      unexpected) echo "the Muse script returned something unexpected. Look at Muse and run again." ;;
      *) echo "" ;;
    esac ;;
  *) echo "error:unknown-command" ;;
esac
