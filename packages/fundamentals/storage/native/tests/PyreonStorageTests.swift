// PyreonStorage + PyreonSecureStorage behavior — standalone assertion program
// the co-source verify gate compiles with ../swift/{PyreonStorage,PyreonSecureStorage}.swift
// (-parse-as-library) and runs. Covers the pure codec, the UserDefaults
// read/write facade, and the secure-store facade over InMemorySecureBackend.
// The SwiftUI `@PyreonAppStorage` property wrapper + the live `KeychainSecureBackend`
// SecItem I/O are device/host territory (asserted by the iOS device gate), not here.
// What `KeychainSecureBackend` asks the Keychain for (accessibility class, the upgrade
// of items written with an older class, no write path that deletes) runs here over
// `KeychainModel`, a model of the data-protection Keychain behind the
// `PyreonKeychainAPI` seam: a command-line binary has no application identifier, so
// the real data-protection Keychain answers errSecMissingEntitlement to every call.

import Foundation
import PyreonRuntime

/// A model of the data-protection Keychain for generic passwords, faithful to what the backend relies on:
/// - an item's identity is (service, account); the accessibility class is an ATTRIBUTE, not part of the identity,
///   so adding a second item for the same key with another class is errSecDuplicateItem;
/// - a query attribute that is present must match, an absent one matches anything (a query that named the old class
///   would not find an item stored with the new one, and the reverse);
/// - SecItemUpdate changes attributes in place; only SecItemDelete removes an item;
/// - an item added without kSecAttrAccessible gets kSecAttrAccessibleWhenUnlocked (the Keychain's default).
final class KeychainModel: PyreonKeychainAPI {
    struct Item { var data: Data; var accessible: String }
    var items: [String: Item] = [:]
    /// Refuse an update that changes the class (simulates a Keychain that cannot re-protect the item now).
    var refuseClassChange = false
    /// Refuse every add and update (simulates a locked device for a class it cannot write).
    var refuseWrites = false
    var deletes = 0

    static func id(service: String, account: String) -> String { "\(service)|\(account)" }

    private func id(_ q: [String: Any]) -> String {
        precondition((q[kSecClass as String] as? String) == (kSecClassGenericPassword as String), "generic passwords only")
        precondition(q[kSecUseDataProtectionKeychain as String] as? Bool == true, "every query names the data-protection keychain")
        return Self.id(service: q[kSecAttrService as String] as! String, account: q[kSecAttrAccount as String] as! String)
    }

    private func found(_ q: [String: Any]) -> (String, Item)? {
        let key = id(q)
        guard let item = items[key] else { return nil }
        if let wanted = q[kSecAttrAccessible as String] as? String, wanted != item.accessible { return nil }
        return (key, item)
    }

    func copyMatching(_ query: [String: Any], _ result: inout CFTypeRef?) -> OSStatus {
        guard let (_, item) = found(query) else { return errSecItemNotFound }
        let wantsData = query[kSecReturnData as String] as? Bool == true
        if query[kSecReturnAttributes as String] as? Bool == true {
            var attrs: [String: Any] = [kSecAttrAccessible as String: item.accessible]
            if wantsData { attrs[kSecValueData as String] = item.data }
            result = attrs as CFDictionary
        } else if wantsData {
            result = item.data as CFData
        }
        return errSecSuccess
    }

    func add(_ attributes: [String: Any]) -> OSStatus {
        if refuseWrites { return errSecInteractionNotAllowed }
        let key = id(attributes)
        if items[key] != nil { return errSecDuplicateItem }
        items[key] = Item(
            data: attributes[kSecValueData as String] as! Data,
            accessible: (attributes[kSecAttrAccessible as String] as? String) ?? (kSecAttrAccessibleWhenUnlocked as String)
        )
        return errSecSuccess
    }

    func update(_ query: [String: Any], _ attributes: [String: Any]) -> OSStatus {
        if refuseWrites { return errSecInteractionNotAllowed }
        guard let (key, item) = found(query) else { return errSecItemNotFound }
        var next = item
        if let cls = attributes[kSecAttrAccessible as String] as? String, cls != item.accessible {
            if refuseClassChange { return errSecInteractionNotAllowed }
            next.accessible = cls
        }
        if let data = attributes[kSecValueData as String] as? Data { next.data = data }
        items[key] = next
        return errSecSuccess
    }

