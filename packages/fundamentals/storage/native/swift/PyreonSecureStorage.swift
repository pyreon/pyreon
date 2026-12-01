// PyreonSecureStorage — the SwiftUI side of Pyreon's cross-platform
// SECRET persistence story (Tier 1). Mirrors a web `useSecureStorage`
// surface and the Kotlin `PyreonSecureStorage` one-for-one.
//
// ## What this delivers vs PyreonStorage
//
// `PyreonStorage` (`@PyreonAppStorage`) persists ordinary app state in
// UserDefaults — fine for todos, preferences, UI state, but NOT for
// secrets. Auth tokens, refresh tokens, API keys, and PII MUST live in
// the platform secret store (the iOS Keychain), which is hardware-backed,
// encrypted at rest, and excluded from UserDefaults / iCloud-KV / plist
// backups. Every finance / auth app needs this; UserDefaults for a bearer
// token is a real security bug.
//
// `PyreonSecureStorage` is the imperative secret API:
//
//     let store = PyreonSecureStorage()          // Keychain-backed by default (…ThisDeviceOnly)
//     store.write(key: "auth", value: "ey…token") // → Keychain (KEY first)
//     let token = store.read(key: "auth")          // String?
//     store.remove(key: "auth")
//
// KEY-FIRST (a breaking change made in 0.x): the original `write(_ value:key:)` order
// was a live hazard for the PMTC emit — both parameters are String, so a
// positional lowering of the natural TS call `sec.write('auth', token)`
// would have compiled with the arguments crossed. Key-first everywhere
// (web, Swift, Kotlin) makes the crossed call unrepresentable.
//
// It is imperative (read/write/remove), NOT a reactive view-state
// primitive — a secret is fetched at an auth boundary, not rendered as
// live UI. (Reactive app state stays `@PyreonAppStorage`.)
//
// ## Two layers — pluggable backend + real Keychain edge
//
// The facade is keyed on a `PyreonSecureBackend` (the `StorageBackend`
// blueprint `.agents/guides/fundamentals/references/storage.md`
// documents — `createStorage(backend)`). The DEFAULT
// is `KeychainSecureBackend`, a real `Security`-framework implementation
// (`SecItemAdd` / `SecItemCopyMatching` / `SecItemDelete`) that compiles
// under `swift build`. Tests inject `InMemorySecureBackend` and assert the
// read/write/remove round-trip synchronously — the live Keychain I/O is
// device/host territory (entitlements, a login keychain), NOT asserted in
// the unit tests, the same "real edge constructed, not asserted" boundary
// `PyreonNetworkStatus` (NWPathMonitor) and `PyreonWebSocket`
// (URLSessionWebSocketTask) use. What the backend SENDS to the Keychain —
// the accessibility class, the in-place upgrade of items written with an
// older class, and that no write path deletes a secret — runs in the unit
// tests over a model of the Keychain behind the `PyreonKeychainAPI` seam.
//
// ## Relationship to the PMTC compiler emit
//
// The PMTC emit lowers `const sec = useSecureStorage()` to a
// `PyreonSecureStorage()` stored property; `sec.write/read/remove/contains`
// in the component body become labelled calls on this facade
// (SWIFT_SERVICE_ARG_LABELS in emit-swift.ts supplies key:/value:).

import Foundation
import Security

/// Pluggable secret backend. The facade defaults to `KeychainSecureBackend`;
/// tests / previews inject `InMemorySecureBackend`. The contract is
/// deliberately tiny + synchronous (mirrors the web `StorageBackend`):
/// secrets are small strings, so a sync API is honest + simplest.
///
/// Class-bound (`AnyObject`): a backend is a store with identity — two
/// references to one backend object are one store, which `===` can tell.
/// A value-type conformer would be copied, and no two copies are ever
/// identical, so a struct backend is a `final class` instead.
public protocol PyreonSecureBackend: AnyObject {
    /// Persist `value` at `key` (KEY FIRST — the cross-platform contract;
    /// see the header). Overwrites any existing entry. Returns true on
    /// success.
    @discardableResult func write(key: String, value: String) -> Bool
    /// Read the secret at `key`, or `nil` if absent / unreadable.
    func read(key: String) -> String?
    /// Delete the secret at `key`. Returns true on success OR if the key
    /// was already absent (idempotent delete).
    @discardableResult func remove(key: String) -> Bool
    /// Where this backend persists, when two backend OBJECTS can share it: backends with the same
    /// non-empty location read and write the same entries, so it must name everything they share
    /// and nothing they do not. `nil` (the default) means only this object holds its entries (an
    /// in-memory store); an empty string names no place and is treated like `nil`.
    var location: String? { get }
}

public extension PyreonSecureBackend {
    var location: String? { nil }
}

/// In-memory backend — for tests + SwiftUI previews. **NOT secure**: no
/// encryption, process-lifetime only, cleared on relaunch. Production code
/// uses the default `KeychainSecureBackend`.
public final class InMemorySecureBackend: PyreonSecureBackend {
    private var store: [String: String] = [:]

