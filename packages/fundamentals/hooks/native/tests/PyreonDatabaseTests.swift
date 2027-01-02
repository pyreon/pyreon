// Executable checks for PyreonDatabase's file backend: what is saved, and what
// `insert` and `delete` answer when it is not. PyreonDatabaseTest.kt has the same
// steps. NOT @main: PyreonBluetoothTests owns this directory's entry point.
//
// A second backend over the same directory is what a relaunch is.

import Foundation

enum PyreonDatabaseTests {
    static func expect(_ cond: Bool, _ what: String) {
        if !cond {
            FileHandle.standardError.write("FAIL: PyreonDatabaseTests: \(what)\n".data(using: .utf8)!)
            exit(1)
        }
    }

    static func runAll() {
        savesAcrossLaunches()
        saysWhetherAChangeIsSaved()
        doesNotWriteOverAFileItCannotRead()
        survivesACorruptFile()
        screensDoNotDropEachOthersRecords()
        aFileThatIsGoneIsAnEmptyCollection()
        aFileThatHasComeBackIsReadAgain()
        onDiskFormatMatchesKotlinBytes()
        print("[PyreonDatabaseTests] all assertions passed")
    }

    static func withDirectory(_ body: (URL) -> Void) {
        let dir = FileManager.default.temporaryDirectory
            .appendingPathComponent("pyreon-db-test-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        body(dir)
    }

    static func ids(_ backend: FileDatabaseBackend) -> [String] { backend.all("notes").map(\.id) }

    static func savesAcrossLaunches() {
        withDirectory { dir in
            let db = PyreonDatabase(backend: FileDatabaseBackend(directory: dir))
            expect(db.insert("notes", PyreonRecord(id: "1", fields: ["text": "one"])), "an insert that is saved returns true")
            // The answer may be ignored: no warning.
            db.insert("notes", PyreonRecord(id: "2"))
            db.insert("notes", PyreonRecord(id: "1", fields: ["text": "changed"]))
            db.insert("notes", PyreonRecord(id: "3"))
            expect(db.delete("notes", id: "2"), "a delete that is saved returns true")
            expect(!db.delete("notes", id: "2"), "delete of an absent id returns false, as on the web")
            expect(ids(FileDatabaseBackend(directory: dir)) == ["1", "3"], "a relaunch reads what was saved, in order")
        }
    }

    // As with a full disk no write works: a FILE lies where the directory belongs.
    static func saysWhetherAChangeIsSaved() {
        withDirectory { dir in
            let place = dir.appendingPathComponent("db")
            try? "in the way".write(to: place, atomically: true, encoding: .utf8)
            var reported: [String] = []
            let db = PyreonDatabase(backend: FileDatabaseBackend(directory: place, onError: { op, _ in reported.append(op) }))
            reported = []
            expect(!db.insert("notes", PyreonRecord(id: "1", fields: ["text": "one"])), "an insert that is not saved returns false")
            expect(db.get("notes", id: "1")?.fields["text"] == "one", "but the record can be read")
            expect(!db.insert("notes", PyreonRecord(id: "1", fields: ["text": "changed"])), "a change that is not saved returns false")
            expect(db.all("notes").map { $0.fields["text"] } == ["changed"], "but it can be read")
            expect(!db.insert("notes", PyreonRecord(id: "2")), "each write is tried")
            expect(!db.delete("notes", id: "2"), "a delete that is not saved returns false")
            expect(db.get("notes", id: "2") == nil, "but the record is gone")
            expect(reported == Array(repeating: "flush:notes", count: 4), "each failed write is reported: \(reported)")

            try? FileManager.default.removeItem(at: place)
            try? FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
            expect(db.insert("notes", PyreonRecord(id: "3")), "an insert that is saved returns true")
            expect(db.delete("notes", id: "3"), "a delete that is saved returns true")
            expect(
                FileDatabaseBackend(directory: place).all("notes") == [PyreonRecord(id: "1", fields: ["text": "changed"])],
                "what was only in memory is saved with the next change"
            )
        }
    }

    // A file that is locked until the device is unlocked is there, and holds
    // everything. A directory in its place fails in the same way.
    static func doesNotWriteOverAFileItCannotRead() {
        withDirectory { dir in
            let fm = FileManager.default
            let file = dir.appendingPathComponent("notes.json")
            let aside = dir.appendingPathComponent("aside")
            let before = FileDatabaseBackend(directory: dir)
            before.insert("notes", PyreonRecord(id: "1"))
            before.insert("notes", PyreonRecord(id: "2", fields: ["text": "saved"]))
            try? fm.moveItem(at: file, to: aside)
            try? fm.createDirectory(at: file, withIntermediateDirectories: true)

            var reported: [String] = []
            let db = FileDatabaseBackend(directory: dir, onError: { op, _ in reported.append(op) })
            expect(ids(db) == [], "nothing is known")
            expect(!db.insert("notes", PyreonRecord(id: "2", fields: ["text": "default"])), "nothing can be saved")
            expect(!db.insert("notes", PyreonRecord(id: "3")), "nothing can be saved")
            expect(ids(db) == ["2", "3"], "but it can be read")
            expect(Set(reported) == ["load:notes"], "reported, and no write tried: \(reported)")

            try? fm.removeItem(at: file)
            try? fm.moveItem(at: aside, to: file)
            expect(ids(db) == ["1", "2", "3"], "what the file does not have is added to it")
            expect(db.get("notes", id: "2")?.fields["text"] == "saved", "what it has counts")
            expect(db.insert("notes", PyreonRecord(id: "4")), "saved")
            let relaunched = FileDatabaseBackend(directory: dir)
            expect(ids(relaunched) == ["1", "2", "3", "4"], "nothing is lost")
            expect(relaunched.get("notes", id: "2")?.fields["text"] == "saved", "nobody knew the saved one, so it stays")
            expect(db.insert("notes", PyreonRecord(id: "2", fields: ["text": "changed"])), "now it is known, and can be replaced")
            expect(FileDatabaseBackend(directory: dir).get("notes", id: "2")?.fields["text"] == "changed", "it is replaced")
        }
    }

    static func survivesACorruptFile() {
        withDirectory { dir in
            try? "{ not json".write(to: dir.appendingPathComponent("notes.json"), atomically: true, encoding: .utf8)
            var reported: [String] = []
            let db = FileDatabaseBackend(directory: dir, onError: { op, _ in reported.append(op) })
            expect(ids(db) == [], "a corrupt file is an empty collection")
            expect(reported == ["load:notes"], "and is reported once: \(reported)")
            expect(db.insert("notes", PyreonRecord(id: "1")), "it is written anew")
            expect(ids(FileDatabaseBackend(directory: dir)) == ["1"], "it is written anew")
        }
    }

    /// Its Application Support is a directory of the test.
    final class HomeInADirectory: FileManager, @unchecked Sendable {
        let home: URL
        init(_ home: URL) {
            self.home = home
            super.init()
        }
        override func urls(for directory: FileManager.SearchPathDirectory, in mask: FileManager.SearchPathDomainMask) -> [URL] { [home] }
    }

    // `PyreonDatabase()` of two screens. Each used to read the file once, and to
    // write back what it knew.
    static func screensDoNotDropEachOthersRecords() {
        withDirectory { dir in
            let home = HomeInADirectory(dir)
            let list = FileDatabaseBackend(fileManager: home)
            let editor = FileDatabaseBackend(fileManager: home)
            list.insert("notes", PyreonRecord(id: "1"))
            expect(ids(editor) == ["1"], "a screen sees what another one inserted")
            expect(list.insert("notes", PyreonRecord(id: "2")), "saved")
            expect(editor.insert("notes", PyreonRecord(id: "3")), "saved")
            expect(ids(list) == ["1", "2", "3"], "every screen has all of them")
            let onDisk = FileDatabaseBackend(directory: list.directoryURL)
            expect(ids(onDisk) == ["1", "2", "3"], "saved means still there after a relaunch")
        }
    }

    // An app that empties its database deletes the files, or the directory.
    static func aFileThatIsGoneIsAnEmptyCollection() {
        withDirectory { dir in
            let home = HomeInADirectory(dir)
            let list = FileDatabaseBackend(fileManager: home)
            let editor = FileDatabaseBackend(fileManager: home)
            let place = list.directoryURL
            list.insert("notes", PyreonRecord(id: "1"))
            list.insert("cities", PyreonRecord(id: "1"))
            try? FileManager.default.removeItem(at: place.appendingPathComponent("notes.json"))
            expect(ids(editor) == [], "nothing is read")
            expect(list.get("notes", id: "1") == nil, "on no screen")
            expect(list.all("cities").count == 1, "another collection stays")
            expect(editor.insert("notes", PyreonRecord(id: "2")), "saved")
            expect(ids(FileDatabaseBackend(directory: place)) == ["2"], "only what is new is written")

            try? FileManager.default.removeItem(at: place)
            expect(!list.delete("notes", id: "2"), "there is none")
            expect(list.insert("notes", PyreonRecord(id: "3")), "the directory is made again")
            expect(list.all("cities").isEmpty, "every collection is empty")
            expect(ids(FileDatabaseBackend(directory: place)) == ["3"], "only what is new is written")
        }
    }

    // A memory card that was taken out and put in again.
    static func aFileThatHasComeBackIsReadAgain() {
        withDirectory { dir in
            let place = dir.appendingPathComponent("db")
            let away = dir.appendingPathComponent("away")
            let db = FileDatabaseBackend(directory: place)
            db.insert("notes", PyreonRecord(id: "1"))

            try? FileManager.default.moveItem(at: place, to: away)
            expect(ids(db) == [], "nothing is read while it is gone")
            try? FileManager.default.moveItem(at: away, to: place)
            expect(db.insert("notes", PyreonRecord(id: "2")), "saved")
            expect(ids(FileDatabaseBackend(directory: place)) == ["1", "2"], "nothing is written over")

            try? FileManager.default.moveItem(at: place, to: away)
            try? "in the way".write(to: place, atomically: true, encoding: .utf8)
            expect(!db.insert("notes", PyreonRecord(id: "3")), "not saved while it is gone")
            try? FileManager.default.removeItem(at: place)
            try? FileManager.default.moveItem(at: away, to: place)
            expect(ids(db) == ["1", "2", "3"], "what was inserted meanwhile goes on top")
            expect(db.delete("notes", id: "1"), "saved")
            expect(ids(FileDatabaseBackend(directory: place)) == ["2", "3"], "all of it is saved")
        }
    }

    // Two encoders drift the moment nothing compares them.
    static func onDiskFormatMatchesKotlinBytes() {
        withDirectory { dir in
            let record = PyreonRecord(id: "1", fields: ["done": "false", "text": "buy \"milk\""])
            FileDatabaseBackend(directory: dir).insert("todos", record)
            let raw = try? String(contentsOf: dir.appendingPathComponent("todos.json"), encoding: .utf8)
            let expected = #"[{"fields":{"done":"false","text":"buy \"milk\""},"id":"1"}]"#
            expect(raw == expected, "the format drifted from Kotlin: \(raw ?? "no file")")
        }
    }
}
