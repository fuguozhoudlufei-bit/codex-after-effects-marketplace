#!/bin/sh
set -eu
if [ "$(/usr/bin/uname -s)" != Darwin ]; then
    echo 'After Effects Pro currently supports macOS.' >&2
    exit 1
fi
plugin_dir=$(CDPATH= cd "$(/usr/bin/dirname "$0")/.." && pwd -P)
# Finder-launched clients may lack the shell's PATH. Skip missing or broken Node installations.
path_node=$(command -v node || true)
for node_bin in "$path_node" /usr/local/bin/node /opt/homebrew/bin/node; do
    [ -n "$node_bin" ] && [ -x "$node_bin" ] || continue
    if "$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' >/dev/null 2>&1; then
        exec "$node_bin" "$plugin_dir/runtime/enhanced/server.mjs"
    fi
done
echo 'After Effects Pro needs Node.js 22 or later. Install Node, reopen Codex, and try again.' >&2
exit 1