    public init() {}

    @discardableResult
    public func write(key: String, value: String) -> Bool {
        store[key] = value
        return true
    }

    public func read(key: String) -> String? {
        store[key]
    }

    @discardableResult
    public func remove(key: String) -> Bool {
        store.removeValue(forKey: key)
        return true // idempotent — absent key is still "removed"
    }
}

/// The Keychain accessibility class a secret is stored with — when it can be read, and whether it may leave the device.
///
/// The case names are the values of the `accessibility` option of `useSecureStorage`, one for one. The
/// `…ThisDeviceOnly` classes are never restored onto another device (not from an encrypted backup, not by a
/// device-to-device transfer); the others travel with an encrypted backup. None of them is synced to iCloud Keychain:
/// the backend never sets `kSecAttrSynchronizable`.
///
/// The default is `afterFirstUnlockThisDeviceOnly`: readable from the first unlock after a boot until the next reboot
/// (so background refresh, push handlers and background tasks can read a token while the screen is locked), and never
/// moved to another device. Before 0.56 every item was stored as `afterFirstUnlock`, which an encrypted backup moved.
public enum PyreonSecureAccessibility: String, CaseIterable, Sendable {
    /// `kSecAttrAccessibleAfterFirstUnlock` — readable after the first unlock; MOVES with an encrypted backup.
    case afterFirstUnlock
    /// `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` — readable after the first unlock; stays on this device.
    case afterFirstUnlockThisDeviceOnly
    /// `kSecAttrAccessibleWhenUnlocked` — readable only while unlocked; MOVES with an encrypted backup.
    case whenUnlocked
    /// `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` — readable only while unlocked; stays on this device.
    case whenUnlockedThisDeviceOnly
    /// `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly` — readable only while unlocked on a device with a passcode;
    /// stays on this device, and the system deletes it when the passcode is removed.
    case whenPasscodeSetThisDeviceOnly

    /// The `kSecAttrAccessible` value this class is stored with.
    public var keychainValue: CFString {
        switch self {
        case .afterFirstUnlock: return kSecAttrAccessibleAfterFirstUnlock
        case .afterFirstUnlockThisDeviceOnly: return kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        case .whenUnlocked: return kSecAttrAccessibleWhenUnlocked
        case .whenUnlockedThisDeviceOnly: return kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        case .whenPasscodeSetThisDeviceOnly: return kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
        }
    }
}

/// The four `SecItem` calls `KeychainSecureBackend` makes, behind a seam. The live implementation is
/// `PyreonSystemKeychain`; the unit tests inject a model of the Keychain, because a command-line test binary has no
/// application identifier and the data-protection keychain refuses every call it makes (`errSecMissingEntitlement`).
protocol PyreonKeychainAPI: AnyObject {
    func copyMatching(_ query: [String: Any], _ result: inout CFTypeRef?) -> OSStatus
    func add(_ attributes: [String: Any]) -> OSStatus
    func update(_ query: [String: Any], _ attributes: [String: Any]) -> OSStatus
    func delete(_ query: [String: Any]) -> OSStatus
}

/// The real Keychain (`Security` framework).
final class PyreonSystemKeychain: PyreonKeychainAPI {
    func copyMatching(_ query: [String: Any], _ result: inout CFTypeRef?) -> OSStatus {
        SecItemCopyMatching(query as CFDictionary, &result)
    }

    func add(_ attributes: [String: Any]) -> OSStatus {
        SecItemAdd(attributes as CFDictionary, nil)
    }

    func update(_ query: [String: Any], _ attributes: [String: Any]) -> OSStatus {
        SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    }

    func delete(_ query: [String: Any]) -> OSStatus {
        SecItemDelete(query as CFDictionary)
    }
}

/// Real iOS/macOS Keychain backend (`Security` framework). Stores each
/// secret as a `kSecClassGenericPassword` item keyed by `(service,
/// account)`, with the backend's `accessibility` class (default
/// `afterFirstUnlockThisDeviceOnly`: the secret never leaves the device).
///
/// ## Upgrading items written with another class
///
/// The accessibility class is not part of a generic password's identity, so the item queries here deliberately do
/// not name it: an item written by an earlier version (`afterFirstUnlock`, which an encrypted backup moves to a new
/// device) is still found. A `read` that finds an item with a different class re-protects it in place
/// (`SecItemUpdate` of `kSecAttrAccessible`), and a `write` stores the value and the class in one update. The item is
/// never deleted to change its class, so a refused update (the device is locked, say) leaves the secret readable
/// under its old class, and the next read or write tries again. `remove` is the only call that deletes.
///
/// One accessibility per key: two backends over one service with different classes re-protect each other's items
/// on every read.
public final class KeychainSecureBackend: PyreonSecureBackend {
    private let service: String
    /// The class every item this backend reads or writes ends up with.
    public let accessibility: PyreonSecureAccessibility
    private let keychain: PyreonKeychainAPI

