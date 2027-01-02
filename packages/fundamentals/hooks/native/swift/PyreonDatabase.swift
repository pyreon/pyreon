// PyreonDatabase — the SwiftUI side of Pyreon's cross-platform structured
// local-storage story (Tier 1). Mirrors a `useDatabase` surface and the
// Kotlin `PyreonDatabase` one-for-one.
//
// ## What this delivers vs PyreonStorage / PyreonSecureStorage
//
// `PyreonStorage` is flat key→value app state; `PyreonSecureStorage` is flat
// key→secret. Offline-first apps (todos, finance ledgers, a cached feed)
// need STRUCTURED storage — collections of records you can list, look up by
// id, and query by field. `PyreonDatabase` is that layer:
//
//     db.insert("todos", PyreonRecord(id: "1", fields: ["text": "buy milk", "done": "false"]))
//     db.all("todos")                                   // [PyreonRecord]
//     db.get("todos", id: "1")                          // PyreonRecord?
//     db.find("todos", field: "done", equals: "false")  // open todos
//     db.delete("todos", id: "1")
//
// Records carry string fields; the app serializes structured values (numbers,
// JSON) into/out of them — the same convention `PyreonStorage` uses for its
// Codable bridge, kept simple so the backend contract is tiny.
//
// ## Pluggable backend — PERSISTENT by default
//
// The facade is keyed on a `PyreonDatabaseBackend` (the `StorageBackend`
// blueprint). The DEFAULT is `FileDatabaseBackend`, which writes each
// collection to a JSON file under Application Support and reloads it on the
// next launch — so `useDatabase()` persists out of the box.
//
// It did NOT, until 2026-07: the default was `InMemoryDatabaseBackend`, so an
// app that inserted records and relaunched found them gone, with no warning
// and no error. The API's whole reason to exist over `PyreonStorage` is
// structured data that OUTLIVES the process, so an ephemeral default was not
// a conservative choice — it was a silent data-loss bug wearing the word
// "default". `InMemoryDatabaseBackend` remains, explicitly, for tests.
//
// `FileDatabaseBackend` is deliberately Foundation-only (no SQLite module
// map, no dependency): a record is an id plus string fields, collections are
// small, and every write is atomic. Apps with large or query-heavy datasets
// inject a SQLite / Core Data backend through the same initialiser — the
// point of the default is that "it works" is the starting state, not a
// milestone the app has to reach on its own.
//
// Tests assert the facade contract over the in-memory backend synchronously,
// and the file backend's persistence by constructing a SECOND backend over
// the same directory (a fresh instance reading what the first wrote is
// exactly what a relaunch does).
//
// ## Relationship to the PMTC compiler emit
//
// A later emit pass detects `const db = useDatabase()` and emits a
// `PyreonDatabase`; CRUD/query calls in the component body become calls on
// this facade.

import Foundation

/// A stored record — an id plus string fields. The app serializes structured
/// values into the fields (number → "42", JSON → a string). Mirrors the
/// Kotlin `PyreonRecord`.
public struct PyreonRecord: Sendable, Equatable {
    public let id: String
    public let fields: [String: String]

    public init(id: String, fields: [String: String] = [:]) {
        self.id = id
        self.fields = fields
    }
}

/// Pluggable persistence backend. The facade defaults to
/// `InMemoryDatabaseBackend`; the app injects a SQLite / Core Data backend
/// for real persistence. Tiny + synchronous (records are small).
public protocol PyreonDatabaseBackend {
    /// Insert or replace a record in `collection` (upsert by `record.id`).
    /// Returns whether it is saved, as on the web. A record that could not be
    /// saved stays readable, and the next change that leaves room for it saves it too.
    func insert(_ collection: String, _ record: PyreonRecord) -> Bool
    /// Fetch a record by id, or `nil` if absent.
    func get(_ collection: String, id: String) -> PyreonRecord?
    /// All records in `collection` (insertion order).
    func all(_ collection: String) -> [PyreonRecord]
    /// Delete a record by id. Returns whether it was there and is gone for good,
    /// as on the web. False for an absent id, which is a no-op, and false when
    /// the change could not be saved: then the record is gone until the next
    /// launch, and the next change that can be saved removes it for good.
    func delete(_ collection: String, id: String) -> Bool
    /// All records in `collection` whose `field` equals `value`.
    func find(_ collection: String, field: String, equals value: String) -> [PyreonRecord]
}

