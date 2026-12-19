#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
export HIO_CONFIG="$tmp/config" HIO_WORKDIR="$tmp/work" HIO_OSASCRIPT="$tmp/osa"
export HIO_APP=dots HIO_NAMED_APP=dots HIO_OSA_TIMEOUT=1
cat > "$tmp/osa" <<'EOF'
#!/bin/bash
touch "$HIO_WORKDIR.called"
case $4 in
  status) printf 'ready\nfrontmost=no\ninput=empty\n' ;;
  read) echo waiting ;;
  send)
    if [ "${PRESS:-}" = yes ]; then echo pressing > "$7"; fi
    if [ "$RESULT" = timeout ]; then sleep 5; fi
    echo "$RESULT" ;;
esac
EOF
chmod +x "$tmp/osa"
blocked() {
  local rc=0
  bin/hio check "$@" >/dev/null 2>&1 || rc=$?
  [ "$rc" = 6 ] && [ ! -f "$HIO_WORKDIR.called" ] || exit 1
}
for value in no YES true 1 ''; do HIO_DOTS_ENABLED=$value blocked --app dots; done
printf 'HIO_DOTS_ENABLED=yes\nHIO_NAMED_APP=dots\n' > "$HIO_CONFIG"
unset HIO_DOTS_ENABLED
blocked
bin/hio check --app dots >/dev/null
export HIO_DOTS_ENABLED=yes
ad=adapters/dots/adapter.sh
for code in error:draft error:frontmost error:input error:cancelled error:dot-view timeout; do
  [ "$(RESULT=$code "$ad" send msg)" = "error:${code#error:}" ]
  [ "$(PRESS=yes RESULT=$code "$ad" send msg)" = "uncertain:${code#error:}" ]
done
for code in sent uncertain:press uncertain:input; do
  [ "$(PRESS=yes RESULT=$code "$ad" send msg)" = "$code" ]
done
[ "$(RESULT=bad "$ad" send msg)" = uncertain:unexpected ]
node tests/dots.js
# A failed send must direct the user to the open chat.
rc=0
out=$(printf 'test\n' | RESULT=uncertain:press bin/hio ask --app dots 2>&1) || rc=$?
[ "$rc" = 5 ]
grep -q 'check the dots conversation' <<<"$out"
