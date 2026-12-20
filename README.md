<div align="center">

<img src="assets/icon.png" width="96" alt="Xodus Nexus K" />

# Xodus Nexus K

**A console-style launcher for your Microsoft Store and Game Pass PC games on Linux with more freedom and tweaks.**

[![CI](https://github.com/BounciestSky152/xodus-nexus-k/actions/workflows/ci.yml/badge.svg)](https://github.com/BounciestSky152/xodus-nexus-k/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Xodus Nexus K library](docs/screenshots/launcher.png)

*Preview with sample account data.*

</div>

Xodus Nexus K is my personal fork of [Xodus Nexus](https://github.com/domsvoboda/xodus-nexus),
which is built on [Xodus](https://github.com/xodus-gaming/xodus). It keeps everything
Nexus does (sign in with your Microsoft account, browse the Store, install the games
you own or get through Game Pass, and play them with one shared Proton-based runtime)
and adds the changes below.

> [!NOTE]
> This is an unofficial fork. It is not made by, or supported by, the Xodus or
> Xodus Nexus developers, and it is not affiliated with Microsoft or Xbox.
> Please report problems [here](https://github.com/BounciestSky152/xodus-nexus-k/issues),
> not upstream.

## What's different in K

- **Game Pass tier sorting.** Sort My Library or Store results by the cheapest
  Game Pass plan that includes a game on PC (Essential, Premium, PC, Ultimate).
  Store cards name the tier.
- **A Store that feels like a store.** A spotlight banner, price and Game Pass
  tags on every game, and quick shelves for Game Pass, free and ready-to-install games.
- **Xbox-style library filters.** Access and play state are clickable rows
  instead of dropdowns.
- **Experimental UWP Mode.** Off by default. Turning it on in Settings asks you to confirm the risks first, then
  downloads [wine-pogue](https://github.com/geoffwoollams/wine-pogue), a patched Wine for older UWP and Windows 8 games,
  and checks it against the release's SHA-256. Each game then opts in from its settings (**Use Experimental UWP Mode**)
  and runs in its own prefix. Store games marked Unsupported (UWP) that your account owns can then be installed from the
  Store page: Nexus K downloads them from Microsoft and unpacks them with wine-pogue (encrypted packages can't be used). It is untested with Nexus K, and because wine-pogue answers Xbox Live and Store checks
  locally, online games could ban the account. wine-pogue needs `python3` and Vulkan.
- **Kilohertz overlay.** While a game runs, press **Shift+Tab** (changeable in
  **Settings → Kilohertz overlay**, which also has an Open overlay now button) to open an overlay on top of it: play time,
  achievements, downloads, and buttons to resume, open Nexus K or quit the game.
  It also has your gamerpic and gamertag, a **Friends** list with who's online,
  **Messages** to chat with friends (photos too), and **Party** for Xbox voice parties (start,
  join invites, mute, invite, kick, a soundboard). Works with a controller once open (B resumes).
  On KDE Plasma and other Wayland desktops, use **Ask the system again** or
  **Open … shortcuts** in that card if the key doesn't respond; in any window
  manager you can also bind a key to `xodus-nexus-k --toggle-overlay`.
- **Themes.** A real light mode, dark mode or match your system, six accent
  colors plus a custom color picker, with button text that stays readable on any
  accent. In **Settings → Appearance** or from the sun/moon button at the top.
- **Dynamic backgrounds.** Animated Aurora, Waves, Nebula or Grid backgrounds, or
  import your own video, with dim and panel-opacity sliders (see more of the
  background through menus and cards) and a motion switch.
- **Livelier interface.** Smoother page transitions, card hover effects and status
  animations, with reduced-motion support.
- **Scales with your screen.** The interface grows with the window resolution, so
  it stays readable on 1440p, 4K and TVs.
- **Its own app identity.** Installs next to the original Xodus Nexus instead of
  replacing it, and updates itself from this repository's releases.

## Install

Download `Xodus-Nexus-K-<version>-x86_64.sh` from the
[releases page](https://github.com/BounciestSky152/xodus-nexus-k/releases) and run it:

```sh
sh Xodus-Nexus-K-*-x86_64.sh
```

It installs to `~/.local/opt/xodus-nexus-k`, adds Xodus Nexus K to your app menu
and creates the `xodus-nexus-k` command. No AppImage or FUSE needed, and no root.

Or let the install script find the latest release, verify it and install it:

```sh
curl -fsSL https://raw.githubusercontent.com/BounciestSky152/xodus-nexus-k/main/scripts/install.sh | bash
```

### Updates

Open **Settings** and choose **Check for updates**. Nexus K downloads the next
installer, verifies its checksum, installs it and asks you to restart. The
previous version is kept, so you can roll back from Settings.

Every version bump on `main` publishes a release automatically.

### Build from source

You need x86_64 Linux, Git, xz and Node.js 22.

```sh
git clone https://github.com/BounciestSky152/xodus-nexus-k.git
cd xodus-nexus-k
npm ci
npm run dist        # writes release/Xodus-Nexus-K-<version>-x86_64.sh
```

## First start

1. Open **Settings** and install the **Nexus backend** and the **Nexus runtime**.
2. Sign in with your Microsoft account. You need a purchase or a Game Pass
   subscription for the games you want to play.
3. Find a game in **Store** or **My Library** and install it.

Your sign-in is kept in the system keyring (KDE Wallet or GNOME Keyring), which
must be enabled and unlocked. The first-run wizard can check it for you.

## Features

- **My Library** shows owned, Game Pass and installed games, with filters, search
  and sorting.
- **Game pages** show descriptions, screenshots, achievements and play time.
- **Install Queue** downloads one game at a time, with pause and resume, and an
  optional speed limit in **Settings → Downloads**.
- **Manage content** installs add-ons and extra packages you own.
- **Add to Steam** creates a Non-Steam shortcut with artwork. Works in Game Mode
  with native Linux Steam.
- **Controller navigation**: D-pad or left stick to move, A to select, B to go
  back, X for a game's menu, LB/RB to switch pages.
- **DualSense compatibility mode** per game, for controllers that are not detected
  normally.
- Launcher, backend and runtime updates from **Settings**.

## Troubleshooting

- **Sign-in asks for a passkey (face, fingerprint, PIN or security key).** That is
  Microsoft's own sign-in. Choose another sign-in option on that page, or use
  **Continue in browser** in the sign-in window. That option currently needs
  Google Chrome (native or Flatpak).
- **Account, library or install errors.** Open **Settings → Xodus backend → Open
  backend diagnostic log**. It contains error codes and results, not passwords.
  Review it before sharing it in an issue.
- **Keyring problems on KDE.** Enable the wallet in **System Settings → KDE
  Wallet** and unlock it in Desktop Mode before using Steam Game Mode.

## How it works

| Part | What it does |
| --- | --- |
| Xodus Nexus K | This app: Store, library, install queue and launching. |
| Nexus backend | A patched build of [Xodus](https://github.com/xodus-gaming/xodus) that handles sign-in, licenses, downloads and launch preparation. |
| Nexus runtime | Built on [Xodus Proton](https://github.com/xodus-gaming/Proton) and [Xodus XGameRuntime](https://github.com/xodus-gaming/xgameruntime). Every game shares it. |

The backend is built and published from this repository (`backend-v*` releases):
the original Xodus Nexus backend recipe plus Nexus K's own patches (party
visibility, kicking from a party, photos in messages). Stable runtimes are published
here too, with the original Xodus Nexus releases as a fallback.
[scripts/BACKEND.md](scripts/BACKEND.md) explains how to build the backend.

## Credits and license

Thanks to the [Xodus](https://github.com/xodus-gaming) developers and to
[Xodus Nexus](https://github.com/domsvoboda/xodus-nexus), which this fork is based on.

The launcher is under the [MIT license](LICENSE). The Xodus backend keeps its
upstream GPLv3 license and ships with its source. The Nexus runtime includes
[FFmpeg](https://ffmpeg.org/) libraries under LGPL 2.1 or later. A valid game
license is required to play. See [CONTRIBUTING.md](CONTRIBUTING.md) to help out.
