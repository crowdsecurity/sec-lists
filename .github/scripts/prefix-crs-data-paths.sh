#!/usr/bin/env bash
#
# Rewrite the data file references of a versioned CRS folder so they point to
# the folder the hub installs it to.
#
# CrowdSec feeds the CRS rules to Coraza as inline directives, with the hub data
# directory as root: "@pmFromFile foo.data" is resolved as <datadir>/foo.data.
# Versioned CRS hub items install their files under <datadir>/crs/<version>/,
# so the references must become "@pmFromFile crs/<version>/foo.data".
#
# Only bare file names are rewritten, so running it twice is a no-op.
#
# Usage: prefix-crs-data-paths.sh appsec/crs/<version>

set -euo pipefail

DIR="${1:?usage: $0 appsec/crs/<version>}"
DIR="${DIR%/}"
VERSION="$(basename "$DIR")"
PREFIX="crs/$VERSION/"

for f in "$DIR"/*.conf; do
    sed -E -i.bak \
        "s#(@(pmFromFile|pmf|ipMatchFromFile|ipMatchF)[[:space:]]+)([A-Za-z0-9._-]+\.data)#\1${PREFIX}\3#g" \
        "$f"
    rm -f "$f.bak"
done

# Every referenced data file must exist in the folder
missing=0
while read -r ref; do
    if [ ! -f "$DIR/${ref#"$PREFIX"}" ]; then
        echo "::error::$ref is referenced but $DIR/${ref#"$PREFIX"} does not exist"
        missing=1
    fi
done < <(grep -ohE "@(pmFromFile|pmf|ipMatchFromFile|ipMatchF)[[:space:]]+[^ \"]+\.data" "$DIR"/*.conf | awk '{print $2}' | sort -u)

exit $missing
