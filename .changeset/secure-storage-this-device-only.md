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

**Behaviour change.** After a restore or transfer to a new iPhone, users sign in again there. To keep the 0.55 behaviour, pass `useSecureStorage({ accessibility: 'afterFirstUnlock' })` and `useOidc({ …, sessionAccessibility: 'afterFirstUnlock' })` (in Swift, `KeychainSecureBackend(accessibility: .afterFirstUnlock)`).

**The worse case: an encryption key for backed-up data.** An app that keeps the key of data that IS backed up (an encrypted database, end-to-end encryption keys) in `useSecureStorage` gets that data back after a restore or device transfer WITHOUT the key, and the data is permanently unreadable. Such an app must choose deliberately: `accessibility: 'afterFirstUnlock'` so the key travels with the backup, or exclude the encrypted data from backup too.

**A class the Keychain refuses** is never reported as applied: `read` still returns the value, `write` over an existing item returns `false` when the requested class is stricter than the one the item keeps (nothing is written; the previous value stays readable), and one `[Pyreon]` warning per key names the item and both classes. `whenPasscodeSetThisDeviceOnly` writes fail on a device without a passcode, which includes most simulators.

New options: `useOidc({ sessionAccessibility })` (`@pyreon/auth`, the native session store's class, same values) and `useSecureStorage({ accessibility })`, which takes `'afterFirstUnlock' | 'afterFirstUnlockThisDeviceOnly' | 'whenUnlocked' | 'whenUnlockedThisDeviceOnly' | 'whenPasscodeSetThisDeviceOnly'` (a string literal; the native compiler lowers it on both targets and warns, keeping the default, for anything it cannot read). Android always keeps secrets on the device (the Keystore key is never backed up), records the class and does not enforce the unlock requirements; the web ignores the option.

Android: new `create-multiplatform` apps exclude the encrypted secrets file (`pyreon_secure.xml`) from backups and device transfer (`res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml`). An existing app adds the same two files and manifest attributes; the multiplatform guide has them.
