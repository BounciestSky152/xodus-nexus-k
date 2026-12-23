Nexus K backend 0.2.24: built from upstream Nexus backend 0.2.24 (instead of 0.2.14) plus Nexus K's own party and messaging patches.

- **Upstream fixes from 0.2.15 to 0.2.24.** Faster, steadier downloads (parallel downloads that adapt to the disk, batched progress saves, large download journals kept during recovery), the library staying loaded when part of a Store lookup times out, empty files in streamed games written correctly, batched Store update checks, Store tickets and receipts kept with the right license session, and support for games that ask for your Microsoft Store user ID.
- **Not used yet.** Upstream features that need launcher support Nexus K doesn't have yet: MSIXVC2 packages (they also need upstream's portable sign-in store), sign-in and achievements in other languages, signing out while keeping the device registration, separate sign-ins per Xbox player, and the read-only DLC view.
- **Sign-ins stay where they are.** Nexus K keeps the system keyring, so you stay signed in after updating.
- **Nexus K extras kept:** game invites, kick from party, party visibility and photos in messages. The clearer sign-in failure reasons from 0.2.18 are now part of upstream's source.

Built from source with Rust 1.99.0; the corresponding source with vendored dependencies is attached. GPL-3.0.
