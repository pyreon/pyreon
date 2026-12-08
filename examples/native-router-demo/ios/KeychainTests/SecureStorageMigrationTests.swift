// SecureStorageMigrationTests — the 0.55 → 0.56 Keychain upgrade of `useSecureStorage`, against the REAL Keychain of
// the iOS Simulator.
//
// Before 0.56, `KeychainSecureBackend` stored every secret as a generic password (service
// `com.pyreon.securestorage`, account = key, data-protection keychain) with `kSecAttrAccessibleAfterFirstUnlock`
// ("ck"), which an encrypted backup moves to a new device. From 0.56 the default class is
// `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` ("cku"), and an item an older version wrote is re-protected in
// place when it is read or written (`PyreonSecureStorage.swift`, "Upgrading items written with another class"). The
// host-side tests (`packages/fundamentals/storage/native/tests/PyreonStorageTests.swift`) run that logic over a MODEL
// of the Keychain; a command-line test binary has no application identifier and `securityd` refuses its every call.
// What only a real Keychain can answer: is an item found by a query that does not name its class, does `SecItemUpdate`
// accept a change of `kSecAttrAccessible`, and does the item then report the new class.
//
// A hosted unit test, deliberately: it runs inside the signed app process, whose Keychain is the one
// `useSecureStorage()` reads in the shipping app (a UI test runs in its own process and cannot seed the app's
// Keychain). The legacy item is seeded with the exact `SecItemAdd` the 0.55 backend made, then read or written
// through the default facade the compiler emits for `useSecureStorage()`, and the stored item is checked by a raw
// `SecItemCopyMatching`. Each test uses its own account under the default service and removes it on both ends, so
// it touches nothing the app or the UI tests store.

import Security
import XCTest
@testable import PyreonRouterDemo

final class SecureStorageMigrationTests: XCTestCase {
    /// The service every 0.55 item was stored under (the `KeychainSecureBackend` default, unchanged in 0.56).
    private let service = "com.pyreon.securestorage"
    private let legacyClass = kSecAttrAccessibleAfterFirstUnlock as String
    private let currentClass = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String
    private var account = ""

    override func setUpWithError() throws {
        account = "pyreon.migration-test.\(name.filter { $0.isLetter || $0.isNumber })"
        deleteRaw()
    }

    override func tearDownWithError() throws {
        deleteRaw()
    }

    // MARK: raw Keychain access (what 0.55 did, and what the assertions inspect)

    private func identity() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecUseDataProtectionKeychain as String: true,
        ]
    }

    /// The write `KeychainSecureBackend` made in 0.55: delete, then add with `kSecAttrAccessibleAfterFirstUnlock`.
    private func seed(_ value: String, accessible: String) throws {
        deleteRaw()
        var add = identity()
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = accessible
        let status = SecItemAdd(add as CFDictionary, nil)
        XCTAssertEqual(status, errSecSuccess, "seeding the Keychain item failed: OSStatus \(status)")
        XCTAssertEqual(try stored().map(\.accessible), [accessible], "the seeded item does not have the seeded class")
    }

    private func deleteRaw() {
        SecItemDelete(identity() as CFDictionary)
    }

    private struct StoredItem {
        let value: String
        let accessible: String
        let modified: Date?
    }

    /// Every item under this service and account — all of them, so a duplicate would show.
    private func stored() throws -> [StoredItem] {
        var query = identity()
        query[kSecReturnData as String] = true
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitAll
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return [] }
        XCTAssertEqual(status, errSecSuccess, "SecItemCopyMatching failed: OSStatus \(status)")
        let items = try XCTUnwrap(result as? [[String: Any]], "SecItemCopyMatching returned no attribute list")
        return try items.map { attributes in
            let data = try XCTUnwrap(attributes[kSecValueData as String] as? Data, "an item has no data")
            return StoredItem(
                value: String(decoding: data, as: UTF8.self),
                accessible: (attributes[kSecAttrAccessible as String] as? String) ?? "<none>",
                modified: attributes[kSecAttrModificationDate as String] as? Date
            )
        }
    }

    // MARK: the upgrade

    /// The upgrade on read: a 0.55 item is returned, and is left with the 0.56 class, still one item, same value.
    func test_legacyItemIsReadAndReprotectedToThisDeviceOnly() throws {
        try seed("legacy-token", accessible: legacyClass)

        let store = PyreonSecureStorage()
        XCTAssertEqual(store.read(key: account), "legacy-token", "the 0.55 item is not readable through 0.56")

        let after = try stored()
        XCTAssertEqual(after.count, 1, "the read left \(after.count) items")
        XCTAssertEqual(after.first?.value, "legacy-token", "the read changed the stored value")
        XCTAssertEqual(after.first?.accessible, currentClass, "the read did not re-protect the 0.55 item")
        XCTAssertTrue(store.contains(key: account))
    }

    /// The upgrade on write: writing over a 0.55 item updates it in place to the new value AND the new class.
    func test_legacyItemIsOverwrittenInPlaceWithThisDeviceOnly() throws {
        try seed("legacy-token", accessible: legacyClass)

        let store = PyreonSecureStorage()
        XCTAssertTrue(store.write(key: account, value: "fresh-token"), "the write over the 0.55 item failed")

        let after = try stored()
        XCTAssertEqual(after.count, 1, "the write left \(after.count) items")
        XCTAssertEqual(after.first?.value, "fresh-token")
        XCTAssertEqual(after.first?.accessible, currentClass, "the write did not re-protect the 0.55 item")
        XCTAssertEqual(store.read(key: account), "fresh-token")
    }

    /// An item already in the 0.56 class is read and not touched: no update, so its modification date stays.
    func test_currentItemIsReadWithoutBeingRewritten() throws {
        try seed("current-token", accessible: currentClass)
        let before = try XCTUnwrap(try stored().first)
        // The modification date has second precision at best; wait past it so an update would show.
        Thread.sleep(forTimeInterval: 1.5)

        XCTAssertEqual(PyreonSecureStorage().read(key: account), "current-token")

        let after = try stored()
        XCTAssertEqual(after.count, 1)
        XCTAssertEqual(after.first?.accessible, currentClass)
        XCTAssertEqual(after.first?.value, "current-token")
        XCTAssertNotNil(before.modified, "the Keychain reported no modification date")
        XCTAssertEqual(after.first?.modified, before.modified, "reading an item already in the class rewrote it")
    }

    /// No item: the read is nil, and neither a read nor `contains` creates one.
    func test_missingItemReadsNilAndCreatesNothing() throws {
        let store = PyreonSecureStorage()
        XCTAssertNil(store.read(key: account))
        XCTAssertFalse(store.contains(key: account))
        XCTAssertEqual(try stored().count, 0, "reading an absent key created an item")

        // A first write creates the item with the 0.56 class.
        XCTAssertTrue(store.write(key: account, value: "first-token"))
        let after = try stored()
        XCTAssertEqual(after.map(\.accessible), [currentClass])
        XCTAssertEqual(after.first?.value, "first-token")
    }

    /// The documented opt-out, `useSecureStorage({ accessibility: 'afterFirstUnlock' })`, keeps a 0.55 item's class.
    func test_optOutKeepsTheLegacyClass() throws {
        try seed("legacy-token", accessible: legacyClass)

        XCTAssertEqual(PyreonSecureStorage(accessibility: .afterFirstUnlock).read(key: account), "legacy-token")
        XCTAssertEqual(try stored().map(\.accessible), [legacyClass], "the opt-out re-protected the item anyway")
    }
}
