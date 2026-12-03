#!/bin/sh
# Copies app/ to dist/ and stamps the build sha (R6) into the <meta name="build"> and the footer.
set -eu
SHA="${1:-$(git rev-parse HEAD)}"
rm -rf dist && cp -R app dist
sed -i.bak "s/__BUILD_SHA__/$SHA/g" dist/index.html && rm dist/index.html.bak
[ -d media ] && cp -R media dist/media || true
echo "built dist/ at $SHA"
