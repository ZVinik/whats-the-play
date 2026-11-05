#!/bin/bash
# Builds the pinned Forge release the helper links against. Everything lands in the gitignored
# vendor/ of the main checkout, even when run from a worktree: worktrees use that build directly.
# Never link vendor/ into a worktree; removing the worktree deleted the build through the link once.
# Forge is built from the official Card-Forge repository at a pinned commit, never from prebuilt bundles.
set -euo pipefail
cd "$(dirname "$(git -C "$(dirname "$0")" rev-parse --path-format=absolute --git-common-dir)")"

MAVEN_VERSION=3.9.11
FORGE_TAG=forge-2.0.15
FORGE_COMMIT=4ec5f1a2c32fa90ecb983a72b9eb47aa5c5d7676
PY=.venv/Scripts/python
[ -x "$PY" ] || PY=.venv/bin/python
mkdir -p vendor

if [ ! -x vendor/maven/bin/mvn ]; then
  url="https://archive.apache.org/dist/maven/maven-3/$MAVEN_VERSION/binaries/apache-maven-$MAVEN_VERSION-bin.zip"
  tmp=$(mktemp -d)
  curl -fsSL -o "$tmp/maven.zip" "$url"
  curl -fsSL -o "$tmp/maven.zip.sha512" "$url.sha512"
  # The .sha512 file holds only the hash, so the filename is supplied here.
  echo "$(tr -d ' \r\n' < "$tmp/maven.zip.sha512")  $tmp/maven.zip" | sha512sum -c -
  "$PY" -I -m zipfile -e "$tmp/maven.zip" "$tmp/x"
  rm -rf vendor/maven
  mv "$tmp/x/apache-maven-$MAVEN_VERSION" vendor/maven
  rm -rf "$tmp"
fi

[ -d vendor/forge ] || git clone --depth 1 --branch "$FORGE_TAG" https://github.com/Card-Forge/forge vendor/forge
[ "$(git -C vendor/forge rev-parse HEAD)" = "$FORGE_COMMIT" ] || { echo "vendor/forge is not at $FORGE_COMMIT" >&2; exit 1; }

# Official Card-Forge fix commits kept verbatim as patches on top of the pinned release (card scripts
# only, read at run time, so no rebuild is needed). pipeline/src/wtp/forge.py refuses to start the
# helper on a checkout where one is missing. An already-applied patch is skipped; a patch that fits
# neither way fails loudly instead of leaving a half-patched checkout.
for patch in "$PWD"/forge-helper/patches/*.patch; do
  if git -C vendor/forge apply --reverse --check "$patch" 2>/dev/null; then
    echo "patch already applied: $(basename "$patch")"
  elif git -C vendor/forge apply --check "$patch"; then
    git -C vendor/forge apply "$patch"
    echo "patch applied: $(basename "$patch")"
  else
    echo "patch $(basename "$patch") applies neither forwards nor backwards" >&2
    exit 1
  fi
done

# Forge's .mvn/maven.config names its settings file relative to the working directory, so Maven
# must run from vendor/forge rather than use -f from the repo root.
(cd vendor/forge && ../maven/bin/mvn -pl forge-gui-desktop -am install -DskipTests)
