Nexus K backend 0.2.17: upstream Xodus Nexus backend 0.2.14 (same Xodus source and patches) plus four Nexus K patches.

- **Game invites.** Two new `party` operations use the Xbox multiplayer activity service, the same way the Xbox web app does. `game-activity` reads your current multiplayer activities (title, join rules and player counts; never the connection string). `game-invite` invites up to 16 players to your current activity in a title; Xbox checks that the activity exists.
- **Kick from party**, **party visibility** and **photos in messages** (from 0.2.15 and 0.2.16).

Built from source with Rust 1.99.0; the corresponding source with vendored dependencies is attached. GPL-3.0.
