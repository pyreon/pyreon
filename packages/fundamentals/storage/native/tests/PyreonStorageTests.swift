// PyreonStorage + PyreonSecureStorage behavior — standalone assertion program
// the co-source verify gate compiles with ../swift/{PyreonStorage,PyreonSecureStorage}.swift
// (-parse-as-library) and runs. Covers the pure codec, the UserDefaults
// read/write facade, and the secure-store facade over InMemorySecureBackend.
// `@PyreonNullableStorage` runs here outside a view, where it reads and writes the store directly.
// The SwiftUI `@PyreonAppStorage` property wrapper + the live `KeychainSecureBackend`
// SecItem I/O are device/host territory (asserted by the iOS device gate), not here.
// What `KeychainSecureBackend` asks the Keychain for (accessibility class, the upgrade
// of items written with an older class, no write path that deletes) runs here over
// `KeychainModel`, a model of the data-protection Keychain behind the
// `PyreonKeychainAPI` seam: a command-line binary has no application identifier, so
// the real data-protection Keychain answers errSecMissingEntitlement to every call.

import Foundation
import PyreonRuntime
import SwiftUI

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
    /// Classes the Keychain will not store (`whenPasscodeSetThisDeviceOnly` on a device without a passcode): an add
    /// or an update that asks for one is refused.
    var refusedClasses: Set<String> = []
    /// Updates that asked to change an item's class (accepted or not).
    var classChangeAttempts = 0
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
        if let cls = attributes[kSecAttrAccessible as String] as? String, refusedClasses.contains(cls) { return errSecAuthFailed }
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
            classChangeAttempts += 1
            if refuseClassChange { return errSecInteractionNotAllowed }
            if refusedClasses.contains(cls) { return errSecAuthFailed }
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

enum StoredTone: String, Codable { case dark, light }

/// The lines the compiler writes for `useStorage<T | null>('k', null)` and for one with another default, for each type
/// SwiftUI's `@AppStorage` can hold, so that the real SwiftUI builds them here.
struct StoredNullables: View {
    @PyreonNullableStorage("a") private var text: String? = nil
    @PyreonNullableStorage("b") private var whole: Int? = nil
    @PyreonNullableStorage("c") private var part: Double? = nil
    @PyreonNullableStorage("d") private var yes: Bool? = nil
    @PyreonNullableStorage("e") private var tone: StoredTone? = nil
    @PyreonNullableStorage("f") private var textGiven: String? = "a"
    @PyreonNullableStorage("g") private var wholeGiven: Int? = 1
    @PyreonNullableStorage("h") private var partGiven: Double? = 1.5
    @PyreonNullableStorage("i") private var yesGiven: Bool? = true
    @PyreonNullableStorage("j") private var toneGiven: StoredTone? = .dark
    var body: some View {
        Button("x") {
            text = nil; whole = 2; part = nil; yes = false; tone = .light
            textGiven = nil; wholeGiven = 2; partGiven = nil; yesGiven = false; toneGiven = .light
        }
    }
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

    /// `useStorage<T | null>('k', first)`: a new wrapper over the same store is what a restart sees.
    static func testNullable<T: Codable & Equatable>(
        _ name: String, _ first: T, _ next: T, _ make: (UserDefaults) -> PyreonNullableStorage<T>
    ) {
        let store = freshStore()
        eq(make(store).wrappedValue, first, "\(name): nothing stored is the default")
        make(store).wrappedValue = next
        eq(make(store).wrappedValue, next, "\(name): a stored value is kept")
        make(store).wrappedValue = nil
        check(make(store).wrappedValue == nil, "\(name): a stored nil is nil, not the default")
        make(store).projectedValue.wrappedValue = next
        eq(make(store).projectedValue.wrappedValue, next, "\(name): a value after nil, through the binding")
        // One press that sets and reads in turn, before the view is drawn again: the same wrapper reads what it wrote last.
        let one = make(store)
        one.wrappedValue = nil
        check(one.wrappedValue == nil, "\(name): nil, read by the wrapper that set it")
        one.wrappedValue = next
        eq(one.wrappedValue, next, "\(name): a value after nil, read by the wrapper that set it")
        one.wrappedValue = first
        eq(one.wrappedValue, first, "\(name): a second value, read by the wrapper that set it")
        one.wrappedValue = nil
        check(one.wrappedValue == nil, "\(name): nil after a value, read by the wrapper that set it")
        one.wrappedValue = next
        eq(make(store).wrappedValue, next, "\(name): and the last one is what is stored")
        store.removeObject(forKey: "k")
        eq(make(store).wrappedValue, first, "\(name): a removed key is the default again")
        store.set(Data("not json".utf8), forKey: "k")
        eq(make(store).wrappedValue, first, "\(name): bytes that cannot be read are the default")
        try! PyreonStorage.write(next, key: "k", store: store)
        eq(make(store).wrappedValue, next, "\(name): a value that @PyreonAppStorage wrote is read")
    }

