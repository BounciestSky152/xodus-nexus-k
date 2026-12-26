# Changelog

## Unreleased

- **Newer Visual C++ runtime.** Install / update VC++ now installs Microsoft's Visual C++ 14.52.37025.0 (was 14.44.35211.0), the version upstream also uses. Games already set up with 14.44 keep launching; running Install / update VC++ on them upgrades them.
- **Newer build tools.** TypeScript 7, which compiles the app to exactly the same code as before. Node 24 type definitions, matching the Node built into Electron 45. Security fixes for three libraries the installer build uses (axios, follow-redirects and joi). The newest GitHub Actions: checkout, setup-node and upload-artifact v7, and download-artifact v8. GitHub builds now run on Node 24.
- **Friend online alerts.** A pop-up tells you when a friend comes online, with their picture and what they're playing. Friends who come online together share one pop-up. It shows over the game while you play, and as a desktop notification otherwise. Nobody is announced right after sign-in, only friends who come online after that. With the backend's social broker, friends are checked once a minute. Without it, alerts come only when the launcher loads your friends list, which avoids extra keyring prompts. Turn it off in Settings → Kilohertz overlay → Pop-ups.
- **Search shortcut.** Press `/` or Ctrl+F to jump to the search field on the current page, such as My Library or the Store. `/` is ignored while you're typing in a field, and neither key does anything while a dialog is open.
- **Faster start.** At startup the launcher checks your games' folders four at a time, alongside the backend and runtime checks instead of after them, and saves the library once, only if something changed, instead of once per game. With 20 games that have large covers, that check went from about 2–3 seconds to under 0.2 seconds in a test. Updates sent to the launcher, overlay and pop-up windows now carry a short link for each game's cover in place of the whole image, so they stay a few kilobytes instead of growing with every cover in your library.
- **Experimental Nexus runtime on the newest tools.** The experimental recipe now builds DXVK from its newest commit (104cf5c), nghttp2 from its development branch (1.73.0-DEV), and the newest Vulkan headers, SPIR-V headers, meson and ninja. Wine was already on the newest commit of xodus-gaming's `bleeding-edge` branch. xgameruntime stays on the newest commit the Nexus patches support: the four later `legacy-c` commits stub package functions those patches already implement, and conflict with them. vkd3d stays on its December 19 pin because Codeberg could not be reached to check for a newer one.
- **Radial voice visualizer for parties.** Each party member's picture, yours included, now has a ring of bars that moves with their voice, low tones at the top and high ones at the bottom, in the overlay's party list and the launcher's Party popover. It replaces the thin ring that was too faint to notice. Your own bars show while your mic is on.
- **Download percentages in Settings.** Launcher updates, backend updates, the Nexus runtime and wine-pogue (Experimental UWP Mode) now show how far along they are, for example *Downloading the Nexus runtime… 42%*. A download that doesn't announce its size shows the megabytes received instead.
- **Fixed: Start a party no longer crashes the launcher.** Starting or joining a party from the Party button made React tear down the whole window, leaving it blank. The button now switches to the party view as it should.
- **Handheld mode (Settings > Appearance > Layout).** Bigger buttons, pills and fields for touch screens and controllers, and an on-screen keyboard that opens when you tap a text field or press A on one. B or the close key hides it. Mouse and keyboard keep working: a mouse click never opens the on-screen keyboard, and typing on a real keyboard closes it. Saved on this device; the overlay keeps its compact layout.
- **Sign-in storage (Settings > Account).** Choose *Portable folder* to keep your sign-in in a private folder (`~/.local/state/xodus/nexus-k`) instead of the system keyring. Nothing asks to unlock it, so there are no KeePassXC prompts, but nothing locks it either: any program running as you, or anyone with a copy of the folder, could use your sign-in. Switching asks you to sign in again; the other copy stays until you sign out of it. *System keyring* stays the default.
- **Settings fit together better.** The sign-in options now use the same bordered rows, section headings and pill buttons as the rest of Settings, and the passkey note is back under the sign-in buttons.
- **Library filters fit on one row.** From 1100 px wide, including 1280×800 on a Steam Deck, the filter pills no longer break onto a second line, in Desktop or Handheld mode. The Sort menu is only as wide as the order you picked, and the search box narrows first when space is short.

- **Sign-in options (Settings > Account), from backend 0.2.24.**
  - **Separate Xbox player.** Sign in another Xbox profile to play as, while your Store account keeps owning the games, Game Pass and the library. Your gamertag, friends, party, chats and achievements follow the player. *Use Store account* switches back.
  - **Sign-in language.** Choose the language of Microsoft's sign-in pages, or leave it on *Match system*.
  - **Remove this device.** *Sign out* still keeps this PC registered with Microsoft, so signing in again is quicker. *Remove device* signs out every account and deletes that registration too.

