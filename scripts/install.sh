#!/usr/bin/env bash
# Xodus Nexus K user installer.
#
# One-liner (once the repository is public):
#   curl -fsSL https://raw.githubusercontent.com/BounciestSky152/xodus-nexus-k/main/scripts/install.sh | bash
#
# What it does, without further input:
#   1. Installs system prerequisites with your package manager (skip with
#      XODUS_NEXUS_SKIP_DEPS=1): backend sign-in and Electron runtime libraries.
#      Rust/Cargo/protoc are not needed for the prebuilt backend.
#   2. Downloads the latest Xodus-Nexus-K-<version>-x86_64.sh from GitHub
#      Releases and verifies its SHA-512 checksum.
#   3. Runs it: installs to ~/.local/opt/xodus-nexus-k, adds the xodus-nexus-k
#      command and an app-menu entry.
#
# Environment overrides:
#   XODUS_NEXUS_SKIP_DEPS=1       do not touch system packages
#   XODUS_NEXUS_INSTALLER=<file>  run a local .sh installer instead of downloading
set -euo pipefail

REPO="BounciestSky152/xodus-nexus-k"
PREFIX="${XODUS_NEXUS_PREFIX:-$HOME/.local}"
APP_DIR="$PREFIX/opt/xodus-nexus-k"
BIN_DIR="$PREFIX/bin"
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
LOCAL_INSTALLER="${XODUS_NEXUS_INSTALLER:-}"
SKIP_DEPS="${XODUS_NEXUS_SKIP_DEPS:-0}"
AS_INSTALLER=0
[[ "${1:-}" == "--skip-deps" ]] && SKIP_DEPS=1
[[ "${1:-}" == "-h" || "${1:-}" == "--help" ]] && AS_INSTALLER=1

if [[ $AS_INSTALLER -eq 1 ]]; then
  sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
fi

log()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m -> %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[[ "$(uname -s)" == "Linux" ]] || die "This installer supports Linux only."
[[ "$(uname -m)" == "x86_64" ]] || die "Only x86_64 builds are published."
command -v curl >/dev/null || die "curl is required to run this installer."

# ---------------------------------------------------------------- system deps
install_deps() {
  local root="$1"; shift
  if [[ $EUID -eq 0 ]]; then
    "$root" "$@"
  elif command -v sudo >/dev/null; then
    sudo "$root" "$@"
  else
    warn "No sudo available; install these packages yourself: $*"
    return 0
  fi
}

if [[ $SKIP_DEPS -eq 1 ]]; then
  warn "Skipping system packages (XODUS_NEXUS_SKIP_DEPS=1)."
else
  source /etc/os-release 2>/dev/null || true
  distro="${ID:-unknown}"
  case "${ID_LIKE:-}" in
    *arch*) distro=arch ;;
    *debian*) distro=debian ;;
    *fedora*) distro=fedora ;;
  esac
  case "$distro" in
    arch)
      log "Installing prerequisites with pacman (Arch/CachyOS)…"
      install_deps pacman -S --needed --noconfirm \
        curl tar xz fuse2 \
        webkit2gtk-4.1 gtk3 nss libxtst desktop-file-utils || warn "Some packages failed to install; continuing."
      ;;
    debian)
      log "Installing prerequisites with apt (Debian/Ubuntu)…"
      install_deps apt-get update -y || true
      # Newer distributions renamed some shared libraries for the time64 ABI.
      nexus_fuse=libfuse2; nexus_gtk=libgtk-3-0; nexus_alsa=libasound2
      if apt-cache show libfuse2t64 >/dev/null 2>&1; then nexus_fuse=libfuse2t64; fi
      if apt-cache show libgtk-3-0t64 >/dev/null 2>&1; then nexus_gtk=libgtk-3-0t64; fi
      if apt-cache show libasound2t64 >/dev/null 2>&1; then nexus_alsa=libasound2t64; fi
      install_deps apt-get install -y \
        curl tar xz-utils "$nexus_fuse" libwebkit2gtk-4.1-0 \
        "$nexus_gtk" libnss3 libxtst6 "$nexus_alsa" desktop-file-utils || warn "Some packages failed to install; continuing."
      ;;
    fedora)
      log "Installing prerequisites with dnf (Fedora)…"
      install_deps dnf install -y \
        curl tar xz fuse \
        webkit2gtk4.1 gtk3 nss libXtst alsa-lib desktop-file-utils || warn "Some packages failed to install; continuing."
      ;;
    *)
      warn "Unknown distribution '$distro'; install these before first run:"
      warn "  curl tar xz fuse2 webkit2gtk-4.1 gtk3 nss libxtst"
      ;;
  esac
fi

# ------------------------------------------------------------------ Installer
# Releases ship a self-extracting Xodus-Nexus-K-<version>-x86_64.sh that installs
# to ~/.local/opt/xodus-nexus-k, the xodus-nexus-k command and the app-menu entry.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if [[ -n "$LOCAL_INSTALLER" ]]; then
  [[ -f "$LOCAL_INSTALLER" ]] || die "XODUS_NEXUS_INSTALLER points to a missing file: $LOCAL_INSTALLER"
  installer="$LOCAL_INSTALLER"
else
  log "Finding the latest release…"
  release_json="$(curl -fsSL --max-time 30 "https://api.github.com/repos/$REPO/releases/latest" \
    || die "Could not reach GitHub. Check your connection, or download the installer from https://github.com/$REPO/releases")"
  download_url="$(printf '%s\n' "$release_json" \
    | grep -o '"browser_download_url": *"[^"]*x86_64\.sh"' \
    | head -n1 | sed 's/.*"\(https[^"]*\)".*/\1/')"
  [[ -n "$download_url" ]] || die "No installer found in the latest release."
  installer="$work/$(basename "$download_url")"
  log "Downloading $(basename "$download_url")…"
  curl -fSL --retry 3 --max-time 600 -o "$installer" "$download_url"
  curl -fsSL --retry 3 --max-time 30 -o "$installer.sha512sum" "$download_url.sha512sum"
  (cd "$work" && sha512sum -c "$(basename "$installer").sha512sum" >/dev/null) || die "Checksum verification failed."
fi
sh "$installer" --no-launch

case ":$PATH:" in
  *":$BIN_DIR:"*) : ;;
  *) warn "Add $BIN_DIR to PATH to run 'xodus-nexus-k' from a terminal (usually already in ~/.profile)." ;;
esac

log "Xodus Nexus K installed."
cat <<'EOF'

First run:
  1. Start Xodus Nexus K from your application menu (or: xodus-nexus-k).
  2. In Settings -> Xodus backend, click Install backend.
     This downloads and verifies our patched, prebuilt Xodus backend; no compiler needed.
  3. In Settings -> Nexus runtime, click Install Nexus runtime.
     This downloads our prebuilt runtime from GitHub Releases - no login,
     no compilation. The upstream snapshot and local source-build options are
     under Advanced / Diagnostics and are not needed for normal installation.
  4. Sign in via Xodus, then browse the Store and install your games.
EOF
