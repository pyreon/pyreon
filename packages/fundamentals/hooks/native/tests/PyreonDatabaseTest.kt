// Smoke tests for PyreonDatabase — the structured local store. Dependency-
// free `check(...)` harness; runs via `verify-kotlin.ts --service=PyreonDatabase`.
//
// Scope: the facade + in-memory backend contract (insert/get/all/delete/find/
// count, upsert, ordering, delete's removed flag, collection isolation). The real
// Room backend is the app's / Android-CI's responsibility.

package com.pyreon.runtime

import java.io.File

fun testDbInsertGet() {
    val db = PyreonDatabase(InMemoryDatabaseBackend())
    check(db.get("todos", "1") == null) { "absent record reads null" }
    val r = PyreonRecord("1", mapOf("text" to "buy milk", "done" to "false"))
    db.insert("todos", r)
    check(db.get("todos", "1") == r) { "inserted record reads back" }
    check(db.get("todos", "1")?.fields?.get("text") == "buy milk") { "fields carried" }
}

fun testDbUpsert() {
    val db = PyreonDatabase(InMemoryDatabaseBackend())
    db.insert("todos", PyreonRecord("1", mapOf("done" to "false")))
    db.insert("todos", PyreonRecord("1", mapOf("done" to "true")))
    check(db.get("todos", "1")?.fields?.get("done") == "true") { "insert upserts by id" }
    check(db.count("todos") == 1L) { "upsert doesn't duplicate" }
}

fun testDbAllPreservesInsertionOrder() {
    val db = PyreonDatabase(InMemoryDatabaseBackend())
    db.insert("todos", PyreonRecord("a"))
    db.insert("todos", PyreonRecord("b"))
    db.insert("todos", PyreonRecord("c"))
    check(db.all("todos").map { it.id } == listOf("a", "b", "c")) { "all() preserves insertion order" }
    // upsert keeps original position
    db.insert("todos", PyreonRecord("a", mapOf("x" to "1")))
    check(db.all("todos").map { it.id } == listOf("a", "b", "c")) { "upsert keeps position" }
}

fun testDbDelete() {
    val db = PyreonDatabase(InMemoryDatabaseBackend())
    db.insert("todos", PyreonRecord("1"))
    check(db.count("todos") == 1L) { "one record" }
    check(db.delete("todos", "1")) { "delete returns true" }
    check(db.get("todos", "1") == null) { "deleted record gone" }
    check(db.count("todos") == 0L) { "count back to zero" }
}

fun testDbDeleteAbsentReturnsFalse() {
    val db = PyreonDatabase(InMemoryDatabaseBackend())
    check(!db.delete("todos", "never")) { "delete of an absent id is a no-op that returns false, as on the web" }
}

fun testDbFind() {
    val db = PyreonDatabase(InMemoryDatabaseBackend())
    db.insert("todos", PyreonRecord("1", mapOf("done" to "false")))
    db.insert("todos", PyreonRecord("2", mapOf("done" to "true")))
    db.insert("todos", PyreonRecord("3", mapOf("done" to "false")))
    val open = db.find("todos", "done", "false")
    check(open.map { it.id } == listOf("1", "3")) { "find returns matching records in order" }
    check(db.find("todos", "done", "true").size == 1) { "find on other value" }
    check(db.find("todos", "missing", "x").isEmpty()) { "find on missing field → empty" }
}

fun testDbCollectionsAreIsolated() {
    val db = PyreonDatabase(InMemoryDatabaseBackend())
    db.insert("todos", PyreonRecord("1"))
    db.insert("notes", PyreonRecord("1"))
    check(db.count("todos") == 1L) { "todos has 1" }
    check(db.count("notes") == 1L) { "notes has 1 (same id, different collection)" }
    db.delete("todos", "1")
    check(db.get("todos", "1") == null) { "todos record deleted" }
    check(db.get("notes", "1") != null) { "notes record isolated from todos delete" }
}

/** A custom backend is honored (call-counting spy) — pins the pluggable
 * contract so an app injecting Room gets exactly these calls. */
