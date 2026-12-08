#!/bin/sh
set -eu

APP_URL="https://dyonisus93-afk.github.io/put23-app"
DATA_DIR="$HOME/.local/share/put23"
BIN_DIR="$HOME/.local/bin"

mkdir -p "$DATA_DIR" "$BIN_DIR"

download_file() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    echo "Не найден curl или wget для скачивания файлов" >&2
    exit 1
  fi
}

download_file "$APP_URL/core.js" "$DATA_DIR/core.js"
download_file "$APP_URL/stories.js" "$DATA_DIR/stories.js"

cat > "$BIN_DIR/stories" <<'EOF'
#!/bin/sh
exec node "$HOME/.local/share/put23/stories.js" "$@"
EOF
chmod +x "$BIN_DIR/stories"

NODE_MAJOR=$(node -v 2>/dev/null | sed 's/^v//' | cut -d. -f1) || NODE_MAJOR=""
if [ -n "$NODE_MAJOR" ] && [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Предупреждение: версия Node.js ниже 18, команды могут работать некорректно." >&2
fi

echo "Установка завершена: $DATA_DIR/core.js, $DATA_DIR/stories.js, $BIN_DIR/stories"
echo ""
echo "Сохраните токен GitHub в файл:"
echo "mkdir -p ~/.config/put23 && printf '%s' 'ТОКЕН' > ~/.config/put23/token && chmod 600 ~/.config/put23/token"
echo ""
echo "Убедитесь, что ~/.local/bin добавлен в PATH. Пример для ~/.profile или ~/.bashrc:"
echo "export PATH=\"\$HOME/.local/bin:\$PATH\""
echo ""
echo "Проверка: stories show today"
