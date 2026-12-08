#!/usr/bin/env bash
# plakat.html -> MuPiBox-Vorstellung-A3.pdf (four A3 pages), with Microsoft Edge
cd "$(dirname "$0")" && node build.mjs || exit 1
"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="$(cygpath -w "$PWD")\MuPiBox-Vorstellung-A3.pdf" "file:///$(cygpath -m "$PWD")/plakat.html" >/dev/null 2>&1
