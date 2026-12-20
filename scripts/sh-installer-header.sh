#!/bin/sh
# Xodus Nexus K @VERSION@ installer for x86_64 Linux.
# Installs to ~/.local/opt/xodus-nexus-k, adds an app-menu entry and the
# xodus-nexus-k command. Keeps the previous version for rollback.
# Usage: sh Xodus-Nexus-K-@VERSION@-x86_64.sh [--no-launch]
set -eu
version='@VERSION@'
launch=1
for arg in "$@"; do
  case "$arg" in
    --no-launch) launch=0 ;;
    -h|--help) sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done
fail() { echo "Xodus Nexus K: $*" >&2; exit 1; }
[ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] || fail "this build needs x86_64 Linux."
for tool in tar xz awk tail mktemp; do command -v "$tool" >/dev/null 2>&1 || fail "$tool is required."; done
[ -n "${HOME-}" ] || fail "HOME is not set."

data_home=${XDG_DATA_HOME:-$HOME/.local/share}
root="$HOME/.local/opt/xodus-nexus-k"
versions="$root/versions"
mkdir -p "$versions"
staging=$(mktemp -d "$versions/.install-XXXXXX")
trap 'rm -rf "$staging"' EXIT INT TERM

echo "Installing Xodus Nexus K $version…"
line=$(awk '/^__XODUS_NEXUS_K_PAYLOAD__$/ { print NR + 1; exit }' "$0")
[ -n "$line" ] || fail "the installer is damaged (no payload)."
tail -n +"$line" "$0" | xz -dc | tar -x -C "$staging" || fail "the installer is damaged (could not unpack)."
[ -x "$staging/app/xodus-nexus" ] || fail "the installer is damaged (no launcher)."

previous=$(readlink "$root/current" 2>/dev/null || true)
rm -rf "$versions/$version"
mv "$staging/app" "$versions/$version"
ln -sfn "versions/$version" "$root/current.new"
mv -T "$root/current.new" "$root/current"

# Keep the new version and the one it replaced; remove older copies and the
# AppImage that earlier releases installed here.
for dir in "$versions"/*; do
  [ -d "$dir" ] || continue
  case "versions/${dir##*/}" in "versions/$version"|"$previous") ;; *) rm -rf "$dir" ;; esac
done
rm -f "$root/Xodus-Nexus-K.AppImage" "$root"/Xodus-Nexus-K.AppImage.nexus-*

bin="$HOME/.local/bin"
mkdir -p "$bin" "$data_home/applications" "$data_home/icons/hicolor/512x512/apps"
cat > "$bin/xodus-nexus-k" <<EOF
#!/bin/sh
exec "$root/current/xodus-nexus" "\$@"
EOF
chmod 755 "$bin/xodus-nexus-k"
cp "$staging/icon.png" "$data_home/icons/hicolor/512x512/apps/xodus-nexus-k.png"
cat > "$data_home/applications/xodus-nexus-k.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Xodus Nexus K
Comment=Microsoft Store and Game Pass PC games on Linux
Exec="$root/current/xodus-nexus" %U
Icon=xodus-nexus-k
Terminal=false
Categories=Game;
StartupWMClass=xodus-nexus-k
Actions=toggle-overlay;

[Desktop Action toggle-overlay]
Name=Toggle Kilohertz overlay
Exec="$root/current/xodus-nexus" --toggle-overlay
EOF
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$data_home/applications" >/dev/null 2>&1 || true

echo "Installed Xodus Nexus K $version to $root"
echo "Open it from your app menu or run: xodus-nexus-k"
if [ "$launch" = 1 ] && { [ -n "${DISPLAY-}" ] || [ -n "${WAYLAND_DISPLAY-}" ]; }; then
  nohup "$root/current/xodus-nexus" >/dev/null 2>&1 &
fi
exit 0
__XODUS_NEXUS_K_PAYLOAD__
