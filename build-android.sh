#!/bin/sh
# Собирает stories-android.js: один файл (core.js + stories.js) для DeepSeek Harness на Android.
set -eu
cd "$(dirname "$0")"
{
  echo '#!/usr/bin/env node'
  echo '// Собрано из core.js и stories.js скриптом build-android.sh. Не править вручную.'
  echo "'use strict';"
  echo 'const __put23core = (function () { const module = { exports: {} }; const exports = module.exports;'
  cat core.js
  echo '; return module.exports; })();'
  sed -e '1{/^#!/d}' -e "s#require('./core.js')#__put23core#" stories.js
} > stories-android.js