- **More from upstream Nexus Launcher, fitted to Nexus K.**
  - **Notification bell.** A bell in the top bar shows unread Xbox chats and game updates, with a count. A chat opens the overlay; an update opens its game.
  - **New on PC Game Pass.** Home shows Microsoft's official "Recently added in Game Pass" list; a card opens that game in the Store. The library has a matching sort, *Recently added to Game Pass*.
  - **Recently installed.** Home's first row now lists games in the order they finished installing, and leaves out unfinished installs.
  - **Only games in the Store.** Store lists and search show only products the Store itself marks as games, so add-ons and apps no longer slip in.
  - **Gaming Mode.** The launcher opens fullscreen without the desktop menu, and the file picker explains how to type a path instead of opening a window you can't reach.
  - **Controller focus** rings the whole search pill instead of the text box inside it.
  - **Dependencies:** Vite 8.4.6, the React plugin 6.4.0 and Lucide icons 1.96.0.

- **Backend 0.2.24: Nexus K's backend now builds on upstream's latest (0.2.24) instead of 0.2.14.** That brings upstream's fixes since 0.2.14, including faster and steadier downloads, a library that stays loaded when part of a Store lookup times out, correctly written empty files in streamed games, and support for games that ask for your Microsoft Store user ID. Sign-ins stay in the system keyring, so nobody has to sign in again, and Nexus K's party and messaging extras are kept. Update it in Settings → Xodus backend.

- **Fixes from upstream Nexus Launcher, fitted to Nexus K.**
  - **The Store no longer gets stuck reloading the same page.** If the Store hands back a page token it already gave, *Load more* ends the list instead of loading that page again, and games already on the list aren't added twice. This covers search results and every Store list.
  - **DLC: bundles and license-only add-ons are told apart.** In a game's Add-ons list, a bundle now shows as **Bundle** (its add-ons are listed separately), and an add-on with nothing to download shows as **License only, nothing to download** (the game checks the license itself). Before, both showed as *Unsupported package*.
  - **Game logs keep the text around web links.** Links in backend output (terminal hyperlinks) used to swallow the text next to them in the game log; that text now stays.
  - **Clearer messages when Xbox sign-in fails.** When Xbox refuses the sign-in, Nexus K now says why, for example that the account has no Xbox profile yet, is a child account that must be in a family group, needs age verification, or is in a region without Xbox, with Xbox's error code. Network, timeout and Xbox outage failures get their own messages too. This needs Nexus K backend 0.2.18, which reports Xbox's reason.
  - **Steam shortcut fixes.** When a game starts from a Steam shortcut while Nexus K is already open, the shortcut now hands over Steam's controller setup (Steam Input) and stays running until the game ends, so Steam keeps tracking the game and Stop in Steam stops it. The Steam overlay is put back only for the game itself, and a shortcut launched while Nexus K is still starting waits for the account check.

- **The party button no longer goes missing after an update.** The launcher's Party button only appears once Xbox social is ready, and it checked that only when the window opened or regained focus. After an update the window opens before sign-in and the backend are ready, so the button stayed hidden until you switched windows. It now checks again whenever sign-in or the backend changes.

- **Redone Settings page, styled like the Xbox app.** Settings now has a list of sections on the left, styled like the main sidebar (General, Account, Appearance, Kilohertz overlay, Downloads & storage, Runtime, Backend and Advanced), and shows one section at a time under its own title instead of one long page. Cards are rounded and borderless, text is larger, and on/off settings use Xbox-style switches instead of checkboxes. A dot marks a section with an update or something to fix, and Settings reopens on the section you last used. The account button opens Account, the update notice opens the section with the update, and the Home page's runtime shortcut opens Runtime. Advanced holds the logging options and technical details that were in the collapsed Advanced / Diagnostics box. On narrow windows the sections show as a row of buttons above.

- **FSR upscaling now works on any game.** FSR 4 (OptiScaler) is replaced by **FSR upscaling (any game)** in Game settings → Launch tools. It runs the game in gamescope at a lower **Internal resolution** (77% Ultra Quality, 67% Quality, 59% Balanced, 50% Performance, native, or a custom 50–100%) and upscales it to your display with AMD FSR 1 and adjustable **Sharpness**. It doesn't need the game to have its own upscaler and works on any GPU, but it needs gamescope installed; without it the game starts without FSR and the game log says why. Games that had FSR 4 on keep it on as FSR, and the OptiScaler files earlier versions put in the game folder and prefix are removed on the next launch.

