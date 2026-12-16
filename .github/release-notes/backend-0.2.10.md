# Xodus Nexus backend 0.2.10

- Update to upstream Xodus 1478320:
  - Microsoft user tokens of the delegated type are now accepted for sign-in and licenses.
  - Package file names with invalid UTF-16 are decoded with replacement characters instead of failing.
  - RSA 0.10 and other dependency updates.
- Build with Rust 1.100.0.
- Update binrw to 0.15.2, removing a dependency warning about code future Rust compilers will reject.