/// In-memory backend — **for tests**. NOT persistent: data lives only for the
/// process lifetime, cleared on relaunch. This is no longer the default (see
/// `FileDatabaseBackend`); pass it explicitly when a test wants isolation
/// from the filesystem.
public final class InMemoryDatabaseBackend: PyreonDatabaseBackend {
    // collection → ordered ids + id → record (ordered for stable `all`).
    private var order: [String: [String]] = [:]
    private var store: [String: [String: PyreonRecord]] = [:]

    public init() {}

    @discardableResult
    public func insert(_ collection: String, _ record: PyreonRecord) -> Bool {
        if store[collection]?[record.id] == nil {
            order[collection, default: []].append(record.id)
        }
        store[collection, default: [:]][record.id] = record
        return true
    }

    public func get(_ collection: String, id: String) -> PyreonRecord? {
        store[collection]?[id]
    }

    public func all(_ collection: String) -> [PyreonRecord] {
        guard let ids = order[collection], let recs = store[collection] else { return [] }
        return ids.compactMap { recs[$0] }
    }

    @discardableResult
    public func delete(_ collection: String, id: String) -> Bool {
        let removed = store[collection]?.removeValue(forKey: id) != nil
        order[collection]?.removeAll { $0 == id }
        return removed
    }

    public func find(_ collection: String, field: String, equals value: String) -> [PyreonRecord] {
        all(collection).filter { $0.fields[field] == value }
    }
}

/// File-backed backend — the DEFAULT, and what makes `useDatabase()` actually
/// persist. One JSON file per collection under `Application Support/
/// PyreonDatabase/`, written atomically, reloaded lazily on first touch.
///
/// Foundation-only on purpose. SQLite would mean a module map that differs
/// between Apple platforms (`import SQLite3`) and Linux (a system-library
/// target) — the exact toolchain split that has broken this runtime's CI
/// before — for a store whose records are an id plus string fields. Apps that
/// outgrow it inject their own backend; nothing about the facade changes.
///
/// Failure is non-fatal by design. After a failed write `insert` and `delete`
/// return false and `onError` is called; the change stays in memory, and the
/// next write that works saves it too, because it writes the whole collection.
/// A file that cannot be READ is not written over: it may be locked (the device
/// was not unlocked since it started) and still hold everything, so it is tried
/// again at the next call. What is inserted meanwhile waits for it, and is dropped
/// when the file turns out to have a record with that id: nobody knew that one, so
/// the app did not mean to replace it. A `delete` does not wait, for the same
/// reason. A corrupt file is an empty collection, and so is one that the app has
/// deleted. A database that CRASHES the app when the disk is full is worse than one
/// that says so.
///
/// One per directory: two of them do not see each other's changes, and the last
/// one to write would drop those of the other. Every backend over the default
/// directory shares what it knows, so each screen may have its own.
public final class FileDatabaseBackend: PyreonDatabaseBackend {
    private let directory: URL
    private let fileManager: FileManager
    private let onError: ((String, Error) -> Void)?
    private let known: Known

    /// The name of a collection. Two are equal when they have the same file, so that what is in memory and what is on
    /// the disk go together. As a `String`, "\u{E9}" is equal to "e\u{301}", and those two have a file each.
    private struct CollectionName: Hashable, CustomStringConvertible {
        let description: String
        /// The name of its file, without `.json`. No other name has it, but the empty one has that of `_`.
        /// Mirrors Kotlin.
        let file: String

        init(_ name: String) {
            description = name
            file = Self.escaped(name.utf16.map(UInt32.init)) { String(format: "=%04X", $0) }
        }

        /// What `file` was before 0.64, with only the last two digits of a code.
        var oldFile: String {
            Self.escaped(description.unicodeScalars.map(\.value)) { String(format: "%%%02X", $0 & 0xFF) }
        }

        static func == (one: CollectionName, other: CollectionName) -> Bool { one.file == other.file }

        func hash(into hasher: inout Hasher) { hasher.combine(file) }

