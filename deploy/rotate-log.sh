#!/bin/sh
# Keep a log from growing for ever: past 5 MB it becomes <log>.1 (replacing the last one) and a new one starts.
# The services run this before each run; systemd opens the log afresh for every command it starts.
f=$1
max=${2:-5000000}
if [ -f "$f" ] && [ "$(stat -c %s "$f")" -gt "$max" ]; then
    mv -f "$f" "$f.1"
fi
exit 0
