#!/bin/sh
# Prints what CHANGELOG.md says of a version, without its heading, for the release on GitHub:
#
#   .github/scripts/release-notes.sh 1.0.0
#
# It fails where the version has no section there, nothing in it, or a TODO left: a release says what
# changed, or it does not go out.
set -eu
version=${1:?usage: release-notes.sh <version>}
changelog=$(dirname "$0")/../../CHANGELOG.md
notes=$(awk -v version="$version" '
  /^## / { inside = ($2 == version); next }
  inside
' "$changelog")
if [ -z "$(printf '%s' "$notes" | tr -d '[:space:]')" ]; then
  echo "CHANGELOG.md says nothing of $version: it needs a section \"## $version\"" >&2
  exit 1
fi
if printf '%s' "$notes" | grep -q TODO; then
  echo "What CHANGELOG.md says of $version still has a TODO" >&2
  exit 1
fi
printf '%s\n' "$notes"
