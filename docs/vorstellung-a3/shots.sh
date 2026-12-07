#!/usr/bin/env bash
# screenshots of the four pages into the given folder (to look at the layout)
cd "$(dirname "$0")" && node build.mjs || exit 1
OUT=$(cygpath -w "$1")
for n in 1 2 3 4; do "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --hide-scrollbars --window-size=1123,1700 "--screenshot=$OUT\poster$n.png" "file:///$(cygpath -m "$PWD")/plakat.html?p=$n" >/dev/null 2>&1; done