    func delete(_ query: [String: Any]) -> OSStatus {
        deletes += 1
        guard let (key, _) = found(query) else { return errSecItemNotFound }
        items[key] = nil
        return errSecSuccess
    }

    /// Seed an item the way an earlier version wrote it.
    func seed(_ account: String, _ value: String, _ accessible: CFString, service: String = "com.pyreon.securestorage") {
        items[Self.id(service: service, account: account)] = Item(data: Data(value.utf8), accessible: accessible as String)
    }

    func item(_ account: String, service: String = "com.pyreon.securestorage") -> Item? {
        items[Self.id(service: service, account: account)]
    }

    func value(_ account: String) -> String? { item(account).map { String(decoding: $0.data, as: UTF8.self) } }
}

@main
struct PyreonStorageTests {
    struct TestTodo: Codable, Equatable {
        var id: Int
        var text: String
        var done: Bool
    }

    static func eq<T: Equatable>(_ a: T, _ b: T, _ m: String = "") {
        if a != b { fatalError("PyreonStorageTests: \(m) — \(a) != \(b)") }
    }
    static func check(_ c: Bool, _ m: String) { if !c { fatalError("PyreonStorageTests: \(m)") } }

    static func freshStore() -> UserDefaults {
        let suite = "pyreon-test-\(UUID().uuidString)"
        let store = UserDefaults(suiteName: suite)!
        store.removePersistentDomain(forName: suite)
        return store
    }

    static func main() {
        // A stored Record reads back in the order it was written (the web's localStorage holds `JSON.stringify`
        // bytes): written as those bytes, decoded in document order. Five keys: a hash order matching is a
        // 1-in-120 accident per run.
        let ordered = freshStore()
        let record: PyreonMap<String, Int> = PyreonMap([("zeta", 1), ("alpha", 2), ("mid", 3), ("k", 4), ("b", 5)])
        try! PyreonStorage.write(record, key: "rec", store: ordered)
        eq(String(decoding: ordered.data(forKey: "rec")!, as: UTF8.self), "{\"zeta\":1,\"alpha\":2,\"mid\":3,\"k\":4,\"b\":5}", "stored bytes")
        let readBack = try! PyreonStorage.read(PyreonMap<String, Int>.self, key: "rec", store: ordered)!
        eq(readBack.keys, ["zeta", "alpha", "mid", "k", "b"], "record key order after a round trip")
        let repeated: PyreonMap<String, Int> = PyreonStorage.decodeOrDefault(Data("{\"a\":1,\"b\":2,\"a\":3}".utf8), default: [:])
        eq(repeated.keys, ["a", "b"], "repeated key keeps its first position")
        eq(repeated["a"], 3, "repeated key keeps the last value")

        // decodeOrDefault: empty → default, corrupt → default, valid → decoded
        let d1: [TestTodo] = PyreonStorage.decodeOrDefault(Data(), default: [TestTodo(id: 1, text: "default", done: false)])
        eq(d1.count, 1); eq(d1[0].text, "default", "empty data → default")
        let d2: [TestTodo] = PyreonStorage.decodeOrDefault(Data("not valid json".utf8), default: [])
        eq(d2, [], "corrupt data → default")
        let original = [TestTodo(id: 1, text: "first", done: false), TestTodo(id: 2, text: "second", done: true)]
        let encoded = try! JSONEncoder().encode(original)
        let d3: [TestTodo] = PyreonStorage.decodeOrDefault(encoded, default: [])
        eq(d3, original, "valid data round-trips")

        // read / write / remove through a real UserDefaults suite
        let store = freshStore()
        let key = "todos"
        let payload = [TestTodo(id: 1, text: "test", done: false)]
        let before: [TestTodo]? = try! PyreonStorage.read([TestTodo].self, key: key, store: store)
        check(before == nil, "read before write → nil")
        try! PyreonStorage.write(payload, key: key, store: store)
        let after: [TestTodo]? = try! PyreonStorage.read([TestTodo].self, key: key, store: store)
        eq(after, payload, "write then read round-trips")
        PyreonStorage.remove(key: key, store: store)
        let afterRemove: [TestTodo]? = try! PyreonStorage.read([TestTodo].self, key: key, store: store)
        check(afterRemove == nil, "remove clears the key")

        // read returns nil on empty Data (not throw); throws on corrupt
        let s2 = freshStore()
        s2.set(Data(), forKey: "empty")
        let empty: [TestTodo]? = try! PyreonStorage.read([TestTodo].self, key: "empty", store: s2)
        check(empty == nil, "empty Data → nil, not throw")
        s2.set(Data("nope".utf8), forKey: "corrupt")
        var threw = false
        do { _ = try PyreonStorage.read([TestTodo].self, key: "corrupt", store: s2) } catch { threw = true }
        check(threw, "read throws on corrupt stored data")

        // PyreonSecureStorage facade over InMemorySecureBackend
        let sec = PyreonSecureStorage(backend: InMemorySecureBackend())
        check(sec.read(key: "auth") == nil, "secure: absent reads nil")
        check(sec.write(key: "auth", value: "ey.token"), "secure: write returns true")
        eq(sec.read(key: "auth"), "ey.token", "secure: round-trip")
        sec.write(key: "auth", value: "second")
        eq(sec.read(key: "auth"), "second", "secure: overwrite")
        check(sec.remove(key: "auth"), "secure: remove returns true")
        check(sec.read(key: "auth") == nil, "secure: removed reads nil")
        check(sec.remove(key: "never"), "secure: remove absent is idempotent")

        // multiple keys isolated
        let sec2 = PyreonSecureStorage(backend: InMemorySecureBackend())
        sec2.write(key: "a", value: "a-val"); sec2.write(key: "b", value: "b-val")
        sec2.remove(key: "a")
        check(sec2.read(key: "a") == nil, "secure: removing a leaves b")
        eq(sec2.read(key: "b"), "b-val", "secure: b survives a's removal")

        keychainAccessibility()

        print("[PyreonStorageTests] all assertions passed")
    }