fun testDbFacadeRoutesThroughBackend() {
    var inserts = 0
    var finds = 0
    val spy = object : PyreonDatabaseBackend {
        private val inner = InMemoryDatabaseBackend()
        override fun insert(collection: String, record: PyreonRecord): Boolean {
            inserts++
            inner.insert(collection, record)
            return record.id != "refused"
        }
        override fun get(collection: String, id: String) = inner.get(collection, id)
        override fun all(collection: String) = inner.all(collection)
        override fun delete(collection: String, id: String) = inner.delete(collection, id)
        override fun find(collection: String, field: String, value: String): List<PyreonRecord> {
            finds++; return inner.find(collection, field, value)
        }
    }
    val db = PyreonDatabase(spy)
    check(db.insert("c", PyreonRecord("1", mapOf("k" to "v")))) { "the answer of insert is the backend's" }
    check(!db.insert("c", PyreonRecord("refused"))) { "the answer of insert is the backend's" }
    db.find("c", "k", "v")
    check(inserts == 2) { "insert routed through backend" }
    check(finds == 1) { "find routed through backend" }
}


// ---------------------------------------------------------------------------
// FileDatabaseBackend — the DEFAULT the compiler emit uses, and the whole
// reason `useDatabase` exists over `PyreonStorage`.
//
// The bug these lock: the facade used to default to the in-memory backend, so
// an app that inserted records and relaunched found them gone — silently, with
// no warning and no error.
//
// A SECOND backend over the SAME directory is exactly what a relaunch is: no
// in-process cache carries over, so anything the second instance reads came
// off the disk. These run for real (plain `java.io.File`, no stubs), which is
// why the Android Context factory lives in its own file.

private fun tempDbDir(label: String): File {
    val dir = File(System.getProperty("java.io.tmpdir"), "pyreon-db-$label-${System.nanoTime()}")
    dir.mkdirs()
    return dir
}

fun testFileBackendPersistsAcrossInstances() {
    val dir = tempDbDir("persist")
    try {
        PyreonDatabase(FileDatabaseBackend(dir)).insert("txns", PyreonRecord("t1", mapOf("amount" to "4200")))
        val relaunched = PyreonDatabase(FileDatabaseBackend(dir))
        check(relaunched.get("txns", "t1")?.fields?.get("amount") == "4200") {
            "a fresh backend over the same dir must read what the first wrote"
        }
    } finally {
        dir.deleteRecursively()
    }
}

