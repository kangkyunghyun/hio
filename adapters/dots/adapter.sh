#!/usr/bin/env bash
# ChatGPT for Mac, open Dot conversation only.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
OSA=${HIO_OSASCRIPT:-osascript}
# ChatGPT.app on macOS uses this bundle ID for the app that includes Dot.
APP_ID=com.openai.codex
TIMEOUT=${HIO_OSA_TIMEOUT:-30}
[[ $TIMEOUT =~ ^[1-9][0-9]*$ ]] || TIMEOUT=30
js() {
  local out rc
  set +e
  # shellcheck disable=SC2016  # perl code, not shell
  out=$(perl -e '
    my $t = shift; my $p = fork; defined $p or exit 127;
    if (!$p) { setpgrp(0, 0); exec @ARGV or exit 127 }
    $SIG{ALRM} = sub { kill "KILL", -$p; kill "KILL", $p; exit 142 };
    alarm $t; waitpid($p, 0); alarm 0;
    exit($? & 127 ? 128 + ($? & 127) : $? >> 8);' "$TIMEOUT" "$OSA" -l JavaScript "$here/dots.js" "$@" 2>/dev/null)
  rc=$?
  set -e
  if [ "$rc" = 142 ]; then echo "error:timeout"; else printf '%s\n' "$out"; fi
}

explain() {
  case $1 in
    *off) echo "Set HIO_DOTS_ENABLED=yes and name --app dots for one request." ;;
    *accessibility) echo "Grant Accessibility to the app running hio in System Settings." ;;
    *dot-view) echo "Show Dot in a single unminimized ChatGPT window with its message editor visible." ;;
    *timeout) echo "Check that ChatGPT responds and that Dot is still open." ;;
    *app-not-running) echo "Open ChatGPT for Mac, sign in and show Dot." ;;
    *) echo "Check the Dot conversation and composer in a single ChatGPT window ($1)." ;;
  esac
}
cmd=${1:-}
case $cmd in
  about) echo "ChatGPT Dot (unofficial, requires HIO_DOTS_ENABLED=yes and --app dots)"; exit ;;
  template) cat "$here/reply.md"; exit ;;
  explain)
    if [ "${3:-}" = read ]; then printf 'Already sent. Do not resend. '; fi
    explain "$2"; exit ;;
esac
if [ "${HIO_DOTS_ENABLED:-}" != yes ] || [ "${HIO_NAMED_APP:-}" != dots ]; then
  if [ "$cmd" = preflight ]; then echo "fail opt-in $(explain off)"; else echo error:off; fi
  exit 0
fi
if [ "$OSA" = osascript ] && [ "$TIMEOUT" -lt 20 ]; then TIMEOUT=20; fi
case $cmd in
  preflight|status|open)
    if [ "$cmd" = preflight ] && [ "$OSA" = osascript ]; then
      if [ "$(uname -s)" != Darwin ] || ! command -v osascript >/dev/null; then
        echo "fail macos Run hio on macOS with osascript."; exit 0
      fi
      echo "ok macos"
    fi
    r=$(js status "$APP_ID")
    code=${r%%$'\n'*}
    case $code in ready|error:*) ;; *) code=error:unexpected ;; esac
    if [ "$cmd" = preflight ]; then
      if [ "$code" = ready ]; then printf 'ok opt-in\nok running\nok accessibility\nok dot-window\nok composer\n'
      else echo "fail dot $(explain "$code")"; fi
    elif [ "$cmd" = status ] && [ "$code" = ready ]; then printf '%s\n' "$r"
    else echo "$code"; fi ;;
  send)
    mark=$(mktemp); trap 'rm -f "$mark"' EXIT
    r=$(js send "$APP_ID" "$2" "$mark" "$TIMEOUT")
    case $r in
      sent|uncertain:*) echo "$r" ;;
      error:*) if [ -s "$mark" ]; then echo "uncertain:${r#error:}"; else echo "$r"; fi ;;
      *) echo uncertain:unexpected ;;
    esac ;;
  read)
    r=$(js read "$APP_ID" "$2")
    case ${r%%$'\n'*} in reply|error:*|waiting|partial) printf '%s\n' "$r" ;; *) echo error:unexpected ;; esac ;;
  *) echo error:unknown-command ;;
esac