        // A collection name is app-supplied, so it can contain "/" or ".." and
        // must never be pasted into a path. Escaping everything outside a
        // conservative allowlist makes traversal structurally impossible while
        // keeping ordinary names ("todos") readable on disk.
        private static func escaped(_ codes: [UInt32], _ escape: (UInt32) -> String) -> String {
            let name = codes.map { code in
                switch code {
                case 0x30...0x39, 0x41...0x5A, 0x61...0x7A, 0x2D, 0x5F: return String(UnicodeScalar(UInt8(code)))
                default: return escape(code)
                }
            }.joined()
            return name.isEmpty ? "_" : name
        }
    }

    /// The collections as they are in memory. No file is read twice, and `all()`
    /// keeps insertion order because `order` IS the order.
    private final class Known: @unchecked Sendable {
        /// Guards the rest: a background task may insert while a screen reads.
        /// Recursive, so `onError` may ask the database something.
        let lock = NSRecursiveLock()
        /// Read from the disk, or not there yet.
        var loaded: Set<CollectionName> = []
        /// Those that have a file, as far as this app knows.
        var saved: Set<CollectionName> = []
        var order: [CollectionName: [String]] = [:]
        var store: [CollectionName: [String: PyreonRecord]] = [:]
        /// The ids whose last change is not in the file, in the order in which they came.
        var waiting: [CollectionName: [String]] = [:]

        private static let sharedLock = NSLock()
        nonisolated(unsafe) private static var shared: [String: Known] = [:]

        /// The one that every backend over this default directory uses.
        static func shared(over directory: URL) -> Known {
            sharedLock.lock()
            defer { sharedLock.unlock() }
            let known = shared[directory.path] ?? Known()
            shared[directory.path] = known
            return known
        }
    }

    /// - Parameters:
    ///   - directory: where collection files live. Defaults to
    ///     `Application Support/PyreonDatabase` — the platform-correct home
    ///     for app-managed, non-user-facing data (it is excluded from the
    ///     user's document browser and, unlike `caches`, the OS does not purge
    ///     it under storage pressure). Falls back to a temporary directory
    ///     when Application Support is unavailable, so construction never
    ///     fails; that fallback is process-scoped in practice, which is why
    ///     `directoryURL` is exposed for apps that want to assert on it.
    ///   - onError: notified on a read/write failure. Nil = silent.
    public init(
        directory: URL? = nil,
        fileManager: FileManager = .default,
        onError: ((String, Error) -> Void)? = nil
    ) {
        self.fileManager = fileManager
        self.onError = onError
        let base = directory ?? Self.defaultDirectory(fileManager)
        self.directory = base
        self.known = directory == nil ? .shared(over: base) : Known()
        do {
            try fileManager.createDirectory(at: base, withIntermediateDirectories: true)
        } catch {
            onError?("createDirectory", error)
        }
    }

    /// Where this backend stores its collection files.
    public var directoryURL: URL { directory }

    /// The directory a no-argument `FileDatabaseBackend()` uses. Public so a
    /// test can assert that the DEFAULT construction persists — not merely
    /// that an explicitly-file-backed one does, which is a different (and much
    /// weaker) claim.
    public static func defaultDirectory(_ fm: FileManager = .default) -> URL {
        let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        let base = support ?? fm.temporaryDirectory
        return base.appendingPathComponent("PyreonDatabase", isDirectory: true)
    }

    private func fileURL(_ collection: CollectionName) -> URL {
        let url = directory.appendingPathComponent(collection.file + ".json", isDirectory: false)
        // Two names could have one file before, so it goes to the one that asks first.
        let old = directory.appendingPathComponent(collection.oldFile + ".json", isDirectory: false)
        guard old != url, !fileManager.fileExists(atPath: url.path), fileManager.fileExists(atPath: old.path) else { return url }
        do {
            try fileManager.moveItem(at: old, to: url)
            return url
        } catch {
            return fileManager.fileExists(atPath: old.path) ? old : url
        }
    }

