Nexus K backend 0.2.15: upstream Xodus Nexus backend 0.2.14 (same Xodus source and patches) plus one Nexus K patch.

- **Party visibility.** A new `party` operation, `set-joinability`, lets the party leader switch a voice party between invite only (`inviteOnly`) and joinable by friends of members (`followedByMembers`), using the same request as the Xbox web app's party client. Xbox enforces who may change it.

Built from source with Rust 1.99.0; the corresponding source with vendored dependencies is attached. GPL-3.0.
