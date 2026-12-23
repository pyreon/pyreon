---
'@pyreon/lathe': patch
---

When the native compiler refuses a generated module because it cannot read the `nativeAuth` store, `lathe generate` also names the option to correct: `nativeAuth.bearer.from` for a file that does not exist, `nativeAuth.bearer.store` for a store the file does not export.