    static func testNullableStorage() {
        testNullable("text", "a", "b") { PyreonNullableStorage(wrappedValue: "a", "k", store: $0) }
        testNullable("whole", 1, 2) { PyreonNullableStorage(wrappedValue: 1, "k", store: $0) }
        testNullable("part", 1.5, 2) { PyreonNullableStorage(wrappedValue: 1.5, "k", store: $0) }
        testNullable("yes", true, false) { PyreonNullableStorage(wrappedValue: true, "k", store: $0) }
        testNullable("tone", StoredTone.dark, .light) { PyreonNullableStorage(wrappedValue: .dark, "k", store: $0) }

        // An update of the app that makes a stored type optional keeps what `@AppStorage` stored before it, for each type.
        // With a default of nil, and with one that is the type's own empty value.
        let store = freshStore()
        AppStorage(wrappedValue: "", "text", store: store).wrappedValue = "kept"
        AppStorage(wrappedValue: "x", "empty", store: store).wrappedValue = ""
        AppStorage(wrappedValue: 1, "whole", store: store).wrappedValue = 0
        AppStorage(wrappedValue: 1.5, "part", store: store).wrappedValue = 0.25
        AppStorage(wrappedValue: true, "yes", store: store).wrappedValue = false
        AppStorage(wrappedValue: StoredTone.dark, "tone", store: store).wrappedValue = .light
        eq(PyreonNullableStorage<String>(wrappedValue: nil, "text", store: store).wrappedValue, "kept", "a text from before")
        eq(PyreonNullableStorage(wrappedValue: "a", "empty", store: store).wrappedValue, "", "an empty text from before")
        eq(PyreonNullableStorage(wrappedValue: 7, "whole", store: store).wrappedValue, 0, "a zero from before")
        eq(PyreonNullableStorage(wrappedValue: 7, "part", store: store).wrappedValue, 0.25, "a fraction from before")
        eq(PyreonNullableStorage(wrappedValue: true, "yes", store: store).wrappedValue, false, "a false from before")
        eq(PyreonNullableStorage<StoredTone>(wrappedValue: .dark, "tone", store: store).wrappedValue, StoredTone.light, "a string union from before")
        // A whole number whose type has fractions after the update.
        eq(PyreonNullableStorage<Double>(wrappedValue: 7, "whole", store: store).wrappedValue, 0, "a whole number, read as one with fractions")
        // A string union that no longer has the stored member: the default.
        store.set("grey", forKey: "tone")
        eq(PyreonNullableStorage<StoredTone>(wrappedValue: .dark, "tone", store: store).wrappedValue, StoredTone.dark, "a member that is gone")
        // A default that is nil, and one that changed in an update: what was stored stays what it was.
        let none = freshStore()
        check(PyreonNullableStorage<Int>(wrappedValue: nil, "k", store: none).wrappedValue == nil, "a default of nil")
        PyreonNullableStorage<Int>(wrappedValue: 3, "k", store: none).wrappedValue = nil
        check(PyreonNullableStorage<Int>(wrappedValue: nil, "k", store: none).wrappedValue == nil, "a stored nil, read with a default of nil")
        PyreonNullableStorage<Int>(wrappedValue: nil, "k", store: none).wrappedValue = nil
        check(PyreonNullableStorage(wrappedValue: 3, "k", store: none).wrappedValue == nil, "a stored nil, read with another default")
        // The text "null" is a text.
        PyreonNullableStorage(wrappedValue: "a", "k", store: store).wrappedValue = "null"
        eq(PyreonNullableStorage(wrappedValue: "a", "k", store: store).wrappedValue, "null", "the text null is not nil")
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

        testNullableStorage()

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
        strictnessTable()
        refusedClassContract()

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
        // A Keychain that refuses the class change (#4987 review): the secret stays readable under its old class;
        // the next access that can re-protect it does. (The write half of a refusal is covered in
        // `refusedClassContract` below.)
        let stuck = KeychainModel()
        stuck.seed("session", "old-secret", kSecAttrAccessibleAfterFirstUnlock)
        stuck.refuseClassChange = true
        let patient = KeychainSecureBackend(keychain: stuck, warnings: PyreonKeychainClassWarnings(emit: { _ in }))
        eq(patient.read(key: "session"), "old-secret", "refused upgrade: still readable")
        check(stuck.item("session") != nil, "refused upgrade: the item is kept")
        stuck.refuseClassChange = false
        eq(patient.read(key: "session"), "old-secret", "refused upgrade: read once the Keychain allows it")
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

    /// "Stricter" (#4987 review): requested class vs the class an item keeps, on both axes — stays on the device,
    /// and lock (whenPasscodeSet > whenUnlocked > afterFirstUnlock). Row = requested, column = kept.
    static func strictnessTable() {
        let kept: [String] = ["ck", "cku", "ak", "aku", "akpu", "dk", "dku", "zz"]
        let expected: [PyreonSecureAccessibility: [Bool]] = [
            //                               ck     cku    ak     aku    akpu   dk     dku    unknown
            .afterFirstUnlock:              [false, false, false, false, false, true,  true,  true],
            .afterFirstUnlockThisDeviceOnly:[true,  false, true,  false, false, true,  true,  true],
            .whenUnlocked:                  [true,  true,  false, false, false, true,  true,  true],
            .whenUnlockedThisDeviceOnly:    [true,  true,  true,  false, false, true,  true,  true],
            .whenPasscodeSetThisDeviceOnly: [true,  true,  true,  true,  false, true,  true,  true],
        ]
        for (requested, row) in expected {
            for (i, k) in kept.enumerated() {
                eq(requested.isStricter(thanKeychainValue: k), row[i], "\(requested.rawValue) stricter than \(k)")
            }
        }
        // The codes in the table are the real constants.
        eq(kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly as String, "akpu", "akpu")
    }

    /// A write or read never reports a class it did not apply, and never loses a readable secret (#4987 review).
    static func refusedClassContract() {
        // Refused on WRITE, requested class stricter: false, nothing written, old value readable, one warning.
        var logs: [String] = []
        let noPasscode = KeychainModel()
        noPasscode.refusedClasses = [kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly as String]
        noPasscode.seed("token", "old-secret", kSecAttrAccessibleAfterFirstUnlock)
        let strict = KeychainSecureBackend(
            accessibility: .whenPasscodeSetThisDeviceOnly, keychain: noPasscode,
            warnings: PyreonKeychainClassWarnings(emit: { logs.append($0) })
        )
        check(!strict.write(key: "token", value: "new-secret"), "stricter refused: write returns false")
        eq(noPasscode.value("token"), "old-secret", "stricter refused: the new secret is not stored under the weaker class")
        eq(noPasscode.item("token")?.accessible, kSecAttrAccessibleAfterFirstUnlock as String, "stricter refused: class unchanged")
        eq(strict.read(key: "token"), "old-secret", "stricter refused: the previous value is still readable")
        check(!strict.write(key: "token", value: "new-secret"), "stricter refused: still false on a retry")
        eq(logs.count, 1, "stricter refused: one warning per item per process")
        let log = logs.first ?? ""
        check(log.hasPrefix("[Pyreon]"), "warning is a [Pyreon] message")
        check(log.contains("com.pyreon.securestorage") && log.contains("\"token\""), "warning names service and account")
        check(log.contains("'afterFirstUnlock'") && log.contains("'whenPasscodeSetThisDeviceOnly'"), "warning names both classes")
        check(!log.contains("secret"), "warning never contains the value")
        eq(noPasscode.deletes, 0, "stricter refused: nothing deleted")
        // A NEW key under a class the Keychain will not store: not stored, false (consistent with the above).
        check(!strict.write(key: "fresh", value: "x"), "refused class on a new item: false")
        check(noPasscode.item("fresh") == nil, "refused class on a new item: nothing stored")

        // Refused on READ: the value is returned, one warning, and the change is retried on every read.
        var readLogs: [String] = []
        let lockedClass = KeychainModel()
        lockedClass.seed("token", "old-secret", kSecAttrAccessibleAfterFirstUnlock)
        lockedClass.refuseClassChange = true
        let reader = KeychainSecureBackend(keychain: lockedClass, warnings: PyreonKeychainClassWarnings(emit: { readLogs.append($0) }))
        eq(reader.read(key: "token"), "old-secret", "read refused: value returned")
        eq(reader.read(key: "token"), "old-secret", "read refused: value returned again")
        eq(readLogs.count, 1, "read refused: one warning")
        eq(lockedClass.classChangeAttempts, 2, "read refused: retried on each read")
        // Once the change goes through, a later refusal warns again (the entry is cleared when the class is applied).
        lockedClass.refuseClassChange = false
        eq(reader.read(key: "token"), "old-secret", "read: upgraded")
        eq(lockedClass.item("token")?.accessible, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String, "read: upgraded class")
        lockedClass.seed("token", "old-secret", kSecAttrAccessibleAfterFirstUnlock)
        lockedClass.refuseClassChange = true
        _ = reader.read(key: "token")
        eq(readLogs.count, 2, "a refusal after the class was applied warns again")

        // Refused on WRITE, requested class NOT stricter (opt-out to afterFirstUnlock over a ThisDeviceOnly item): the
        // value is stored under the item's (stricter) class, true, and the warning still names it.
        var optLogs: [String] = []
        let optOut = KeychainModel()
        optOut.seed("token", "old-secret", kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly)
        optOut.refuseClassChange = true
        let lenient = KeychainSecureBackend(
            accessibility: .afterFirstUnlock, keychain: optOut, warnings: PyreonKeychainClassWarnings(emit: { optLogs.append($0) })
        )
        check(lenient.write(key: "token", value: "rotated"), "not stricter: write returns true")
        eq(optOut.value("token"), "rotated", "not stricter: the value is stored")
        eq(optOut.item("token")?.accessible, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String, "not stricter: under the item's class")
        eq(optLogs.count, 1, "not stricter: one warning")
    }
}
