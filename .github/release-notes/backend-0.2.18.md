Nexus K backend 0.2.18: upstream Xodus Nexus backend 0.2.14 (same Xodus source and patches) plus five Nexus K patches.

- **Clearer Xbox sign-in failures.** When Xbox refuses the sign-in token or Xbox Live authorization, the backend now reports which step failed, the HTTP status and Xbox's own refusal code (from upstream Nexus backend). It never includes response text, account details, tokens or URLs. Nexus K uses it to say why, for example that the account has no Xbox profile yet or is a child account outside a family group.
- **Game invites**, **kick from party**, **party visibility** and **photos in messages** (from 0.2.15 to 0.2.17).

Built from source with Rust 1.99.0; the corresponding source with vendored dependencies is attached. GPL-3.0.