    /// #4981: secrets default to a class that never leaves the device, items written with the old
    /// backup-migratable class are upgraded in place, and no write path can lose a readable secret.
    static func keychainAccessibility() {
        // The classes, their Keychain values (the short codes SecItemCopyMatching reports) and their names, which
        // are the `accessibility` option values of `useSecureStorage` one for one.
        let codes: [PyreonSecureAccessibility: String] = [
            .afterFirstUnlock: "ck", .afterFirstUnlockThisDeviceOnly: "cku", .whenUnlocked: "ak",
            .whenUnlockedThisDeviceOnly: "aku", .whenPasscodeSetThisDeviceOnly: "akpu",
        ]
        for c in PyreonSecureAccessibility.allCases { eq(c.keychainValue as String, codes[c]!, "keychain value of \(c)") }
        eq(
            PyreonSecureAccessibility.allCases.map(\.rawValue),
            ["afterFirstUnlock", "afterFirstUnlockThisDeviceOnly", "whenUnlocked", "whenUnlockedThisDeviceOnly", "whenPasscodeSetThisDeviceOnly"],
            "case names"
        )
        let thisDeviceOnly = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String

        // The default (the 0-arg backend PyreonSecureStorage() and the auth store use) never leaves the device.
        eq(KeychainSecureBackend().accessibility, .afterFirstUnlockThisDeviceOnly, "public default class")
        let kc = KeychainModel()
        let store = KeychainSecureBackend(keychain: kc)
        check(store.write(key: "token", value: "fresh"), "default: write succeeds")
        eq(kc.item("token")?.accessible, thisDeviceOnly, "default: a new secret is stored ThisDeviceOnly (cku), not AfterFirstUnlock (ck)")
        eq(store.read(key: "token"), "fresh", "default: round trip")

        // An item an earlier version wrote (AfterFirstUnlock, moved by an encrypted backup) is still READ, and the
        // read re-protects it in place.
        let legacy = KeychainModel()
        legacy.seed("session", "old-secret", kSecAttrAccessibleAfterFirstUnlock)
        let upgraded = KeychainSecureBackend(keychain: legacy)
        eq(upgraded.read(key: "session"), "old-secret", "legacy: an AfterFirstUnlock item is still readable")
        eq(legacy.item("session")?.accessible, thisDeviceOnly, "legacy: the read upgraded the item to ThisDeviceOnly")
        eq(legacy.value("session"), "old-secret", "legacy: the upgrade kept the value")
        eq(legacy.deletes, 0, "legacy: the upgrade deletes nothing")

        // A write over a legacy item updates it (no duplicate, no delete) and moves it to the new class.
        let legacyWrite = KeychainModel()
        legacyWrite.seed("session", "old-secret", kSecAttrAccessibleAfterFirstUnlock)
        let writer = KeychainSecureBackend(keychain: legacyWrite)
        check(writer.write(key: "session", value: "rotated"), "legacy write: succeeds over an item of another class")
        eq(legacyWrite.value("session"), "rotated", "legacy write: the value is replaced")
        eq(legacyWrite.item("session")?.accessible, thisDeviceOnly, "legacy write: the item moved to ThisDeviceOnly")
        eq(legacyWrite.items.count, 1, "legacy write: one item, not two")
        eq(legacyWrite.deletes, 0, "legacy write: nothing deleted")

        // A Keychain that refuses the class change: the secret stays readable under its old class, a write still
        // lands, and the next access that can re-protect it does.
        let stuck = KeychainModel()
        stuck.seed("session", "old-secret", kSecAttrAccessibleAfterFirstUnlock)
        stuck.refuseClassChange = true
        let patient = KeychainSecureBackend(keychain: stuck)
        eq(patient.read(key: "session"), "old-secret", "refused upgrade: still readable")
        check(stuck.item("session") != nil, "refused upgrade: the item is kept")
        check(patient.write(key: "session", value: "rotated"), "refused upgrade: the write still lands")
        eq(stuck.value("session"), "rotated", "refused upgrade: under the old class")
        stuck.refuseClassChange = false
        eq(patient.read(key: "session"), "rotated", "refused upgrade: read once the Keychain allows it")
        eq(stuck.item("session")?.accessible, thisDeviceOnly, "refused upgrade: re-protected on the next read")
        eq(stuck.deletes, 0, "refused upgrade: nothing deleted")

        // A write the Keychain refuses outright (a locked device) reports failure and LEAVES the previous secret.
        // (The pre-0.56 delete-then-add deleted it first, so a failed add signed the user out.)
        let locked = KeychainModel()
        locked.seed("session", "keep-me", kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly)
        locked.refuseWrites = true
        let blocked = KeychainSecureBackend(keychain: locked)
        check(!blocked.write(key: "session", value: "new"), "refused write: reports failure")
        eq(locked.value("session"), "keep-me", "refused write: the previous secret survives")
        eq(blocked.read(key: "session"), "keep-me", "refused write: still readable")
        check(!blocked.write(key: "absent", value: "x"), "refused add: reports failure")

        // The explicit option: the pre-0.56 behaviour on request, and the stricter classes.
        let optOut = KeychainModel()
        KeychainSecureBackend(accessibility: .afterFirstUnlock, keychain: optOut).write(key: "k", value: "v")
        eq(optOut.item("k")?.accessible, kSecAttrAccessibleAfterFirstUnlock as String, "opt-out: AfterFirstUnlock on request")
        let strict = KeychainModel()
        KeychainSecureBackend(accessibility: .whenUnlockedThisDeviceOnly, keychain: strict).write(key: "k", value: "v")
        eq(strict.item("k")?.accessible, kSecAttrAccessibleWhenUnlockedThisDeviceOnly as String, "whenUnlockedThisDeviceOnly")
        let passcode = KeychainModel()
        KeychainSecureBackend(accessibility: .whenPasscodeSetThisDeviceOnly, keychain: passcode).write(key: "k", value: "v")
        eq(passcode.item("k")?.accessible, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly as String, "whenPasscodeSetThisDeviceOnly")

        // Services are separate stores; remove is the one call that deletes, and is idempotent.
        let shared = KeychainModel()
        let a = KeychainSecureBackend(service: "a", keychain: shared)
        let b = KeychainSecureBackend(service: "b", keychain: shared)
        a.write(key: "k", value: "from-a"); b.write(key: "k", value: "from-b")
        eq(a.read(key: "k"), "from-a", "service a"); eq(b.read(key: "k"), "from-b", "service b")
        check(a.remove(key: "k"), "remove"); check(a.read(key: "k") == nil, "removed")
        check(a.remove(key: "k"), "remove absent is idempotent")
        eq(b.read(key: "k"), "from-b", "removing from a leaves b")
    }
}
