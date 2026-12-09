#!/bin/bash
# Publie une Release depuis ce Mac, sans runner GitHub : c'est elle que l'app Mac (native/Shared/Updater.swift),
# site/install.sh et SideStore téléchargent pour se mettre à jour.
#   npm run release              → vérifie, construit l'app Mac, l'app web et l'IPA iPhone, puis publie v<maj>.<min>.<n+1>
#   npm run release -- --no-ios  → sans l'app iPhone (plus rapide ; SideStore ne verra pas cette version)
#
# Conditions : être sur main, sans modification locale, et main poussé (la Release pointe sur ce commit, et l'updater
# compare ce commit à celui embarqué dans l'app).
# Jeton GitHub (droit « contents: write ») : GH_TOKEN ou GITHUB_TOKEN, sinon `gh auth token`, sinon celui que git
# utilise déjà pour pousser (trousseau macOS).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
REPO="MTthoas/Studio"
API="https://api.github.com/repos/$REPO"
IOS=1
[ "${1:-}" = "--no-ios" ] && IOS=0

fail() { echo "✗ $*" >&2; exit 1; }
json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s)[process.argv[1]];console.log(v??"")})' "$1"; }

echo "→ État du dépôt"
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || fail "Passe sur main (git switch main) avant de publier."
[ -z "$(git status --porcelain)" ] || fail "Modifications locales : commite ou range-les avant de publier."
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || fail "main n'est pas à jour avec origin/main (git pull, ou git push)."
SHA="$(git rev-parse HEAD)"

TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
[ -z "$TOKEN" ] && command -v gh >/dev/null && TOKEN="$(gh auth token 2>/dev/null || true)"
[ -z "$TOKEN" ] && TOKEN="$(printf 'protocol=https\nhost=github.com\n\n' | git credential fill 2>/dev/null | sed -n 's/^password=//p')"
[ -n "$TOKEN" ] || fail "Aucun jeton GitHub : exporte GH_TOKEN (droit contents: write sur $REPO)."
gh_api() { curl -fsS -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "$@"; }

LATEST="$(gh_api "$API/releases/latest" 2>/dev/null || echo '{}')"
LAST_TAG="$(printf '%s' "$LATEST" | json tag_name)"
LAST_SHA="$(printf '%s' "$LATEST" | json target_commitish)"
[ "$LAST_SHA" = "$SHA" ] && fail "Ce commit est déjà publié ($LAST_TAG)."
MAJMIN="$(node -p "require('./package.json').version.split('.').slice(0, 2).join('.')")"
N="${LAST_TAG##*.}"; [[ "$N" =~ ^[0-9]+$ ]] || N=0
VERSION="$MAJMIN.$((N + 1))"
TAG="v$VERSION"
echo "  $LAST_TAG → $TAG ($(git log -1 --format='%h %s'))"

OUT="$ROOT/native/build/release"
rm -rf "$OUT" && mkdir -p "$OUT"

echo "→ Vérifications et app web"
npm ci --no-audit --no-fund --silent
npm run -s verify
(cd dist && zip -qr "$OUT/Studio-web.zip" . -x '*.map')

echo "→ App Mac (universelle, signature ad hoc comme les Releases précédentes)"
STUDIO_ADHOC=1 STUDIO_ARCHS="arm64 x86_64" ./native/build-mac.sh
codesign --verify --deep --strict native/build/Studio.app
ditto -c -k --keepParent native/build/Studio.app "$OUT/Studio-macOS.zip"
ASSETS=("$OUT/Studio-macOS.zip" "$OUT/Studio-web.zip")

if [ "$IOS" = 1 ]; then
  echo "→ App iPhone (appareil, non signée)"
  command -v xcodegen >/dev/null || brew install xcodegen
  (
    cd native
    rm -rf build/web && mkdir -p build/web && cp -R ../dist/. build/web/ && find build/web -name '*.map' -delete
    xcodegen generate --spec project.yml --quiet
    xcodebuild -project Studio.xcodeproj -scheme Studio -configuration Release \
      -sdk iphoneos -destination 'generic/platform=iOS' \
      -derivedDataPath build/dd CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
      MARKETING_VERSION="$VERSION" CURRENT_PROJECT_VERSION="$((N + 1))" -quiet build
  )
  IOS_APP="native/build/dd/Build/Products/Release-iphoneos/Studio.app"
  [ -d "$IOS_APP" ] || fail "$IOS_APP introuvable"
  mkdir -p "$OUT/ipa/Payload" && cp -R "$IOS_APP" "$OUT/ipa/Payload/"
  (cd "$OUT/ipa" && zip -qry "$OUT/Studio-iOS.ipa" Payload)
  node scripts/sidestore-source.ts "$VERSION" "$OUT/Studio-iOS.ipa" > "$OUT/apps.json"
  ASSETS+=("$OUT/Studio-iOS.ipa" "$OUT/apps.json")
fi

echo "→ Publication de $TAG"
BODY="$(TAG="$TAG" SHA="$SHA" node -e 'console.log(JSON.stringify({tag_name:process.env.TAG,target_commitish:process.env.SHA,name:"Studio "+process.env.TAG,generate_release_notes:true}))')"
REL="$(gh_api -X POST "$API/releases" -d "$BODY")"
UPLOAD="$(printf '%s' "$REL" | json upload_url)"; UPLOAD="${UPLOAD%%\{*}"
for f in "${ASSETS[@]}"; do
  echo "  ↑ $(basename "$f")"
  gh_api -X POST -H "Content-Type: application/octet-stream" --data-binary "@$f" "$UPLOAD?name=$(basename "$f")" >/dev/null
done
echo "✓ $(printf '%s' "$REL" | json html_url)"
echo "  Les apps Mac installées la proposeront à leur prochaine vérification (au lancement, puis toutes les 6 h)."
