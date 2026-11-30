---
'@pyreon/storage': minor
---

`PyreonSecureBackend` (Swift and Kotlin) gains `location`: where a backend persists, when two backend objects can share it. Backends with the same non-empty location are one store; an empty location is treated like none. `KeychainSecureBackend` reports its keychain service; `KeystoreSecureBackend` reports its preferences file (`android-keystore:pyreon_secure`), not its key alias, because every alias writes that one file, so backends with different aliases share (and can remove) each other's entries. The file is deliberately not split per alias: @pyreon/auth 0.54 already keeps Android sessions there under its own alias. The default is `nil` / `null` (only that object holds its entries, as for an in-memory store). `@pyreon/auth` uses it to tell which native sessions are the same session.

Breaking (Swift): `PyreonSecureBackend` is now class-bound (`: AnyObject`), so a backend has an identity `===` can compare. A `struct` conformer no longer compiles; make it a `final class`. Every built-in backend is already a class.
