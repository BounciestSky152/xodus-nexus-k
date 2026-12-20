Nexus K backend 0.2.16: upstream Xodus Nexus backend 0.2.14 (same Xodus source and patches) plus three Nexus K patches.

- **Party visibility** (from 0.2.15). The `party` operation `set-joinability` switches a voice party between invite only and joinable by friends of members.
- **Kick from party.** A new `party` operation, `kick`, removes exactly one member from a party, using the same request as the Xbox web app's party client. Xbox enforces that only the leader can kick.
- **Photos in messages.** `send-message` accepts an optional JPEG, PNG or GIF image (up to 3 MiB, checked by signature and size) and uploads it the way the Xbox web app does. Received photos now show in conversations with their HTTPS link instead of hiding the message.

Built from source with Rust 1.99.0; the corresponding source with vendored dependencies is attached. GPL-3.0.
