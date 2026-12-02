#!/bin/sh
# Lance l'app Mac construite (native/build/Studio.app) avec un faux dossier personnel : elle n'écrit jamais dans
# les vrais réglages ni les vraies données de Studio. Utilisable depuis la bulle d'un agent (qui ne peut pas écrire dans ~/Library).
# Usage : native/try-mac.sh [secondes]   (arrêt automatique ; 20 par défaut). Construire avant : STUDIO_ADHOC=1 native/build-mac.sh
set -e
cd "$(dirname "$0")"
app="build/Studio.app/Contents/MacOS/Studio"
[ -x "$app" ] || { echo "App absente : lance d'abord STUDIO_ADHOC=1 native/build-mac.sh" >&2; exit 1; }
home="${TMPDIR:-/tmp}/studio-fakehome"
mkdir -p "$home/Library"
CFFIXED_USER_HOME="$home" HOME="$home" perl -e 'alarm shift; exec @ARGV' "${1:-20}" "$app"