    /// Read the collection from the disk unless it is known. Returns false when
    /// there is a file that cannot be read; then only what was inserted since the
    /// launch is known. Once the file can be read it counts, and what it does not
    /// have is added to it.
    private func load(_ collection: CollectionName) -> Bool {
        let isSaved = fileManager.fileExists(atPath: fileURL(collection).path)
        if isSaved != known.saved.contains(collection) {
            // The app has deleted the file, so nothing of the collection comes back.
            // Or there is one that was never read, or that was gone and has come back.
            if isSaved { known.loaded.remove(collection) } else { forget(collection) }
        }
        if known.loaded.contains(collection) { return true }
        var ids: [String]
        var records: [String: PyreonRecord]
        do {
            // Corrupt => an empty collection, not a crash.
            (ids, records) = try read(collection) ?? ([], [:])
        } catch {
            onError?("load:\(collection)", error)
            return false
        }
        // What the file has counts, so that does not wait any more.
        stopWaiting(collection, ids)
        for id in known.order[collection] ?? [] where records[id] == nil {
            ids.append(id)
            records[id] = known.store[collection]?[id]
        }
        known.order[collection] = ids
        known.store[collection] = records
        known.loaded.insert(collection)
        if isSaved { known.saved.insert(collection) }
        return true
    }

    /// What the file holds, in its order. Nothing when there is none. `nil` when it is corrupt. Throws when it cannot be read.
    private func read(_ collection: CollectionName) throws -> (ids: [String], records: [String: PyreonRecord])? {
        var ids: [String] = []
        var records: [String: PyreonRecord] = [:]
        let url = fileURL(collection)
        guard fileManager.fileExists(atPath: url.path) else { return (ids, records) }
        let data = try Data(contentsOf: url)
        do {
            for row in try JSONSerialization.jsonObject(with: data) as? [[String: Any]] ?? [] {
                guard let id = row["id"] as? String else { continue }
                if records[id] == nil { ids.append(id) }
                records[id] = PyreonRecord(id: id, fields: (row["fields"] as? [String: String]) ?? [:])
            }
        } catch {
            onError?("load:\(collection)", error)
            return nil
        }
        return (ids, records)
    }

    private func forget(_ collection: CollectionName) {
        known.loaded.remove(collection)
        known.saved.remove(collection)
        known.order[collection] = nil
        known.store[collection] = nil
        known.waiting[collection] = nil
    }

    /// Save the last change, which is that of `id`, and all that waits. Returns whether that change is on the disk.
    private func save(_ collection: CollectionName, _ id: String) -> Bool {
        wait(collection, id)
        do {
            try write(collection, records(collection))
            known.waiting[collection] = []
        } catch {
            // What is not saved goes on waiting.
            try? saveAlone(collection, id)
            onError?("flush:\(collection)", error)
        }
        return !isWaiting(collection, id)
    }

    private func isWaiting(_ collection: CollectionName, _ id: String) -> Bool {
        known.waiting[collection]?.contains(id) == true
    }

    private func wait(_ collection: CollectionName, _ id: String) {
        if !isWaiting(collection, id) { known.waiting[collection, default: []].append(id) }
    }

    private func stopWaiting(_ collection: CollectionName, _ ids: [String]) {
        known.waiting[collection]?.removeAll { ids.contains($0) }
    }

    /// All that waits is too much, so only the change of `id` goes on top of what
    /// the file holds: a record that is deleted to make room is gone for good, also
    /// while a larger one still waits. What fits into the room it leaves goes along.
    /// Those that are saved wait no more.
    private func saveAlone(_ collection: CollectionName, _ id: String) throws {
        let now = known.store[collection] ?? [:]
        // Corrupt: one change on top of it would be all that is left, and the rest is known here.
        guard var (ids, file) = try read(collection) else { return }
        // The file has the same record already, or never had the one that is deleted.
        if now[id] == file[id] { stopWaiting(collection, [id]) }
        // Nothing else waits: that was the write that did not work.
        guard isWaiting(collection, id), known.waiting[collection]?.count != 1 else { return }
        ids = ids.filter { now[$0] == nil } + (known.order[collection] ?? [])
        func needs(_ one: String) throws -> Int { try size(now[one]) - size(file[one]) }
        func writeThem() throws { try write(collection, ids.compactMap { file[$0] }) }
        var room = try -needs(id)
        file[id] = now[id]
        try writeThem()
        stopWaiting(collection, [id])
        var fitting: [String] = []
        for one in known.waiting[collection] ?? [] {
            let more = try needs(one)
            if more > room { continue }
            room -= more
            file[one] = now[one]
            fitting.append(one)
        }
        if fitting.isEmpty { return }
        // The disk held as much before, so it takes this. If not, they go on waiting.
        try writeThem()
        stopWaiting(collection, fitting)
    }

