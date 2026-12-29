#!/bin/sh
# Rebuilds public/java/hevanti-runner.jar from HevantiRunner.java (needs a JDK 11+ on the machine).
# The jar runs in the browser through CheerpJ (Java 17 runtime), so it targets Java 11 bytecode.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
tmp=$(mktemp -d)
javac --release 11 -nowarn -d "$tmp" "$here/HevantiRunner.java" "$here/LoopGuard.java"
mkdir -p "$root/public/java"
(cd "$tmp" && jar --create --file "$root/public/java/hevanti-runner.jar" --date=2026-12-29T00:00:00Z .)
rm -r "$tmp"
echo "built $root/public/java/hevanti-runner.jar"