    /// The keychain service (generic-password items of this app with that service).
    public var location: String? { "keychain:\(service)" }

    /// `service` namespaces this app's keychain items (default
    /// `com.pyreon.securestorage`). Pass your app's bundle id to isolate.
    /// `accessibility` is the class items are stored with (default `afterFirstUnlockThisDeviceOnly`); pass
    /// `.afterFirstUnlock` to keep the pre-0.56 behaviour, in which an encrypted backup moves secrets to a new device.
    public convenience init(
        service: String = "com.pyreon.securestorage",
        accessibility: PyreonSecureAccessibility = .afterFirstUnlockThisDeviceOnly
    ) {
        self.init(service: service, accessibility: accessibility, keychain: PyreonSystemKeychain())
    }

    /// The test seam: the same backend over a model of the Keychain.
    init(
        service: String = "com.pyreon.securestorage",
        accessibility: PyreonSecureAccessibility = .afterFirstUnlockThisDeviceOnly,
        keychain: PyreonKeychainAPI
    ) {
        self.service = service
        self.accessibility = accessibility
        self.keychain = keychain
    }

    private func baseQuery(_ key: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            // Data-protection keychain, explicitly. The legacy (file-based)
            // keychain path is what breaks on headless CI simulators —
            // SecItemAdd failed 3/3 retries on GitHub Actions (Xcode 16.4 /
            // iOS 18.5 sim) while every local simulator passed. Apple's
            // guidance is to opt all queries into the data-protection
            // keychain; every iOS app has the application identifier it
            // keys on.
            kSecUseDataProtectionKeychain as String: true,
            // No kSecAttrAccessible here, on purpose: see "Upgrading items" above.
        ]
    }

    @discardableResult
    public func write(key: String, value: String) -> Bool {
        guard let data = value.data(using: .utf8) else { return false }
        let query = baseQuery(key)
        let protected: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: accessibility.keychainValue,
        ]
        // Update in place, never delete-then-add: the old delete-then-add lost the previous secret whenever the add
        // failed, and it is the update that moves an existing item to the new class.
        let updated = keychain.update(query, protected)
        if updated == errSecSuccess { return true }
        if updated == errSecItemNotFound {
            var add = query
            add.merge(protected) { _, new in new }
            let added = keychain.add(add)
            if added == errSecSuccess { return true }
            // Another writer added the item between the two calls: it exists now, so update it.
            if added == errSecDuplicateItem { return keychain.update(query, protected) == errSecSuccess }
            return false
        }
        // The class change was refused: store the value under the class the item has, so the write is not lost. The
        // next read or write re-protects it.
        return keychain.update(query, [kSecValueData as String: data]) == errSecSuccess
    }

    public func read(key: String) -> String? {
        var query = baseQuery(key)
        query[kSecReturnData as String] = true
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard keychain.copyMatching(query, &item) == errSecSuccess,
              let attributes = item as? [String: Any],
              let data = attributes[kSecValueData as String] as? Data,
              let str = String(data: data, encoding: .utf8)
        else { return nil }
        if (attributes[kSecAttrAccessible as String] as? String) != (accessibility.keychainValue as String) {
            // Re-protect in place. A refused update changes nothing, so the secret stays readable either way.
            _ = keychain.update(baseQuery(key), [kSecAttrAccessible as String: accessibility.keychainValue])
        }
        return str
    }

    @discardableResult
    public func remove(key: String) -> Bool {
        let status = keychain.delete(baseQuery(key))
        // Treat "not found" as success — delete is idempotent.
        return status == errSecSuccess || status == errSecItemNotFound
    }
}

/// Secret-storage facade — the SwiftUI half of `useSecureStorage`.
/// Defaults to the real Keychain; inject a backend for tests / custom
/// stores.
public final class PyreonSecureStorage {
    private let backend: PyreonSecureBackend

    /// Default to the real Keychain backend. Inject `InMemorySecureBackend`
    /// in tests, or a custom `PyreonSecureBackend` for an alternate store.
    public init(backend: PyreonSecureBackend = KeychainSecureBackend()) {
        self.backend = backend
    }

    /// The Keychain with an explicit accessibility class — what `useSecureStorage({ accessibility })` lowers to.
    public convenience init(accessibility: PyreonSecureAccessibility) {
        self.init(backend: KeychainSecureBackend(accessibility: accessibility))
    }

    /// Persist `value` at `key` (KEY FIRST). Overwrites. Returns true on
    /// success.
    @discardableResult
    public func write(key: String, value: String) -> Bool {
        backend.write(key: key, value: value)
    }

    /// Read the secret at `key`, or `nil` if absent / unreadable.
    public func read(key: String) -> String? {
        backend.read(key: key)
    }

    /// Delete the secret at `key`. Idempotent — true even if already absent.
    @discardableResult
    public func remove(key: String) -> Bool {
        backend.remove(key: key)
    }

    /// True iff a secret exists at `key`. Convenience over `read != nil`.
    public func contains(key: String) -> Bool {
        backend.read(key: key) != nil
    }
}