fun testFileBackendPersistsOrderAndUpserts() {
    val dir = tempDbDir("order")
    try {
        val a = FileDatabaseBackend(dir)
        a.insert("todos", PyreonRecord("1", mapOf("done" to "false")))
        a.insert("todos", PyreonRecord("2", mapOf("done" to "true")))
        a.insert("todos", PyreonRecord("3", mapOf("done" to "false")))
        a.insert("todos", PyreonRecord("1", mapOf("done" to "true"))) // upsert

        val b = FileDatabaseBackend(dir)
        check(b.all("todos").map { it.id } == listOf("1", "2", "3")) { "insertion order survives the round trip" }
        check(b.get("todos", "1")?.fields?.get("done") == "true") { "upsert persisted" }
        check(b.find("todos", "done", "true").map { it.id } == listOf("1", "2")) { "find over reloaded data" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testFileBackendPersistsDeletes() {
    // A delete that only clears the cache would "work" in-process and
    // resurrect the record on relaunch — the nastier half of the bug.
    val dir = tempDbDir("delete")
    try {
        val a = FileDatabaseBackend(dir)
        a.insert("todos", PyreonRecord("1"))
        a.insert("todos", PyreonRecord("2"))
        check(a.delete("todos", "1")) { "file backend: delete of a present id returns true" }
        check(!a.delete("todos", "1")) { "file backend: delete of an absent id returns false, as on the web" }

        val b = FileDatabaseBackend(dir)
        check(b.get("todos", "1") == null) { "deleted record must not come back" }
        check(b.all("todos").map { it.id } == listOf("2")) { "survivor remains" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testFileBackendSaysWhetherAChangeIsSaved() {
    // As with a full disk no write works: a FILE lies where the directory
    // belongs. PyreonDatabaseTests.swift has the same steps.
    val dir = tempDbDir("refused")
    val place = File(dir, "db")
    try {
        place.writeText("in the way")
        val reported = mutableListOf<String>()
        val db = PyreonDatabase(FileDatabaseBackend(place) { op, _ -> reported.add(op) })
        check(!db.insert("notes", PyreonRecord("1", mapOf("text" to "one")))) { "an insert that is not saved returns false" }
        check(db.get("notes", "1")?.fields?.get("text") == "one") { "but the record can be read" }
        check(!db.insert("notes", PyreonRecord("1", mapOf("text" to "changed")))) { "a change that is not saved returns false" }
        check(db.all("notes").map { it.fields["text"] } == listOf("changed")) { "but it can be read" }
        check(!db.insert("notes", PyreonRecord("2"))) { "each write is tried" }
        check(db.delete("notes", "2")) { "a record that was never saved is gone for good" }
        check(db.get("notes", "2") == null) { "nobody can read it" }
        check(reported == List(4) { "flush:notes" }) { "each failed write is reported: $reported" }

        check(place.delete() && place.mkdirs()) { "setup: from here on writes work" }
        check(db.insert("notes", PyreonRecord("3"))) { "an insert that is saved returns true" }
        check(db.delete("notes", "3")) { "a delete that is saved returns true" }
        check(FileDatabaseBackend(place).all("notes") == listOf(PyreonRecord("1", mapOf("text" to "changed")))) {
            "what was only in memory is saved with the next change"
        }
    } finally {
        dir.deleteRecursively()
    }
}

fun testFileBackendKeepsTheFileWhenAWriteFails() {
    val dir = tempDbDir("intact")
    try {
        FileDatabaseBackend(dir).insert("notes", PyreonRecord("1"))
        // The write goes to this name first, and cannot.
        val tmp = File(dir, "notes.tmp")
        check(tmp.mkdirs() && File(tmp, "x").createNewFile()) { "setup" }
        val db = FileDatabaseBackend(dir)
        check(!db.insert("notes", PyreonRecord("2"))) { "not saved" }
        check(!db.delete("notes", "1")) { "not saved" }
        check(FileDatabaseBackend(dir).all("notes").map { it.id } == listOf("1")) { "what was saved before stays" }
    } finally {
        dir.deleteRecursively()
    }
}

/** A disk that takes files of [limit] bytes at most. The one over that is written as far as there is room. */
private fun FileDatabaseBackend.withRoomFor(limit: () -> Int): FileDatabaseBackend = apply {
    val write = { file: File, text: String ->
        val bytes = text.toByteArray()
        file.writeBytes(bytes.copyOf(minOf(bytes.size, limit())))
        if (bytes.size > limit()) throw java.io.IOException("No space left on device")
    }
    FileDatabaseBackend::class.java.getDeclaredField("writeFile").apply { isAccessible = true }.set(this, write)
}

private fun note(id: String, length: Int): PyreonRecord = PyreonRecord(id, mapOf("text" to "x".repeat(length)))

fun testAFullDiskTakesWhatFits() {
    // PyreonDatabaseTests.swift has the same steps.
    val dir = tempDbDir("full")
    try {
        var limit = 1_000_000
        val reported = mutableListOf<String>()
        val db = FileDatabaseBackend(dir) { op, _ -> reported.add(op) }.withRoomFor { limit }
        fun saved(): List<String> = FileDatabaseBackend(dir).all("notes").map { "${it.id}:${it.fields["text"]?.length}" }
        db.insert("notes", note("1", 40))
        db.insert("notes", note("2", 40))
        db.insert("notes", note("3", 40))
        limit = File(dir, "notes.json").length().toInt()

        check(!db.insert("notes", note("large", 500))) { "a large record does not fit" }
        check(!db.insert("notes", note("small", 1))) { "nor does a small one, on a disk without any room" }
        check(db.delete("notes", "2")) { "a record can be deleted to make room" }
        check(saved() == listOf("1:40", "3:40", "small:1")) { "what fits into the room it leaves goes along: ${saved()}" }
        check(db.insert("notes", note("1", 10))) { "a record can get a smaller value" }
        check(db.insert("notes", note("4", 5))) { "one that fits is saved" }
        check(saved() == listOf("1:10", "3:40", "small:1", "4:5")) { "in the same order: ${saved()}" }
        check(db.all("notes").map { it.id } == listOf("1", "3", "large", "small", "4")) { "the one that waits can be read" }
        check(reported.toSet() == setOf("flush:notes") && reported.size == 5) { "reported once with each change: $reported" }
        check(dir.list()!!.toList() == listOf("notes.json")) { "no other file stays" }

        limit = 10
        check(!db.delete("notes", "1")) { "a delete that is not saved returns false" }
        check(db.get("notes", "1") == null) { "but the record is gone" }
        check(saved() == listOf("1:10", "3:40", "small:1", "4:5")) { "it is back after a relaunch" }
        check(db.delete("notes", "large")) { "a record that was never saved is gone for good" }

        limit = 1_000_000
        db.insert("notes", note("large", 500))
        check(saved() == listOf("3:40", "small:1", "4:5", "large:500")) { "what waited is saved with the next change: ${saved()}" }
        check(reported.size == 7) { "nothing is reported when all of it is saved: $reported" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testWhatWaitedForTheFileGoesAlong() {
    val dir = tempDbDir("full-later")
    try {
        val file = File(dir, "notes.json")
        val aside = File(dir, "aside")
        FileDatabaseBackend(dir).apply { for (one in listOf(note("1", 40), PyreonRecord("2"), PyreonRecord("3"))) insert("notes", one) }
        check(file.renameTo(aside) && file.mkdirs()) { "setup: the file cannot be read" }
        var limit = 1_000_000
        val db = FileDatabaseBackend(dir).withRoomFor { limit }
        check(!db.insert("notes", note("2", 4)) && !db.insert("notes", note("4", 4))) { "nothing can be saved" }
        check(file.delete() && aside.renameTo(file)) { "setup: the file can be read" }
        limit = file.length().toInt()
        check(!db.insert("notes", note("large", 500))) { "a large record does not fit" }
        check(db.delete("notes", "1")) { "a record can be deleted to make room" }
        check(FileDatabaseBackend(dir).all("notes") == listOf(PyreonRecord("2"), PyreonRecord("3"), note("4", 4))) { "what the file did not have goes along" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testAFullDiskWithACorruptFileIsNotWrittenInPart() {
    val dir = tempDbDir("full-corrupt")
    try {
        val file = File(dir, "notes.json")
        var limit = 1_000_000
        val db = FileDatabaseBackend(dir).withRoomFor { limit }
        db.insert("notes", note("1", 40))
        db.insert("notes", note("2", 40))
        limit = file.length().toInt()
        file.writeText("{ not json")
        check(!db.insert("notes", note("large", 500))) { "a large record does not fit" }
        check(!db.insert("notes", note("1", 10))) { "one record alone is not written" }
        check(file.readText() == "{ not json") { "nothing is written" }
        limit = 1_000_000
        check(db.delete("notes", "large")) { "saved" }
        check(FileDatabaseBackend(dir).all("notes") == listOf(note("1", 10), note("2", 40))) { "the collection is written as the app knows it" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testAnyOrderOfChangesOnADiskWithLittleRoom() {
    val dir = tempDbDir("little-room")
    val ran = mutableSetOf<List<String>>()
    try {
        for (seed in 1..300) {
            val random = kotlin.random.Random(seed)
            val name = "notes$seed"
            val bytes = { records: Collection<PyreonRecord> -> PyreonRecordJson.encode(records.toList()).toByteArray().size }
            val onDisk = { FileDatabaseBackend(dir).all(name).associateBy { it.id } }
            var limit = 200
            val db = FileDatabaseBackend(dir).withRoomFor { limit }
            val steps = mutableListOf<String>()
            repeat(15) {
                if (random.nextInt(5) == 0) limit = 60 + random.nextInt(300)
                val id = "${random.nextInt(5)}"
                val before = onDisk()
                val record = if (random.nextInt(3) == 0) null else note(id, random.nextInt(120))
                val isThere = db.get(name, id) != null
                val answer = if (record == null) db.delete(name, id) else db.insert(name, record)
                steps.add("$id ${record?.fields?.get("text")?.length} in $limit: $answer")
                val now = db.all(name).associateBy { it.id }
                val after = onDisk()
                val alone = if (record == null) before - id else before + (id to record)
                check(now[id] == record) { "what was changed last can be read: $steps" }
                if (record == null && !isThere) check(!answer && after == before) { "there was none: $steps" }
                else {
                    check(answer == (after[id] == record)) { "the answer says what is on the disk: $steps" }
                    check(answer || after == before) { "nothing else is written when it is not saved: $steps" }
                    check(answer || bytes(alone.values) > limit) { "what fits by itself is saved: $steps" }
                    if (bytes(now.values) <= limit) check(after == now && after.keys.toList() == now.keys.toList()) { "all that fits is saved, in order: $steps" }
                }
                for (one in now.keys + before.keys + after.keys) {
                    check(after[one] == before[one] || after[one] == now[one]) { "$one is what it was, or what it is now: $steps" }
                    if (after == before || after[one] == now[one] || limit < bytes(before.values)) continue
                    val more = now[one]?.let { after + (one to it) } ?: (after - one)
                    check(bytes(more.values) > bytes(before.values)) { "$one had no room: $steps" }
                }
                check(after == before || after.keys.filter { it in now } == now.keys.filter { it in after }) { "in the same order: $steps" }
            }
            ran.add(steps)
        }
        check(ran.size == 300) { "different cases: ${ran.size}" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testFileBackendDoesNotWriteOverAFileItCannotRead() {
    // A locked file, or a disk with an error: it is there, and it may still hold
    // everything. A directory in its place fails in the same way for every user.
    val dir = tempDbDir("unreadable")
    try {
        val file = File(dir, "notes.json")
        FileDatabaseBackend(dir).apply { insert("notes", PyreonRecord("1")); insert("notes", PyreonRecord("2", mapOf("text" to "saved"))) }
        val aside = File(dir, "aside")
        check(file.renameTo(aside) && file.mkdirs()) { "setup: the file cannot be read" }

        val reported = mutableListOf<String>()
        val db = FileDatabaseBackend(dir) { op, _ -> reported.add(op) }
        check(db.all("notes").isEmpty()) { "nothing is known" }
        check(!db.insert("notes", PyreonRecord("2", mapOf("text" to "default")))) { "nothing can be saved" }
        check(!db.insert("notes", PyreonRecord("3"))) { "nothing can be saved" }
        check(db.all("notes").map { it.id } == listOf("2", "3")) { "but it can be read" }
        check(reported.toSet() == setOf("load:notes")) { "reported, and no write tried: $reported" }

        check(file.delete() && aside.renameTo(file)) { "setup: the file can be read" }
        check(db.all("notes").map { it.id } == listOf("1", "2", "3")) { "what the file does not have is added to it" }
        check(db.get("notes", "2")?.fields?.get("text") == "saved") { "what it has counts" }
        check(db.insert("notes", PyreonRecord("4"))) { "saved" }
        val relaunched = FileDatabaseBackend(dir)
        check(relaunched.all("notes").map { it.id } == listOf("1", "2", "3", "4")) { "nothing is lost" }
        check(relaunched.get("notes", "2")?.fields?.get("text") == "saved") { "nobody knew the saved one, so it stays" }
        check(db.insert("notes", PyreonRecord("2", mapOf("text" to "changed")))) { "now it is known, and can be replaced" }
        check(FileDatabaseBackend(dir).get("notes", "2")?.fields?.get("text") == "changed") { "it is replaced" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testWhatIsSavedIsOnTheDisk() {
    // Java records each request to put a file on the disk. Android has no such record.
    val dir = tempDbDir("synced")
    try {
        val events = File(dir, "events.jfr").toPath()
        jdk.jfr.Recording().use {
            it.enable("jdk.FileForce").withoutThreshold()
            it.start()
            check(FileDatabaseBackend(File(dir, "db")).insert("notes", PyreonRecord("1"))) { "saved" }
            it.stop()
            it.dump(events)
        }
        val synced = jdk.jfr.consumer.RecordingFile.readAllEvents(events).map { File(it.getString("path")).name }
        check(synced == listOf("notes.tmp")) { "before the file gets its name: $synced" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testScreensOfAnAppDoNotDropEachOthersRecords() {
    // `PyreonDatabase(context)` of two screens. Each used to read the file once,
    // and to write back what it knew.
    val dir = tempDbDir("screens")
    try {
        val list = PyreonDatabase(FileDatabaseBackend.sharedOver(dir, null))
        val editor = PyreonDatabase(FileDatabaseBackend.sharedOver(dir, null))
        list.insert("notes", PyreonRecord("1"))
        check(editor.count("notes") == 1L) { "a screen sees what another one inserted" }
        check(list.insert("notes", PyreonRecord("2"))) { "saved" }
        check(editor.insert("notes", PyreonRecord("3"))) { "saved" }
        check(list.all("notes").map { it.id } == listOf("1", "2", "3")) { "every screen has all of them" }
        check(FileDatabaseBackend(dir).all("notes").map { it.id } == listOf("1", "2", "3")) { "saved means still there after a relaunch" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testAFileThatIsGoneIsAnEmptyCollection() {
    // An app that empties its database deletes the files, or the directory.
    val dir = tempDbDir("gone")
    val place = File(dir, "db")
    try {
        val list = PyreonDatabase(FileDatabaseBackend.sharedOver(place, null))
        val editor = PyreonDatabase(FileDatabaseBackend.sharedOver(place, null))
        list.insert("notes", PyreonRecord("1"))
        list.insert("cities", PyreonRecord("1"))
        check(File(place, "notes.json").delete()) { "setup" }
        check(editor.all("notes").isEmpty()) { "nothing is read" }
        check(list.get("notes", "1") == null) { "on no screen" }
        check(list.count("cities") == 1L) { "another collection stays" }
        check(editor.insert("notes", PyreonRecord("2"))) { "saved" }
        check(FileDatabaseBackend(place).all("notes").map { it.id } == listOf("2")) { "only what is new is written" }

        check(place.deleteRecursively()) { "setup" }
        check(!list.delete("notes", "2")) { "there is none" }
        check(list.insert("notes", PyreonRecord("3"))) { "the directory is made again" }
        check(list.count("cities") == 0L) { "every collection is empty" }
        check(FileDatabaseBackend(place).all("notes").map { it.id } == listOf("3")) { "only what is new is written" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testAFileThatHasComeBackIsReadAgain() {
    // A memory card that was taken out and put in again.
    val dir = tempDbDir("back")
    val place = File(dir, "db")
    val away = File(dir, "away")
    fun ids(backend: FileDatabaseBackend): List<String> = backend.all("notes").map { it.id }
    try {
        val db = FileDatabaseBackend(place)
        db.insert("notes", PyreonRecord("1"))

        check(place.renameTo(away)) { "setup" }
        check(ids(db).isEmpty()) { "nothing is read while it is gone" }
        check(away.renameTo(place)) { "setup" }
        check(db.insert("notes", PyreonRecord("2"))) { "saved" }
        check(ids(FileDatabaseBackend(place)) == listOf("1", "2")) { "nothing is written over" }

        check(place.renameTo(away)) { "setup" }
        place.writeText("in the way")
        check(!db.insert("notes", PyreonRecord("3"))) { "not saved while it is gone" }
        check(place.delete() && away.renameTo(place)) { "setup" }
        check(ids(db) == listOf("1", "2", "3")) { "what was inserted meanwhile goes on top" }
        check(db.delete("notes", "1")) { "saved" }
        check(ids(FileDatabaseBackend(place)) == listOf("2", "3")) { "all of it is saved" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testEachCollectionHasAFileOfItsOwn() {
    // PyreonDatabaseTests.swift has the same steps. The first three had one file before 0.64, `%0D.json`.
    val dir = tempDbDir("names")
    try {
        val names = listOf("\u540D", "\u010D", "\r", "\uD83D\uDE00", "\uD83D\uDE01", "my list", "my=0020list", "my%20list", "my\u0420list", "\u00E9", "e\u0301", "\u1F60" + "0", "list", "a/b", "a.b", "\u540D".repeat(50))
        val db = FileDatabaseBackend(dir)
        for ((i, name) in names.withIndex()) check(db.insert(name, PyreonRecord("$i"))) { "$name is saved" }
        val relaunched = FileDatabaseBackend(dir)
        for ((i, name) in names.withIndex()) check(relaunched.all(name).map { it.id } == listOf("$i")) { "$name has its own record" }
        check(dir.list()!!.size == names.size) { "one file each: ${dir.list()!!.toList()}" }
        check(File(dir, "list.json").exists() && File(dir, "my=0020list.json").exists()) { "they can be read by their names" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testMemoryAndFileGoTogether() {
    // Swift has the same steps. Each name in turn, and then what both have, before and after a relaunch.
    fun idsOf(one: String, other: String): List<List<String>> {
        val dir = tempDbDir("memory")
        try {
            val db = FileDatabaseBackend(dir)
            for ((i, name) in listOf(one, other, one).withIndex()) check(db.insert(name, PyreonRecord("$i"))) { "saved" }
            return listOf(db, FileDatabaseBackend(dir)).flatMap { listOf(it.all(one), it.all(other)) }.map { all -> all.map { it.id } }
        } finally {
            dir.deleteRecursively()
        }
    }
    // The same letter to look at, and one `String` for Swift.
    val own = listOf(listOf("0", "2"), listOf("1"))
    val accents = idsOf("\u00E9", "e\u0301")
    check(accents == own + own) { "each has its own: $accents" }
    // These two have one file, so they are one collection.
    val both = listOf("0", "1", "2")
    val empty = idsOf("", "_")
    check(empty == listOf(both, both, both, both)) { "nothing is written over: $empty" }
}

fun testTwoNamesThatHadOneFileKeepTheirOwnRecords() {
    // U+4E2D and U+5F2D end in the same two digits, so both were in `%2D.json` before 0.64. Swift has the same steps.
    val dir = tempDbDir("two-names")
    try {
        val middle = "\u4E2D"
        val end = "\u5F2D"
        val db = FileDatabaseBackend(dir)
        // In turn, so that each write would take the file of the other one. Two records have the same id.
        check(db.insert(middle, PyreonRecord("1", mapOf("of" to "middle")))) { "saved" }
        check(db.insert(end, PyreonRecord("1", mapOf("of" to "end")))) { "saved" }
        check(db.insert(middle, PyreonRecord("2"))) { "saved" }
        check(db.insert(end, PyreonRecord("3"))) { "saved" }
        val relaunched = FileDatabaseBackend(dir)
        check(relaunched.all(middle).map { it.id } == listOf("1", "2")) { "the first has its own: ${relaunched.all(middle)}" }
        check(relaunched.all(end).map { it.id } == listOf("1", "3")) { "the second has its own: ${relaunched.all(end)}" }
        check(relaunched.get(middle, "1")?.fields == mapOf("of" to "middle")) { "not the record of the other one" }
        check(relaunched.get(end, "1")?.fields == mapOf("of" to "end")) { "not the record of the other one" }
        check(relaunched.delete(middle, "1")) { "deleted" }
        val after = FileDatabaseBackend(dir)
        check(after.all(middle).map { it.id } == listOf("2")) { "gone from the first" }
        check(after.all(end).map { it.id } == listOf("1", "3")) { "and only from the first" }
        check(dir.list()!!.sorted() == listOf("=4E2D.json", "=5F2D.json")) { "two files: ${dir.list()!!.toList()}" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testTheFileOfAnEarlierVersionGoesToOneCollection() {
    val dir = tempDbDir("names-before")
    try {
        val long = "\u540D".repeat(60)
        val before = PyreonRecordJson.encode(listOf(PyreonRecord("before")))
        for (name in listOf("%0D", "my%20list", "%0D".repeat(60))) File(dir, "$name.json").writeText(before)
        val leftover = File(dir, "my%20list.json.tmp").apply { writeText(before) }
        val db = FileDatabaseBackend(dir)
        check(db.insert("\u540D", PyreonRecord("new"))) { "saved" }
        check(db.all("\u010D").isEmpty()) { "the other one does not get it as well" }
        check(db.insert("\u010D", PyreonRecord("other"))) { "saved" }
        check(db.get("my list", "before") != null) { "a read takes it over too" }
        check(!leftover.exists()) { "what a write left there is gone" }
        check(db.insert(long, PyreonRecord("new"))) { "a name that is too long now goes on with its file" }
        check(File(dir, "my=0020list.json").delete()) { "it has moved" }
        check(db.all("my list").isEmpty()) { "a file that is gone is an empty collection" }
        val relaunched = FileDatabaseBackend(dir)
        for (name in listOf("\u540D", long)) check(relaunched.all(name).map { it.id } == listOf("before", "new")) { "nothing is lost" }
        check(relaunched.all("\u010D").map { it.id } == listOf("other")) { "each has its own" }
        check(relaunched.all("my list").isEmpty()) { "it does not come back" }
        // The app went back to the earlier version for a while, which wrote its own file again.
        val old = File(dir, "%0D.json").apply { writeText(PyreonRecordJson.encode(listOf(PyreonRecord("meanwhile")))) }
        check(FileDatabaseBackend(dir).all("\u540D").map { it.id } == listOf("before", "new")) { "its own file counts" }
        check(old.exists()) { "the old one stays" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testFileBackendRejectsPathTraversal() {
    // A collection name is app data. "../escape" must land inside the
    // backend's own directory, not walk out of it.
    val dir = tempDbDir("traversal")
    try {
        FileDatabaseBackend(dir).insert("../escape", PyreonRecord("1"))
        val outside = File(dir.parentFile, "escape.json")
        check(!outside.exists()) { "collection name must not escape the store directory" }
        val written = dir.listFiles()?.map { it.name } ?: emptyList()
        check(written.size == 1) { "exactly one file written, got $written" }
        check(FileDatabaseBackend(dir).all("../escape").map { it.id } == listOf("1")) {
            "still readable under its escaped name"
        }
    } finally {
        dir.deleteRecursively()
    }
}

fun testFileBackendSurvivesCorruptFile() {
    // Degrade to an empty collection; never crash the app.
    val dir = tempDbDir("corrupt")
    try {
        File(dir, "todos.json").writeText("{ not json")
        val reported = mutableListOf<String>()
        val a = FileDatabaseBackend(dir) { op, _ -> reported.add(op) }
        check(a.all("todos").isEmpty()) { "corrupt file reads as empty, not a throw" }
        check(reported == listOf("load:todos")) { "the failure is reported, not swallowed: $reported" }
        a.insert("todos", PyreonRecord("1"))
        check(FileDatabaseBackend(dir).all("todos").map { it.id } == listOf("1")) { "recovers after a write" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testOnDiskFormatMatchesSwiftBytes() {
    // The Swift backend writes these EXACT bytes for this exact input
    // (JSONSerialization + .sortedKeys); PyreonDatabaseTests asserts the same
    // string. Two independent encoders drift the moment nothing compares them.
    val dir = tempDbDir("format")
    try {
        FileDatabaseBackend(dir).insert(
            "todos",
            PyreonRecord("1", mapOf("done" to "false", "text" to "buy \"milk\"")),
        )
        val raw = File(dir, "todos.json").readText()
        val expected = """[{"fields":{"done":"false","text":"buy \"milk\""},"id":"1"}]"""
        check(raw == expected) { "on-disk format drifted from Swift:\n  got      $raw\n  expected $expected" }
    } finally {
        dir.deleteRecursively()
    }
}

fun testJsonCodecRoundTripsAdversarialStrings() {
    // The codec is hand-written (a stubbed JSON lib would make the persistence
    // tests vacuous in CI), so it earns its own escaping test.
    val nasty = mapOf(
        "quote" to "he said \"hi\"",
        "backslash" to """a\b\\c""",
        "newline" to "line1\nline2\r\n",
        "tab" to "a\tb",
        "unicode" to "héllo → 世界 🎉",
        "control" to "bell: null-ish:",
        "empty" to "",
        "jsonish" to """{"nested":[1,2]}""",
    )
    val records = listOf(PyreonRecord("id\"with\\quotes", nasty), PyreonRecord("plain"))
    val decoded = PyreonRecordJson.decode(PyreonRecordJson.encode(records))
    check(decoded == records) { "round trip lost data:\n  got $decoded\n  want $records" }
    check(PyreonRecordJson.decode("") == null) { "empty input is malformed" }
    check(PyreonRecordJson.decode("[{\"id\":") == null) { "truncated input is malformed" }
    check(PyreonRecordJson.decode("[]") == emptyList<PyreonRecord>()) { "empty array is valid and empty" }
}

fun main() {
    testDbInsertGet()
    testDbUpsert()
    testDbAllPreservesInsertionOrder()
    testDbDelete()
    testDbDeleteAbsentReturnsFalse()
    testDbFind()
    testDbCollectionsAreIsolated()
    testDbFacadeRoutesThroughBackend()
    testFileBackendPersistsAcrossInstances()
    testFileBackendPersistsOrderAndUpserts()
    testFileBackendPersistsDeletes()
    testFileBackendSaysWhetherAChangeIsSaved()
    testFileBackendKeepsTheFileWhenAWriteFails()
    testAFullDiskTakesWhatFits()
    testWhatWaitedForTheFileGoesAlong()
    testAFullDiskWithACorruptFileIsNotWrittenInPart()
    testAnyOrderOfChangesOnADiskWithLittleRoom()
    testFileBackendDoesNotWriteOverAFileItCannotRead()
    testWhatIsSavedIsOnTheDisk()
    testScreensOfAnAppDoNotDropEachOthersRecords()
    testAFileThatIsGoneIsAnEmptyCollection()
    testAFileThatHasComeBackIsReadAgain()
    testEachCollectionHasAFileOfItsOwn()
    testMemoryAndFileGoTogether()
    testTwoNamesThatHadOneFileKeepTheirOwnRecords()
    testTheFileOfAnEarlierVersionGoesToOneCollection()
    testFileBackendRejectsPathTraversal()
    testFileBackendSurvivesCorruptFile()
    testOnDiskFormatMatchesSwiftBytes()
    testJsonCodecRoundTripsAdversarialStrings()
    println("[PyreonDatabaseTest] all smoke tests passed")
}
