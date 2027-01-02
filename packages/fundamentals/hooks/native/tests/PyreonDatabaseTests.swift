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
        aFullDiskTakesWhatFits()
        whatWaitedForTheFileGoesAlong()
        aFullDiskWithACorruptFileIsNotWrittenInPart()
        anyOrderOfChangesOnADiskWithLittleRoom()
        doesNotWriteOverAFileItCannotRead()
        survivesACorruptFile()
        screensDoNotDropEachOthersRecords()
        aFileThatIsGoneIsAnEmptyCollection()
        aFileThatHasComeBackIsReadAgain()
        eachCollectionHasAFileOfItsOwn()
        memoryAndFileGoTogether()
        twoNamesThatHadOneFileKeepTheirOwnRecords()
        theFileOfAnEarlierVersionGoesToOneCollection()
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
            expect(db.delete("notes", id: "2"), "a record that was never saved is gone for good")
            expect(db.get("notes", id: "2") == nil, "nobody can read it")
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

    /// While `body` runs, this process can write no file of more than `limit` bytes: a disk without room.
    static func withRoom<T>(for limit: Int, _ body: () -> T) -> T {
        var before = rlimit()
        getrlimit(RLIMIT_FSIZE, &before)
        var now = rlimit(rlim_cur: rlim_t(limit), rlim_max: before.rlim_max)
        // Without this the system ends the process instead of refusing the write.
        signal(SIGXFSZ, SIG_IGN)
        setrlimit(RLIMIT_FSIZE, &now)
        defer { setrlimit(RLIMIT_FSIZE, &before) }
        return body()
    }

    static func note(_ id: String, _ length: Int) -> PyreonRecord {
        PyreonRecord(id: id, fields: ["text": String(repeating: "x", count: length)])
    }

    static func aFullDiskTakesWhatFits() {
        withDirectory { dir in
            let fm = FileManager.default
            var reported: [String] = []
            let db = FileDatabaseBackend(directory: dir, onError: { op, _ in reported.append(op) })
            func saved() -> [String] {
                FileDatabaseBackend(directory: dir).all("notes").map { "\($0.id):\($0.fields["text"]?.count ?? -1)" }
            }
            func insert(_ id: String, _ length: Int, _ limit: Int) -> Bool { withRoom(for: limit) { db.insert("notes", note(id, length)) } }
            func delete(_ id: String, _ limit: Int) -> Bool { withRoom(for: limit) { db.delete("notes", id: id) } }
            db.insert("notes", note("1", 40))
            db.insert("notes", note("2", 40))
            db.insert("notes", note("3", 40))
            let limit = (try? Data(contentsOf: dir.appendingPathComponent("notes.json")).count) ?? 0

            expect(!insert("large", 500, limit), "a large record does not fit")
            expect(!insert("small", 1, limit), "nor does a small one, on a disk without any room")
            expect(delete("2", limit), "a record can be deleted to make room")
            expect(saved() == ["1:40", "3:40", "small:1"], "what fits into the room it leaves goes along: \(saved())")
            expect(insert("1", 10, limit), "a record can get a smaller value")
            expect(insert("4", 5, limit), "one that fits is saved")
            expect(saved() == ["1:10", "3:40", "small:1", "4:5"], "in the same order: \(saved())")
            expect(ids(db) == ["1", "3", "large", "small", "4"], "the one that waits can be read")
            expect(reported == Array(repeating: "flush:notes", count: 5), "reported once with each change: \(reported)")
            expect((try? fm.contentsOfDirectory(atPath: dir.path)) == ["notes.json"], "no other file stays")

            expect(!delete("1", 10), "a delete that is not saved returns false")
            expect(db.get("notes", id: "1") == nil, "but the record is gone")
            expect(saved() == ["1:10", "3:40", "small:1", "4:5"], "it is back after a relaunch")
            expect(delete("large", 10), "a record that was never saved is gone for good")

            db.insert("notes", note("large", 500))
            expect(saved() == ["3:40", "small:1", "4:5", "large:500"], "what waited is saved with the next change: \(saved())")
            expect(reported.count == 7, "nothing is reported when all of it is saved: \(reported)")
        }
    }

    static func whatWaitedForTheFileGoesAlong() {
        withDirectory { dir in
            let fm = FileManager.default
            let file = dir.appendingPathComponent("notes.json")
            let aside = dir.appendingPathComponent("aside")
            let before = FileDatabaseBackend(directory: dir)
            for one in [note("1", 40), PyreonRecord(id: "2"), PyreonRecord(id: "3")] { before.insert("notes", one) }
            let limit = (try? Data(contentsOf: file).count) ?? 0
            try? fm.moveItem(at: file, to: aside)
            try? fm.createDirectory(at: file, withIntermediateDirectories: true)
            let db = FileDatabaseBackend(directory: dir)
            expect(!db.insert("notes", note("2", 4)) && !db.insert("notes", note("4", 4)), "nothing can be saved")
            try? fm.removeItem(at: file)
            try? fm.moveItem(at: aside, to: file)
            expect(!withRoom(for: limit) { db.insert("notes", note("large", 500)) }, "a large record does not fit")
            expect(withRoom(for: limit) { db.delete("notes", id: "1") }, "a record can be deleted to make room")
            expect(
                FileDatabaseBackend(directory: dir).all("notes") == [PyreonRecord(id: "2"), PyreonRecord(id: "3"), note("4", 4)],
                "what the file did not have goes along"
            )
        }
    }

    static func aFullDiskWithACorruptFileIsNotWrittenInPart() {
        withDirectory { dir in
            let file = dir.appendingPathComponent("notes.json")
            let db = FileDatabaseBackend(directory: dir)
            db.insert("notes", note("1", 40))
            db.insert("notes", note("2", 40))
            let limit = (try? Data(contentsOf: file).count) ?? 0
            try? "{ not json".write(to: file, atomically: true, encoding: .utf8)
            expect(!withRoom(for: limit) { db.insert("notes", note("large", 500)) }, "a large record does not fit")
            expect(!withRoom(for: limit) { db.insert("notes", note("1", 10)) }, "one record alone is not written")
            expect((try? String(contentsOf: file, encoding: .utf8)) == "{ not json", "nothing is written")
            expect(db.delete("notes", id: "large"), "saved")
            expect(FileDatabaseBackend(directory: dir).all("notes") == [note("1", 10), note("2", 40)], "the collection is written as the app knows it")
        }
    }

    /// SplitMix64: the same cases in every run.
    struct Seeded: RandomNumberGenerator {
        var state: UInt64
        mutating func next() -> UInt64 {
            state &+= 0x9E37_79B9_7F4A_7C15
            var z = state
            z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
            z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
            return z ^ (z >> 31)
        }
    }

    static func anyOrderOfChangesOnADiskWithLittleRoom() {
        withDirectory { dir in
            func byId(_ records: [PyreonRecord]) -> [String: PyreonRecord] {
                Dictionary(uniqueKeysWithValues: records.map { ($0.id, $0) })
            }
            func bytes(_ records: [PyreonRecord]) -> Int {
                let rows = records.map { ["id": $0.id, "fields": $0.fields] as [String: Any] }
                return (try? JSONSerialization.data(withJSONObject: rows).count) ?? 0
            }
            var ran: Set<[String]> = []
            for seed in 1...300 {
                var random = Seeded(state: UInt64(seed))
                let name = "notes\(seed)"
                let db = FileDatabaseBackend(directory: dir)
                var limit = 200
                var steps: [String] = []
                for _ in 0..<15 {
                    if Int.random(in: 0..<5, using: &random) == 0 { limit = Int.random(in: 60..<360, using: &random) }
                    let id = "\(Int.random(in: 0..<5, using: &random))"
                    let length = Int.random(in: 0..<120, using: &random)
                    let record = Int.random(in: 0..<3, using: &random) == 0 ? nil : note(id, length)
                    let before = byId(FileDatabaseBackend(directory: dir).all(name))
                    let isThere = db.get(name, id: id) != nil
                    let answer = withRoom(for: limit) { record.map { db.insert(name, $0) } ?? db.delete(name, id: id) }
                    steps.append("\(id) \(record == nil ? -1 : length) in \(limit): \(answer)")
                    let all = db.all(name), stored = FileDatabaseBackend(directory: dir).all(name)
                    let now = byId(all), after = byId(stored)
                    var alone = before
                    alone[id] = record
                    expect(now[id] == record, "what was changed last can be read: \(steps)")
                    if record == nil && !isThere {
                        expect(!answer && after == before, "there was none: \(steps)")
                    } else {
                        expect(answer == (after[id] == record), "the answer says what is on the disk: \(steps)")
                        expect(answer || after == before, "nothing else is written when it is not saved: \(steps)")
                        expect(answer || bytes(Array(alone.values)) > limit, "what fits by itself is saved: \(steps)")
                        expect(bytes(all) > limit || stored == all, "all that fits is saved, in order: \(steps)")
                    }
                    for one in Set(now.keys).union(before.keys).union(after.keys) {
                        expect(after[one] == before[one] || after[one] == now[one], "\(one) is what it was, or what it is now: \(steps)")
                        if after == before || after[one] == now[one] || limit < bytes(Array(before.values)) { continue }
                        var more = after
                        more[one] = now[one]
                        expect(bytes(Array(more.values)) > bytes(Array(before.values)), "\(one) had no room: \(steps)")
                    }
                    expect(after == before || stored.map(\.id).filter { now[$0] != nil } == all.map(\.id).filter { after[$0] != nil }, "in the same order: \(steps)")
                }
                ran.insert(steps)
            }
            expect(ran.count == 300, "different cases: \(ran.count)")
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

    // PyreonDatabaseTest.kt has the same steps. The first three had one file before 0.64, `%0D.json`.
    static func eachCollectionHasAFileOfItsOwn() {
        withDirectory { dir in
            let names = ["\u{540D}", "\u{010D}", "\r", "\u{1F600}", "\u{1F601}", "my list", "my=0020list", "my%20list", "my\u{0420}list", "\u{E9}", "e\u{301}", "\u{1F60}0", "list", "../list", "a/b", "a.b", String(repeating: "\u{540D}", count: 50)]
            let db = FileDatabaseBackend(directory: dir)
            for (i, name) in names.enumerated() { expect(db.insert(name, PyreonRecord(id: "\(i)")), "\(name) is saved") }
            let relaunched = FileDatabaseBackend(directory: dir)
            for (i, name) in names.enumerated() { expect(relaunched.all(name).map(\.id) == ["\(i)"], "\(name) has its own record") }
            let files = (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []
            expect(files.count == names.count, "one file each: \(files)")
            expect(files.contains("list.json") && files.contains("my=0020list.json"), "they can be read by their names")
        }
    }

    // Kotlin has the same steps. Each name in turn, and then what both have, before and after a relaunch.
    static func memoryAndFileGoTogether() {
        func ids(of one: String, _ other: String) -> [[String]] {
            var all: [[String]] = []
            withDirectory { dir in
                let db = FileDatabaseBackend(directory: dir)
                for (i, name) in [one, other, one].enumerated() { expect(db.insert(name, PyreonRecord(id: "\(i)")), "saved") }
                for backend in [db, FileDatabaseBackend(directory: dir)] { all += [one, other].map { backend.all($0).map(\.id) } }
            }
            return all
        }
        // The same letter to look at, and one `String` for Swift.
        let accents = ids(of: "\u{E9}", "e\u{301}")
        expect(accents == [["0", "2"], ["1"], ["0", "2"], ["1"]], "each has its own: \(accents)")
        // These two have one file, so they are one collection.
        let empty = ids(of: "", "_")
        expect(empty == Array(repeating: ["0", "1", "2"], count: 4), "nothing is written over: \(empty)")
    }

    // U+4E2D and U+5F2D end in the same two digits, so both were in `%2D.json` before 0.64. Kotlin has the same steps.
    static func twoNamesThatHadOneFileKeepTheirOwnRecords() {
        withDirectory { dir in
            let middle = "\u{4E2D}"
            let end = "\u{5F2D}"
            let db = FileDatabaseBackend(directory: dir)
            // In turn, so that each write would take the file of the other one. Two records have the same id.
            expect(db.insert(middle, PyreonRecord(id: "1", fields: ["of": "middle"])), "saved")
            expect(db.insert(end, PyreonRecord(id: "1", fields: ["of": "end"])), "saved")
            expect(db.insert(middle, PyreonRecord(id: "2")), "saved")
            expect(db.insert(end, PyreonRecord(id: "3")), "saved")
            let relaunched = FileDatabaseBackend(directory: dir)
            expect(relaunched.all(middle).map(\.id) == ["1", "2"], "the first has its own: \(relaunched.all(middle))")
            expect(relaunched.all(end).map(\.id) == ["1", "3"], "the second has its own: \(relaunched.all(end))")
            expect(relaunched.get(middle, id: "1")?.fields == ["of": "middle"], "not the record of the other one")
            expect(relaunched.get(end, id: "1")?.fields == ["of": "end"], "not the record of the other one")
            expect(relaunched.delete(middle, id: "1"), "deleted")
            let after = FileDatabaseBackend(directory: dir)
            expect(after.all(middle).map(\.id) == ["2"], "gone from the first")
            expect(after.all(end).map(\.id) == ["1", "3"], "and only from the first")
            let files = ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).sorted()
            expect(files == ["=4E2D.json", "=5F2D.json"], "two files: \(files)")
        }
    }

    static func theFileOfAnEarlierVersionGoesToOneCollection() {
        withDirectory { dir in
            let long = String(repeating: "\u{540D}", count: 60)
            for name in ["%0D", "my%20list", String(repeating: "%0D", count: 60)] {
                try? #"[{"fields":{},"id":"before"}]"#.write(to: dir.appendingPathComponent(name + ".json"), atomically: true, encoding: .utf8)
            }
            let db = FileDatabaseBackend(directory: dir)
            expect(db.insert("\u{540D}", PyreonRecord(id: "new")), "saved")
            expect(db.all("\u{010D}").isEmpty, "the other one does not get it as well")
            expect(db.insert("\u{010D}", PyreonRecord(id: "other")), "saved")
            expect(db.get("my list", id: "before") != nil, "a read takes it over too")
            expect(db.insert(long, PyreonRecord(id: "new")), "a name that is too long now goes on with its file")
            expect((try? FileManager.default.removeItem(at: dir.appendingPathComponent("my=0020list.json"))) != nil, "it has moved")
            expect(db.all("my list").isEmpty, "a file that is gone is an empty collection")
            let relaunched = FileDatabaseBackend(directory: dir)
            for name in ["\u{540D}", long] { expect(relaunched.all(name).map(\.id) == ["before", "new"], "nothing is lost") }
            expect(relaunched.all("\u{010D}").map(\.id) == ["other"], "each has its own")
            expect(relaunched.all("my list").isEmpty, "it does not come back")
            // The app went back to the earlier version for a while, which wrote its own file again.
            let old = dir.appendingPathComponent("%0D.json")
            try? #"[{"fields":{},"id":"meanwhile"}]"#.write(to: old, atomically: true, encoding: .utf8)
            expect(FileDatabaseBackend(directory: dir).all("\u{540D}").map(\.id) == ["before", "new"], "its own file counts")
            expect(FileManager.default.fileExists(atPath: old.path), "the old one stays")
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