    /// In the file, in bytes, with its comma.
    private func size(_ record: PyreonRecord?) throws -> Int {
        guard let record else { return 0 }
        return try encode([record]).count - 1
    }

    // `.sortedKeys` makes the bytes deterministic, which is what lets
    // the cross-language format test assert on them.
    private func encode(_ records: [PyreonRecord]) throws -> Data {
        let rows: [[String: Any]] = records.map { ["id": $0.id, "fields": $0.fields] }
        return try JSONSerialization.data(withJSONObject: rows, options: [.sortedKeys])
    }

    /// Throws when they are not on the disk. Then the file is as it was.
    private func write(_ collection: CollectionName, _ records: [PyreonRecord]) throws {
        let data = try encode(records)
        // The app may have deleted it.
        try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
        try data.write(to: fileURL(collection), options: .atomic)
        known.saved.insert(collection)
    }

    private func records(_ collection: CollectionName) -> [PyreonRecord] {
        guard let ids = known.order[collection], let records = known.store[collection] else { return [] }
        return ids.compactMap { records[$0] }
    }

    @discardableResult
    public func insert(_ collection: String, _ record: PyreonRecord) -> Bool {
        known.lock.lock()
        defer { known.lock.unlock() }
        let name = CollectionName(collection)
        let readable = load(name)
        if known.store[name]?[record.id] == nil {
            known.order[name, default: []].append(record.id)
        }
        known.store[name, default: [:]][record.id] = record
        if !readable { wait(name, record.id) }
        return readable && save(name, record.id)
    }

    public func get(_ collection: String, id: String) -> PyreonRecord? {
        known.lock.lock()
        defer { known.lock.unlock() }
        let name = CollectionName(collection)
        _ = load(name)
        return known.store[name]?[id]
    }

    public func all(_ collection: String) -> [PyreonRecord] {
        known.lock.lock()
        defer { known.lock.unlock() }
        let name = CollectionName(collection)
        _ = load(name)
        return records(name)
    }

    @discardableResult
    public func delete(_ collection: String, id: String) -> Bool {
        known.lock.lock()
        defer { known.lock.unlock() }
        let name = CollectionName(collection)
        let readable = load(name)
        guard known.store[name]?.removeValue(forKey: id) != nil else { return false }
        known.order[name]?.removeAll { $0 == id }
        return readable && save(name, id)
    }

    public func find(_ collection: String, field: String, equals value: String) -> [PyreonRecord] {
        all(collection).filter { $0.fields[field] == value }
    }
}

/// Structured local-storage facade — the SwiftUI half of `useDatabase`.
/// PERSISTS by default (`FileDatabaseBackend`); pass `InMemoryDatabaseBackend()`
/// for tests, or your own backend for SQLite / Core Data.
public final class PyreonDatabase {
    private let backend: PyreonDatabaseBackend

    public init(backend: PyreonDatabaseBackend = FileDatabaseBackend()) {
        self.backend = backend
    }

    /// Insert or replace a record (upsert by id). Returns whether it is saved:
    /// false when the disk is full, for example. The record can still be read
    /// until the app is closed, and the next change that leaves room for it saves it.
    @discardableResult
    public func insert(_ collection: String, _ record: PyreonRecord) -> Bool {
        backend.insert(collection, record)
    }

    /// Fetch a record by id, or `nil`.
    public func get(_ collection: String, id: String) -> PyreonRecord? {
        backend.get(collection, id: id)
    }

    /// All records in `collection`.
    public func all(_ collection: String) -> [PyreonRecord] {
        backend.all(collection)
    }

    /// Delete a record by id. Returns whether it was there and is gone for good:
    /// false for an absent id, and false when the change could not be saved.
    @discardableResult
    public func delete(_ collection: String, id: String) -> Bool {
        backend.delete(collection, id: id)
    }

    /// All records whose `field` equals `value`.
    public func find(_ collection: String, field: String, equals value: String) -> [PyreonRecord] {
        backend.find(collection, field: field, equals: value)
    }

    /// Number of records in `collection`.
    public func count(_ collection: String) -> Int {
        backend.all(collection).count
    }
}