- **Party members by name, with pictures and a talking ring.** The party list in the overlay and the Party popover show your gamertag instead of "You" (with "You" underneath), and everyone's profile picture, including people who aren't your friends. A ring around each picture lights up and swells with that person's voice while they talk, like in the Xbox app; yours follows your microphone while you're unmuted.
- **Select and delete messages.** In an overlay chat, the select button lets you tap messages and delete them. Xbox has no way to delete messages, so they are removed from Nexus K on this computer only; the other person still has them.
- **Dated message times.** Chat messages show the time for today, then "Yesterday", the weekday for this week, and the date for anything older (with the year once it's a different year). Hover a time for the full date.
- **Search on the filter row.** The Library and Store search bars sit on the same row as the filters, and no longer show a square box inside them with a dynamic background. The light-mode Sort menu shows one arrow again.
- Fixed the Library search showing a square box inside it in light mode.
- **Search sits with the filters.** The Library and Store search bars moved down from the page header into the filter row, in line with the filter pills and menus.
- **New search bars.** The search bar across the top of every page is gone. **My Library** and the **Store** each have their own search, in the page header beside the title, shaped and colored like the filter pills and Category menu (rounded, with a clear button; Esc clears). Library search filters as you type; Store search runs when you press Enter.
- **A way back from 0.0.50.** Nexus K 0.0.50 can't see four-part versions, so a bridge release, v0.0.51, carries this app (0.0.49.4) for it: Settings → Updates on 0.0.50 installs it, and updates continue normally from there. Launchers from 0.0.49.4 on skip the bridge release.
- **Accept game invites.** Game invites in the overlay now have an **Accept** button. If the invite is for the game you're playing, Nexus K hands it to the game, the way the Xbox app does; if no game is running and the invited game is installed, Nexus K starts it and the game receives the invite once it is ready. An invite for a different game asks you to quit the current one first. Needs the newest stable Nexus runtime (Settings → Nexus runtime); with an older runtime the game never sees the invite, so join from the game's own menu.
- **Game invites sit beside Achievements.** In the overlay, **Game invites** is now the third tab on the left, after **Game** and **Achievements**, with its own full-height card. The friends panel on the right keeps Friends, Messages and Party.
- **Four-part version numbers.** This release is 0.0.49.1, and Settings → Updates now understands versions like it. Nexus K 0.0.49 and older only look for three-part versions, so install 0.0.49.1 once from its .sh; updates after that work from Settings as before.
- **The Nexus overlay is now the Kilohertz overlay.** Settings, buttons, the overlay window title and the app menu action (**Toggle Kilohertz overlay**, after the next install) use the new name. The overlay itself no longer shows its name at the top left; the K mark, your account and the clock stay.
- **FSR 4 launch tool with presets and internal resolution.** Game settings → Launch tools has **FSR 4 upscaling (OptiScaler)**. Choose a **Preset** (Game's choice, Native AA, Quality, Balanced, Performance or Ultra Performance), an **Internal resolution** (the game's own setting, 100% down to 33%, or a custom 25–100%), the **FSR 4 model** (Auto, FP8 for RDNA 4, emulated FP8 or INT8 for RDNA 3) and an optional FSR 4 watermark. On the first launch with it on, Nexus K downloads OptiScaler 0.9.5 (checked against GitHub's checksum and unpacked with 7-Zip or bsdtar, so one of those must be installed) and AMD's FSR 4 DLL (Steam's Proton copy is used if you have one). It puts OptiScaler next to the game's .exe as dxgi.dll with your settings, puts the FSR 4 DLL in that game's own prefix, and starts the game with FSR4_UPGRADE=1. Turning it off removes those files and restores any game file they replaced. Internal resolution only changes what the game renders before FSR 4 upscales it: the game window, the output resolution and the Nexus overlay stay at your display's size. Needs a Radeon RX 7000 or 9000 GPU and a DirectX 12 game with FSR, XeSS or DLSS turned on in its settings. If setup fails, the game still starts without FSR 4 and the game log says why.
- Dependencies: React 19 (from 18), lucide-react 1.x (from 0.577) and Electron 45.8.2 (from 45.8.0). The GitHub icon on **Build backend from source** is now a branch icon, since lucide 1.x dropped brand logos. TypeScript stays on 5.9: version 7 is the new Go-based compiler and needs its own migration.
- **Game invites tab in the overlay.** While a game is running, the overlay's social panel has a **Game invites** tab. It shows whether Xbox sees you in an online session of that game (and who can join it), lists your online friends with an **Invite** button that sends them an Xbox game invite, and lists the game invites you've received, which you can dismiss. Xbox only delivers an invite when the game has shared a joinable session, so host or join one in the game first. Nexus K can't pass a received invite into a game yet: to join a friend, use the friends or multiplayer menu inside the game. Needs Nexus K backend 0.2.17 or newer.
- **New Store layout with more categories.** The Store now opens on a rotating **Trending now** banner, then one shelf for each Microsoft Store chart: **Trending**, **Deals**, **Top free**, **Top paid**, **Best selling**, **New releases** and **Most popular**. Shelves page with arrow buttons instead of scrolling sideways. **Browse by category** has tiles for all 19 Store game categories, from Action & adventure and Shooter to Racing & flying, Strategy, Platformer and MOBA. Tabs at the top switch between charts, and the **Category** menu narrows any chart (except Most popular) to one category; chart and category pages load more games on request. Clicking a game opens its details in a panel beside the shelves, with Install, the install location and the Store page link.
- **Video background sound.** A video background can now play its own sound: tick **Play sound** next to the video in **Settings → Appearance**, and set its **Volume**. It needs **Motion** on, and goes quiet while a game is running or the launcher window is hidden or minimized.
- **Add friends from the overlay.** The Friends tab has an **Add friend** button to the right of the search bar. It searches all of Xbox by gamertag; **Add friend** sends a friend request, or accepts one if that player already sent you a request. People who are already your friends show as **Friend**.
- **Party button always in the launcher.** The **Party** button now stays in the launcher's top bar whenever you're signed in to Xbox social, not only while you're in a party. When you're not in one, it shows how many party invites are waiting and opens a menu with each invite's **Join**, **Start a party** and **Overlay**.
- **Clearer keyring errors in Social.** When the backend can't read your Xbox sign-in from the system keyring (for example, the KeePassXC database is locked), Friends, Messages and Party now say so and tell you to unlock it, instead of "Xbox social request failed… (Backend said: stage stored-account)".
- **Expired invites disappear.** Party invites that have expired no longer show with a greyed-out **Expired** button; they're removed from the Party tab and the invite banner as soon as they expire, even while the overlay is open.
- **Dismissed invites stay dismissed.** Nexus K now remembers the party invites you dismiss in a private file in your temp folder (`/tmp/xodus-nexus-k-<your user id>/`), so they stay hidden after you restart Nexus K. The file is cleared when your computer restarts, and each entry is dropped once its invite expires.
- **Dismiss party invites.** Party invites have an **×** next to **Join**, in the Party tab and on the invite banner. A dismissed invite disappears from Nexus K and won't pop up again (until it expires, or for an hour). Xbox has no way to decline an invite, so the friend isn't told.
- **Soundboard volume.** The soundboard has a volume slider (0–100%, 80% to start). It sets how loud sounds are for the party and for you, and Nexus K remembers it.
- **Party members first.** In the Party tab, **In this party** is now above **Party invites**, so a pending invite can't push you and your friends out of view. An invite from someone who is already in your party is hidden, since you're in that party already.
- **Picking files from the overlay no longer crashes.** Adding a sound or picking a photo from the overlay opened the file picker attached to the overlay, a transparent window kept above everything, which could crash Nexus K or leave the picker hidden behind it. The overlay now steps aside while the picker is open and comes back where you left it.
- **Photos in messages.** The chat composer has a photo button. Pick a JPEG, PNG, GIF, WebP or BMP picture, add an optional caption, and send. Big pictures are shrunk to a JPEG under 2.5 MB; small JPEGs, PNGs and GIFs go as they are, so GIFs stay animated. Photos friends send now show in the chat (click one to see it full size) instead of the message being hidden, and the inbox shows **Photo** for a photo-only message. Sending needs Nexus K backend 0.2.16 (Settings → Xodus backend).
- **Kick from party.** The party leader can remove someone: **⋯ → Kick someone**, then **Kick** and **Confirm** next to their name. It needs backend 0.2.16.
- **Soundboard.** The party controls have a small soundboard button. Six built-in sounds (air horn, rimshot, ding, sad trombone, applause, boing) play to everyone in the party and to you, mixed with your mic. **Add sound** adds your own MP3, OGG, Opus, WAV, FLAC, M4A, AAC or WebM files (up to 5 MB each, 24 sounds); **Edit** removes them. Sounds stop after 15 seconds, and up to three can play at once.
- **Smaller party controls.** The right side of the party controls is now two small buttons: the soundboard, and **⋯**, a menu with **Invite people**, plus **Kick someone** and the **Invite only** / **Friends can join** switch for the leader.
- **Backend 0.2.16.** Adds the party `kick` operation and photo sending and receiving to the Nexus K backend.
- **Party in the launcher.** When you're in an Xbox party, the launcher's top bar shows **Party · N** with your mic state. Click it for the members (leader marked, muted people shown), who can join, and Mute, Leave and Overlay buttons.
- **Stable runtime from Nexus K.** The Stable channel under Settings → Nexus runtime now checks Nexus K's own runtime releases first and falls back to the original Xodus Nexus ones. A manual Stable run of the runtime workflow builds the pinned recipe, tests it and publishes it here; when Proton's pinned snapshot has expired, the build recovers the same base from the last stable runtime.
- **Party visibility.** The party leader now has an **Invite only** / **Friends can join** switch next to **Invite**; everyone sees the current setting in the party status line. It needs Nexus K backend 0.2.15 (Settings → Xodus backend).
- **Backend from Nexus K.** Upstream stopped publishing backends at 0.2.14, so Nexus K now builds that same recipe plus its own patches and publishes `backend-v*` releases from this repository. Backend updates in Settings come from here. Backend 0.2.15 is upstream 0.2.14 plus the party visibility operation.
- **Party invites, reworked.** In a party, **Invite** now sits on the right of the party controls, across from Mute and Leave, instead of a list under the members. It opens an invite picker that lists every friend (offline friends too, online first), has **Invite all** (or **Invite N shown** while searching), and searches all of Xbox by gamertag so you can invite players who aren't your friends.
- **Joining friends is clearer.** A pending party invite now shows as a banner with **Join** on every overlay tab. Friends who are in a party show **Join** when they've invited you, or **Ask to join** (messages them for an invite) in both the Friends tab and the Party tab. **Leave & join** accepts an invite while you're already in a party.
- **One keyring approval per session.** KeePassXC remembers **Allow All & Future** only for the program that asked, and every Xodus command was a new program, so it kept asking. Nexus K now runs a small keyring relay: Xodus commands reach your keyring through Nexus K's one connection. KeePassXC asks once (naming Xodus Nexus K) and stays quiet until you quit Nexus K. The relay passes only Xodus's own entries (`service` = "Xodus Service"); every other entry in your keyring stays out of its reach, and only your user account can use it. Games still get your normal desktop bus. It works with any Secret Service keyring (KeePassXC, GNOME Keyring, KWallet). To turn it off, start Nexus K with `XODUS_NEXUS_KEYRING_RELAY=0`.
- **Fewer keyring prompts.** Each Xodus backend command that reads your Xbox sign-in is a new Secret Service client, and KeePassXC asks to confirm every one. The 30-second achievement checks from 0.0.31 started a new command each time. Now Nexus K asks its already-open social connection how many achievements the game has unlocked, and reads the full list only when that number goes up (plus once after the game closes, only if an unlock is still missing). With a backend that has no social connection, nothing reads achievements on a timer (they're read when the overlay opens and after the game closes). Invites are then checked every 5 minutes, the overlay's friends refresh every 5 minutes, and an open chat refreshes every minute.
- **Fusion, redesigned.** Fusion is now a 3D reactor chamber: a honeycomb floor, a plasma core with flickering arcs, and glass tubes carrying pulses of light into it. The camera drifts slowly and leans toward the pointer. A click sends a surge through every tube and lights up the floor tiles where you clicked; the old rings are gone. It follows your accent colour and has its own light-mode look.
- **No scrollbars in the overlay.** The left column has **Game** and **Achievements** tabs, and achievements fill the column. Achievements, friends, conversations and party lists show as many rows as fit and turn pages with arrow buttons. Chat shows the newest messages that fit, with **Older** and **Newer** buttons. The game art shrinks on short screens so the Game tab always fits, and narrow windows keep both columns side by side.
- **Achievement pop-ups.** While a game runs, Nexus K checks its achievements every 30 seconds, and right away whenever the overlay opens. Each new unlock shows an Xbox-style pop-up at the bottom of the screen with its icon, name and gamerscore, without taking focus from the game. Unlocks are compared with the list as it stood when the game started (and with each unlock's timestamp), so a failed or slow check never loses one; the next check finds it. After the game closes, one last check catches unlocks Xbox recorded late, then a pop-up sums up the session.
- **Invite pop-ups.** Party invites have **Accept** and **Ignore**; game invites show who invited you and to which game. Invites are checked every 20 seconds, and ones that were already waiting when Nexus K started don't pop up again.
- With no game running and the overlay closed, achievement summaries and invites appear as desktop notifications instead (click to open Nexus K).
- The overlay has a full **Achievements** card for the running game: progress, gamerscore, All / Unlocked / Locked filters, and every achievement with its icon and progress. It updates on its own.
- The overlay's Friends, Messages and Party panel refreshes every 20 seconds while the overlay is open.
- Fix "The experimental runtime list could not be read." Signed-out apps get only 60 GitHub API requests an hour, and Nexus K's update checks share them. The Experimental runtime check now uses your GitHub sign-in when `gh` is logged in (5,000 an hour). If the API still refuses, it reads the repository's release feed instead, which doesn't count toward the limit. If both fail, the message says why (for example, the hourly limit and when it resets).
- Nexus K now builds and publishes its own **experimental Nexus runtime** as a GitHub prerelease (tags `runtime-11.0-experimental-*`). The recipe in `scripts/runtime-experimental/` uses the newest tools: xodus-gaming Wine `eab6973` (adds AF_UNIX socket support), DXVK 3.2.1 (from 3.0.2), nghttp2 1.71.0, Vulkan and SPIR-V headers from Vulkan SDK 1.4.370.0, meson 1.12.1 and ninja 1.13.2. It applies the same Nexus patches as the stable runtime. DXVK 3.2.1 already includes the compiler fix the stable build adds by hand, so the experimental build skips that patch. The Proton base is unchanged (xodus-gaming/Proton hasn't changed since August). Its CI downloads have expired, so the build recovers it from the published stable Nexus runtime and checks it against the locked Wine binaries. Also unchanged: xgameruntime (upstream rewrote it, so the Nexus fixes no longer apply), vkd3d 2.0 and FFmpeg 4.4.8. Start it with the **Nexus runtime build** workflow and channel **experimental**.
- The Experimental runtime channel now checks Nexus K's own prereleases as well as upstream's, and installs whichever is newest.
- Settings → Nexus runtime has a **Stable / Experimental** channel choice. **Experimental** installs upstream's newest experimental Nexus runtime: the latest Proton and Wine dependencies plus fixes that aren't in the main release yet. Builds come from the GitHub prereleases of `domsvoboda/nexus-runtime`, already built and validated by upstream CI. Nexus K picks the newest one, refuses it if it needs a newer backend than the one installed, and verifies its SHA-512 before installing. It is untested with Nexus K, and switching back to Stable offers the stable runtime again.
- Library **Sort** now has an option for each Game Pass plan (Essential, Premium, PC Game Pass, Ultimate) that shows the Game Pass games that plan can play, cheapest tier first. **My plan** appears only when the account has an active Game Pass subscription and uses that plan. Installed first and Game Pass tier ordering are kept.
- The library Sort control is restyled as a pill to match the filters next to it.
- Store: search results have a **Store home** button that returns to the front page and clears the search.
- Store filters, on both the front page and search results: **Show** (All, Game Pass, Free, Paid, Ready to install), **Game Pass** plan (including My plan), **Genre**, **Rating** (3★ or 4★ and up), and **Sort** (Featured, Game Pass tier, Title, Newest, Highest rated, Price low to high or high to low), with **Clear filters**.
- Fix Experimental UWP Mode installs failing with "fetch failed". Microsoft's Store delivery server uses a certificate from Microsoft's own Windows Update root, which Linux doesn't trust. Nexus K now trusts that root for those requests only, after checking it against Microsoft's pinned root thumbprints. Network failures now say which server couldn't be reached and why.
- Fix Experimental UWP Mode saying you don't own a game you do. The check used to match only the exact Store product ID. It now also recognises the game owned through a bundle, another edition (same package family), the console version of a Play Anywhere game (same Xbox title), or an active non-purchase entitlement such as Games with Gold or a shared console. When it still finds nothing, the message names the product ID and how many products it checked.
- Experimental UWP Mode installs now download the game from the Microsoft Store instead of asking for a package file. Nexus K checks that your account owns the game (or has it through Game Pass), finds its UWP package through Microsoft's Store delivery service (the one Windows uses), downloads it with progress shown in the Store, unpacks it with wine-pogue and adds it to the library. Games Microsoft only delivers as encrypted packages are refused, since wine-pogue can't run them.
- Settings → Appearance → Background is now **Off / Image / Video / Live backgrounds**. The new **Image** option imports a picture (PNG, JPEG, WebP, GIF, AVIF or BMP). The Import image and Import video buttons appear only once Image or Video is selected.
- Every live background (Aurora, Waves, Nebula, Grid and the reactive ones) is now in one **Live backgrounds** subsection, each with a preview and a short description.
- Five new reactive backgrounds, all original designs that follow the accent color, theme, Dim, Panel opacity and Motion:
  - **Metal**: curved brushed-metal blades, inspired by the Xbox 360 blades menu. Clicks slide to the next blade.
  - **ERA**: bright tiles over a reflective floor, inspired by the later Xbox 360 dashboard.
  - **Failure**: a dark, flat tile wall that pulses and lights up around the pointer, inspired by the early Xbox One dashboard.
  - **The End**: glassy cards over soft moving light with a glow that follows the pointer, inspired by the late Xbox One dashboard.
  - **Seriesous**: accent light flowing under a black dotted surface, inspired by the Xbox Series X|S.
- With Experimental UWP Mode on, Store games marked Unsupported (UWP/APPX packages, which Xodus can't download) can be installed. **Install with UWP Mode…** asks for the game's `.appx`/`.msix` package (or bundle), unpacks it with wine-pogue's own tool into `<install folder>/UWP`, adds it to the library and turns on Experimental UWP Mode for it. Encrypted Store downloads (`.eappx`/`.emsix`) are refused because wine-pogue can't run them.
- New **Experimental UWP Mode** in Settings: runs older UWP and Windows 8 games that Xodus can't start yet with [wine-pogue](https://github.com/geoffwoollams/wine-pogue). Turning it on shows a confirmation that it is untested and could get the account banned in online games. It then downloads the wine-pogue runner from its latest GitHub release and checks it against the release's SHA-256. Games opt in one at a time with **Use Experimental UWP Mode** in their settings, and run directly through wine-pogue in their own prefix (`pogue-prefixes/<game>`). **Turn off and remove wine-pogue** deletes the runner and keeps the prefixes.
- New **Reactive backgrounds** in Settings → Appearance, starting with **Fusion**: a glowing core inside looping energy tubes, in the style of early-2000s console dashboards. It leans toward the pointer and pulses on clicks, key presses, scrolling and controller focus moves. It follows the accent color, light/dark theme, Dim, Panel opacity and Motion settings (Motion off or reduced motion draws still frames).
- Overlay social panel is wider. The Party tab now lists online friends to invite as soon as you start or join a party, with no tab switching, and the Friends tab refreshes by itself when a party is created, joined or left.
- Party tab: **Friends' parties** lists friends who are in a party. **Join** accepts their invite when they've sent one; otherwise **Ask to join** messages them for an invite (Xbox only allows joining a friend's party by invite).
- Fix the **Reset overlay settings** button changing shape and losing its style while confirming.
- Xbox social errors the launcher doesn't recognise now show what the backend reported (stage, HTTP status or its last error line, with tokens redacted) and are written to the log, instead of only a generic message.
- Fix the Nexus overlay on Wayland desktops (KDE Plasma and others): the launcher now runs through XWayland there, so the overlay key reaches it while a game is focused and the overlay stays above the game. Set `XODUS_NEXUS_K_NATIVE_WAYLAND=1` to opt out. The app also reports its desktop identity (`xodus-nexus-k.desktop`) to the shortcut portal.
- Settings → Nexus overlay: **Reset overlay settings** forgets the saved key, releases it, closes the overlay window and removes old Nexus entries from KDE's shortcut settings (keeping a backup).
- Settings → Nexus overlay: **Ask the system again** re-registers the shortcut so KDE Plasma (or another desktop's shortcut service) prompts for it again, **Open KDE Plasma/GNOME shortcuts** opens the desktop's own shortcut settings, and a copyable `xodus-nexus-k --toggle-overlay` command works as a key binding in any window manager (Sway, Hyprland and others). The app menu entry gains a **Toggle Nexus overlay** action for desktops that bind keys to app actions.
- Move the overlay settings into their own **Nexus overlay** card in Settings, with an **Open overlay now** button, and label the Theme, Accent color and Background rows.
- Add a Panel opacity slider under Settings → Appearance so the background shows through the sidebar, cards and menus (dark and light themes).
- Trim the accent presets to six; the custom color picker stays.
- Add Friends, Messages and Party to the Nexus overlay, with your gamerpic and gamertag at the top: see who's online, chat with friends, and start, join or leave Xbox voice parties, mute members and invite friends. The social and voice-party services are ported from upstream Xodus Nexus and need a backend with Xbox social support (0.2.12 or newer).
- Fix "Play requires the current managed Xodus backend" with upstream backend 0.2.12 and newer: the launcher now plays with their linux-run-v25 protocol, only installs backends it can play with, and offers a reinstall when the installed one isn't supported.
- Add the Nexus overlay: an always-on-top window you open over a running game with a shortcut (Shift+Tab by default), showing play time, achievements and downloads, with Resume, Open Nexus K and Quit game.
- Replace the inverted light mode with a real light theme generated from the dark styles.
- Add more accent colors and a custom color picker; button and accent text now pick a readable color for each accent.
- Add dynamic backgrounds (Aurora, Waves, Nebula, Grid) and imported video backgrounds under Settings → Appearance.
- Backend 0.2.10: update to upstream Xodus 1478320 (CLI sign-in token fix, lossy UTF-16 package names, RSA 0.10 and other dependency updates), with the Nexus patches rebased onto it, build with Rust 1.100.0 and update binrw to 0.15.2.
- Redesign the Store with a spotlight banner, price and Game Pass tags, and shelves.
- Add Settings → Appearance with dark, light or system theme and accent colors.
- Sort My Library and Store search results by the Game Pass tier required to play each game, and show that tier on game cards.
- Fix Jurassic World Evolution 3 aborting during app-constrained notification registration at startup.
- Fix repeated Xbox task-queue termination requests leaving games waiting during world cleanup or shutdown.

## Backend 0.2.7

- Keep independently verified account-library records available when other license records are invalid or conflicting.
- Add safe library error codes and HTTP status diagnostics without recording account or credential contents.

## 0.3.7

- Keep independently verified library games available when individual license records are invalid, with a warning when results are incomplete.
- Add a local backend diagnostic log with safe error codes, an in-app viewer and a Copy log button.
- Improve spacing around action buttons in Advanced / Diagnostics.

## Backend 0.2.6

- Prevent sign-in and installation panics when stored credentials are invalid, verify keyring writes and show actionable sign-in errors. Thanks @jordanfaz for reporting the issue.
- Include nested dependency source directories in the corresponding-source archive for offline builds.

## 0.3.6

- Prevent repeated task-queue closes from releasing pending work or crashing during game shutdown.
- Support app-state notification registration during game startup.
- Accept SKU-qualified product IDs when requesting genuine Store license receipts.
- Fix LIMBO failing to start with a pixel shader compiler error.
- Fix Brotato installation failing while reading package metadata. Thanks @Techzilla44 for reporting the issue.
- Fix Kingdom Come: Deliverance II crashing during startup. Thanks @TinyRoar-Basti for reporting the issue.
- Support asynchronous multiplayer privilege resolution using authenticated Xbox account permissions. Account restrictions still require resolution through Xbox settings.
- Fix PowerWash Simulator 2 getting stuck on the initial loading screen.
- Deliver installation-progress notifications, fixing Indiana Jones and the Great Circle crashing after the opening logos.
- Enumerate installed package chunks, languages, tags and features from layout metadata.
- Support a legacy XPackage interface and its installed-package metadata queries.
- Clear My Library search on restart while remembering Access and Play state filters.
- Add gamepad navigation for the launcher, including directional focus, dialogs and game options, while preserving mouse and touch controls. Thanks @Techzilla44 for the suggestion.
- Support gzip response decompression and server certificate-chain queries in the shared runtime's WinHTTP implementation.
- Prevent doubled keyboard input in Steam Game Mode without changing game input settings. Thanks @Techzilla44 for reporting the issue.
- Search all pages of the account library automatically instead of only the games already loaded.
- Open the selected game from Most recent and library search results.
- Delete uninstalled game files directly instead of moving them to Trash, with an explicit permanent-deletion warning and an option to keep the files.
- Preview installation progress when hovering over Install Queue and show a desktop notification when a download completes.
- Allow removing an unrelated game while another game downloads, keeping active installation folders protected.
- Ignore commented-out manifest examples when importing games and reading runtime package metadata.

## 0.3.5

- Add an optional per-game DualSense compatibility mode for controllers not detected through native HIDRAW input.
- Prevent automatic display sleep while a game is running, including when playing with a controller.
- Keep library cards in place when loading more games and fix opening game options with a single click or tap. Thanks @Techzilla44 for reporting these issues.
- Queue multiple game installations and download other games while playing. Keep queued installations cancellable.
- Preserve cover proportions in Steam portrait library cards.
- Add games and Nexus to Steam with library artwork, including while Steam is running.
- Fix access to the KDE keyring when launching game shortcuts in Steam Game Mode.
- Fix launcher startup from Steam Game Mode when the Steam overlay is injected.
- Support Store game-license change subscriptions in the shared runtime.
- Support Google Chrome installed through Discover/Flatpak for browser sign-in. Thanks @quentingeorgel for reporting the issue.
- Fix games remaining active after a normal exit.
- Fix games exiting during speech initialization when using the bundled runtime.
- Support chunk-order requests for verified installed packages in the runtime.

## 0.3.4

- Fix games failing to launch with a WINEPREFIX error when no custom launch options or overlays are enabled.
- Correct the demo's version display and use wide Store artwork for banners and game details.

## 0.3.3

- Offer Continue in browser when Microsoft passkey sign-in is waiting, including during first-time setup. Requires Google Chrome installed on the computer; other browsers are not supported.
- Let users cancel a waiting passkey request without closing Microsoft sign-in.
- Bundle a fallback font to prevent font-related startup crashes on minimal Linux installations.
- Keep My Library filters after restarting Nexus and close search suggestions when leaving the search field or changing pages.
- Fix desktop game shortcuts reporting an invalid profile path when Nexus is already running.
- Show an installation package picker for Store offers with multiple downloads instead of waiting for terminal input. Requires the updated Nexus backend.
- Name game shortcut files after the game, with safe handling of duplicate titles.
- Add per-game MangoHud, gamescope and custom command-prefix settings.
- Align the game details with the library grid and give installed and installable cards matching heights.
- Use Store covers and wide detail artwork instead of small package icons, with a local-image fallback.
- Use wide Store artwork for the Home banner instead of stretching package icons.
- Make the library refresh control compact and aligned with the filters.

## 0.3.2

- Fix Microsoft sign-in on SteamOS without installing WebKitGTK or changing the system partition. Start the built-in KDE keyring automatically when needed.
- Keep My Library's Access, Play state and search filters when switching between tabs.

The updated sign-in backend requires launcher 0.3.2 or newer. Update both the launcher and Nexus backend.
