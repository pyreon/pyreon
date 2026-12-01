---
'@pyreon/storage': minor
'@pyreon/hooks': minor
'@pyreon/auth': minor
'@pyreon/native-compiler': patch
'@pyreon/create-multiplatform': patch
---

`useSecureStorage` secrets stay on the device (#4981).

On iOS, `KeychainSecureBackend` stored every item with `kSecAttrAccessibleAfterFirstUnlock`, so an encrypted backup or a device-to-device transfer moved session and refresh tokens to another phone. New writes now use `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, which is still readable while the device is locked after the first unlock (background refresh and push handlers keep working) but is never restored onto another device and never synced to iCloud Keychain. This covers `useSecureStorage` and the `@pyreon/auth` session store.

Items written by 0.55 and earlier are re-protected in place (`SecItemUpdate` of `kSecAttrAccessible`) the next time they are read or written. Nothing is deleted to change a class: an upgrade the Keychain refuses leaves the secret readable and is retried on the next access. A write now updates the item in place too, so a refused write no longer deletes the previous secret first.

**Behaviour change.** After a restore or transfer to a new iPhone, users sign in again there. To keep the 0.55 behaviour, pass `useSecureStorage({ accessibility: 'afterFirstUnlock' })` (in Swift, `KeychainSecureBackend(accessibility: .afterFirstUnlock)`, or `store: KeychainSecureBackend(service: "com.pyreon.auth", accessibility: .afterFirstUnlock)` for `PyreonOidcAuth`).

New option: `useSecureStorage({ accessibility })` takes `'afterFirstUnlock' | 'afterFirstUnlockThisDeviceOnly' | 'whenUnlocked' | 'whenUnlockedThisDeviceOnly' | 'whenPasscodeSetThisDeviceOnly'` (a string literal; the native compiler lowers it on both targets and warns, keeping the default, for anything it cannot read). Android always keeps secrets on the device (the Keystore key is never backed up), records the class and does not enforce the unlock requirements; the web ignores the option.

Android: new `create-multiplatform` apps exclude the encrypted secrets file (`pyreon_secure.xml`) from backups and device transfer (`res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml`). An existing app adds the same two files and manifest attributes; the multiplatform guide has them.
