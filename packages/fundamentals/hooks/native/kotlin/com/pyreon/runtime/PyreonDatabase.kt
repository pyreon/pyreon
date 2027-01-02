// PyreonDatabase — the Compose side of Pyreon's cross-platform structured
// local-storage story (Tier 1). Mirrors a `useDatabase` surface and the Swift
// `PyreonDatabase` one-for-one.
//
// ## What this delivers vs PyreonStorage / PyreonSecureStorage
//
// Flat key→value (`PyreonStorage`) / key→secret (`PyreonSecureStorage`) isn't
// enough for offline-first apps (todos, finance ledgers, a cached feed) —
// they need STRUCTURED storage: collections of records you can list, look up
// by id, and query by field. `PyreonDatabase` is that layer:
//
//     db.insert("todos", PyreonRecord("1", mapOf("text" to "buy milk", "done" to "false")))
//     db.all("todos")                                  // List<PyreonRecord>
//     db.get("todos", "1")                             // PyreonRecord?
//     db.find("todos", "done", "false")                // open todos
//     db.delete("todos", "1")
//
// Records carry string fields; the app serializes structured values into/out
// of them (the same convention PyreonStorage uses).
//
// ## Pluggable backend — PERSISTENT by default
//
// The facade is keyed on a [PyreonDatabaseBackend]. The DEFAULT is
// [FileDatabaseBackend]: one JSON file per collection under the app's private
// `filesDir`, reloaded on the next launch — so `useDatabase()` persists out of
// the box.
//
// It did NOT, until 2026-07: the default was [InMemoryDatabaseBackend], so an
// app that inserted records and relaunched found them gone, with no warning
// and no error. The whole reason this exists over `PyreonStorage` is
// STRUCTURED data that OUTLIVES the process, so an ephemeral default was not
// a conservative choice — it was silent data loss wearing the word "default".
// [InMemoryDatabaseBackend] remains, explicitly, for tests.
//
// Symmetric with Swift in INTENT — `useDatabase()` persists on both — but
// not in spelling: Foundation hands Swift an Application Support directory
// with no ceremony, so `PyreonDatabase()` can default to the file backend
// there, while Android needs a `Context` to find app-private storage. So
// Kotlin has NO no-arg constructor at all; you name the backend (usually by
// passing the Context). The on-disk JSON bytes are identical either way,
// locked by a cross-language format test.
//
// The JSON codec is hand-written ([PyreonRecordJson]) rather than `org.json` or
// kotlinx-serialization on purpose: this runtime is compiled against MINIMAL
// stubs in CI, so a stubbed parser would make a persistence test assert
// nothing. A dependency-free codec for a fixed `{id, fields}` shape is real in
// every environment — and is itself unit-tested against adversarial strings.
//
// ## Relationship to the PMTC compiler emit
//
// A later emit pass detects `const db = useDatabase()` and emits a
// `PyreonDatabase`; CRUD/query calls become calls on this facade.

package com.pyreon.runtime

import java.io.File
import java.io.FileOutputStream

/** A stored record — an id plus string fields. Mirrors the Swift
 * `PyreonRecord`. */
public data class PyreonRecord(
    val id: String,
    val fields: Map<String, String> = emptyMap(),
)

/** Pluggable persistence backend. The facade defaults to
 * [InMemoryDatabaseBackend]; the app injects a Room / SQLDelight backend for
 * real persistence. */
public interface PyreonDatabaseBackend {
    /** Insert or replace a record in [collection] (upsert by `record.id`).
     * Returns whether it is saved, as on the web. A record that could not be
     * saved stays readable, and the next change that leaves room for it saves it too. */
    public fun insert(collection: String, record: PyreonRecord): Boolean

    /** Fetch a record by id, or null if absent. */
    public fun get(collection: String, id: String): PyreonRecord?

    /** All records in [collection] (insertion order). */
    public fun all(collection: String): List<PyreonRecord>

    /** Delete a record by id. Returns whether it was there and is gone for good,
     * as on the web. False for an absent id, which is a no-op, and false when
     * the change could not be saved: then the record is gone until the next
     * launch, and the next change that can be saved removes it for good. */
    public fun delete(collection: String, id: String): Boolean

    /** All records in [collection] whose [field] equals [value]. */
    public fun find(collection: String, field: String, value: String): List<PyreonRecord>
}

/** In-memory backend — **for tests**. NOT persistent: data lives only for the
 * process lifetime. No longer the default (see [FileDatabaseBackend]); pass it
 * explicitly when a test wants isolation from the filesystem. */
public class InMemoryDatabaseBackend : PyreonDatabaseBackend {
    private val order = mutableMapOf<String, MutableList<String>>()
    private val store = mutableMapOf<String, MutableMap<String, PyreonRecord>>()

    override fun insert(collection: String, record: PyreonRecord): Boolean {
        val recs = store.getOrPut(collection) { mutableMapOf() }
        if (!recs.containsKey(record.id)) {
            order.getOrPut(collection) { mutableListOf() }.add(record.id)
        }
        recs[record.id] = record
        return true
    }

    override fun get(collection: String, id: String): PyreonRecord? = store[collection]?.get(id)

    override fun all(collection: String): List<PyreonRecord> {
        val ids = order[collection] ?: return emptyList()
        val recs = store[collection] ?: return emptyList()
        return ids.mapNotNull { recs[it] }
    }

    override fun delete(collection: String, id: String): Boolean {
        val removed = store[collection]?.remove(id) != null
        order[collection]?.remove(id)
        return removed
    }

    override fun find(collection: String, field: String, value: String): List<PyreonRecord> =
        all(collection).filter { it.fields[field] == value }
}

/** Minimal JSON codec for the `[{ "id": ..., "fields": { ... } }]` shape —
 * named for the shape it encodes, NOT `PyreonJson`: that name is already taken
 * by the kotlinx-serialization wrapper the WebView bridge uses, and every app
 * compiles the entire runtime source set as ONE module, so the two would
 * collide. (They did. The isolated per-file stub compile cannot see a
 * cross-file redeclaration, which is what `check-duplicate-declarations.ts`
 * now exists to catch.)
 *
 * the ONLY shape this store writes. Dependency-free so it behaves identically
 * under Android, a plain JVM test, and the stub-only `kotlinc` verification
 * (where `org.json` / kotlinx-serialization are stubs that would silently make
 * a persistence test vacuous).
 *
 * Emits SORTED keys with no whitespace, byte-for-byte matching Swift's
 * `JSONSerialization` with `.sortedKeys`. */
internal object PyreonRecordJson {
    fun encode(records: List<PyreonRecord>): String {
        val sb = StringBuilder("[")
        records.forEachIndexed { i, r ->
            if (i > 0) sb.append(',')
            // "fields" before "id" — alphabetical, matching .sortedKeys.
            sb.append("{\"fields\":{")
            r.fields.keys.sorted().forEachIndexed { j, k ->
                if (j > 0) sb.append(',')
                escape(sb, k); sb.append(':'); escape(sb, r.fields.getValue(k))
            }
            sb.append("},\"id\":"); escape(sb, r.id); sb.append('}')
        }
        return sb.append(']').toString()
    }

    private fun escape(sb: StringBuilder, s: String) {
        sb.append('"')
        for (c in s) {
            when {
                c == '"' -> sb.append("\\\"")
                c == '\\' -> sb.append("\\\\")
                c == '\n' -> sb.append("\\n")
                c == '\r' -> sb.append("\\r")
                c == '\t' -> sb.append("\\t")
                c < ' ' -> sb.append("\\u").append(String.format("%04x", c.code))
                else -> sb.append(c)
            }
        }
        sb.append('"')
    }

    /** Parse back. Returns null on malformed input so the caller can treat a
     * corrupt file as an empty collection rather than crashing the app. */
    fun decode(text: String): List<PyreonRecord>? {
        val p = Parser(text)
        return try {
            p.ws()
            if (!p.eat('[')) return null
            val out = mutableListOf<PyreonRecord>()
            p.ws()
            if (!p.eat(']')) {
                while (true) {
                    out.add(p.record() ?: return null)
                    p.ws()
                    if (p.eat(',')) { p.ws(); continue }
                    if (!p.eat(']')) return null
                    break
                }
            }
            out
        } catch (_: Exception) {
            null
        }
    }

    private class Parser(val s: String) {
        var i = 0
        fun ws() { while (i < s.length && s[i].isWhitespace()) i++ }
        fun eat(c: Char): Boolean { if (i < s.length && s[i] == c) { i++; return true }; return false }

        fun record(): PyreonRecord? {
            ws()
            if (!eat('{')) return null
            var id: String? = null
            var fields: Map<String, String> = emptyMap()
            ws()
            if (!eat('}')) {
                while (true) {
                    ws()
                    val key = str() ?: return null
                    ws(); if (!eat(':')) return null; ws()
                    when (key) {
                        "id" -> id = str() ?: return null
                        "fields" -> fields = obj() ?: return null
                        else -> return null // unknown key: treat as corrupt
                    }
                    ws()
                    if (eat(',')) continue
                    if (!eat('}')) return null
                    break
                }
            }
            return PyreonRecord(id ?: return null, fields)
        }

        fun obj(): Map<String, String>? {
            if (!eat('{')) return null
            val out = LinkedHashMap<String, String>()
            ws()
            if (eat('}')) return out
            while (true) {
                ws()
                val k = str() ?: return null
                ws(); if (!eat(':')) return null; ws()
                out[k] = str() ?: return null
                ws()
                if (eat(',')) continue
                if (!eat('}')) return null
                break
            }
            return out
        }

        fun str(): String? {
            if (!eat('"')) return null
            val sb = StringBuilder()
            while (i < s.length) {
                val c = s[i++]
                when {
                    c == '"' -> return sb.toString()
                    c == '\\' -> {
                        if (i >= s.length) return null
                        when (val e = s[i++]) {
                            '"' -> sb.append('"')
                            '\\' -> sb.append('\\')
                            '/' -> sb.append('/')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'b' -> sb.append('\b')
                            'f' -> sb.append('\u000C')
                            'u' -> {
                                if (i + 4 > s.length) return null
                                sb.append(s.substring(i, i + 4).toInt(16).toChar()); i += 4
                            }
                            else -> sb.append(e)
                        }
                    }
                    else -> sb.append(c)
                }
            }
            return null
        }
    }
}

/** File-backed backend — the DEFAULT, and what makes `useDatabase()` actually
 * persist. One JSON file per collection under [directory] (the app's private
 * `filesDir/PyreonDatabase` by default), reloaded lazily on first touch.
 *
 * Failure is non-fatal by design. After a failed write [insert] and [delete]
 * return false and [onError] is called; the change stays in memory, and the
 * next write that works saves it too, because it writes the whole collection.
 * A file that cannot be READ is not written over: it may still hold everything,
 * so it is tried again at the next call. What is inserted meanwhile waits for it,
 * and is dropped when the file turns out to have a record with that id: nobody knew
 * that one, so the app did not mean to replace it. A [delete] does not wait, for the
 * same reason. A corrupt file is an empty collection, and so is one that the app has
 * deleted. A database that CRASHES the app when the disk is full is worse than one
 * that says so.
 *
 * One per directory: two of them do not see each other's changes, and the last
 * one to write would drop those of the other. `PyreonDatabase(context)` shares
 * what it knows, so each screen may have its own. */
public class FileDatabaseBackend private constructor(
    private val directory: File,
    private val onError: ((String, Throwable) -> Unit)?,
    private val known: Known,
) : PyreonDatabaseBackend {
    public constructor(directory: File, onError: ((String, Throwable) -> Unit)? = null) : this(directory, onError, Known())

    /** The name of a collection. Two are equal when they have the same file, so that what is in memory and what is on
     * the disk go together. Mirrors Swift. */
    private class CollectionName(private val name: String) {
        /** The name of its file, without `.json`. No other name has it, but the empty one has that of `_`. */
        val file: String = escaped { String.format("=%04X", it.code) }

        /** What [file] was before 0.64, with only the last two digits of a code. */
        val oldFile: String get() = escaped { String.format("%%%02X", it.code and 0xFF) }

        override fun equals(other: Any?): Boolean = other is CollectionName && other.file == file
        override fun hashCode(): Int = file.hashCode()
        override fun toString(): String = name

        // A collection name is app data, so it can contain "/" or ".." and must
        // never be pasted into a path. Escaping everything outside a conservative
        // allowlist makes traversal structurally impossible while keeping ordinary
        // names ("todos") readable on disk.
        private fun escaped(escape: (Char) -> String): String =
            name.map { c ->
                if (c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9' || c == '-' || c == '_') c.toString() else escape(c)
            }.joinToString("").ifEmpty { "_" }
    }

    /** The collections as they are in memory, in insertion order. It is also the
     * lock: a background task may insert while a screen reads. */
    private class Known {
        /** Read from the disk, or not there yet. */
        val loaded = mutableSetOf<CollectionName>()
        /** Those that have a file, as far as this app knows. */
        val saved = mutableSetOf<CollectionName>()
        val order = mutableMapOf<CollectionName, MutableList<String>>()
        val store = mutableMapOf<CollectionName, MutableMap<String, PyreonRecord>>()
        /** The ids whose last change is not in the file, in the order in which they came. */
        val waiting = mutableMapOf<CollectionName, MutableSet<String>>()
    }

    /** The one place that writes a file. Private, and no `val`: the test puts a disk without room here. */
    private var writeFile: (File, String) -> Unit = { file, text ->
        FileOutputStream(file).use {
            it.write(text.toByteArray())
            it.channel.force(true)
        }
    }

    internal companion object {
        private val shared = mutableMapOf<String, Known>()

        /** A backend that shares what it knows with every other one made here for this [directory]. */
        fun sharedOver(directory: File, onError: ((String, Throwable) -> Unit)?): FileDatabaseBackend =
            FileDatabaseBackend(directory, onError, synchronized(shared) { shared.getOrPut(directory.absolutePath) { Known() } })
    }

    init {
        try {
            directory.mkdirs()
        } catch (t: Throwable) {
            onError?.invoke("createDirectory", t)
        }
    }

    /** Where this backend stores its collection files. */
    public val directoryFile: File get() = directory

    private fun fileFor(collection: CollectionName): File {
        val file = File(directory, collection.file + ".json")
        // Two names could have one file before, so it goes to the one that asks first.
        val old = File(directory, collection.oldFile + ".json")
        val isMoved = old == file || file.exists() || old.renameTo(file) || !old.exists()
        return if (isMoved) file else old
    }

    /** What a write of the collection goes into before it takes the place of the file. The app may have ended in the
     * middle of one, so it can lie there. Not longer than the name of the file, which can be as long as the disk allows.
     * Swift has none: `Data.write(options: .atomic)` makes its own. */
    private fun temporaryFileFor(collection: CollectionName): File =
        File(directory, fileFor(collection).nameWithoutExtension + ".tmp")

    /** Read the collection from the disk unless it is known. Returns false when
     * there is a file that cannot be read; then only what was inserted since the
     * launch is known. Once the file can be read it counts, and what it does not
     * have is added to it. */
    private fun load(collection: CollectionName): Boolean {
        val isSaved = fileFor(collection).exists()
        if (isSaved != (collection in known.saved)) {
            // The app has deleted the file, so nothing of the collection comes back.
            // Or there is one that was never read, or that was gone and has come back.
            if (isSaved) known.loaded.remove(collection) else forget(collection)
        }
        if (collection in known.loaded) return true
        val records = try {
            // Corrupt => an empty collection, not a crash.
            read(collection) ?: linkedMapOf()
        } catch (t: Throwable) {
            onError?.invoke("load:$collection", t)
            return false
        }
        // What the file has counts, so that does not wait any more.
        known.waiting[collection]?.removeAll(records.keys)
        recordsOf(collection).forEach { records.getOrPut(it.id) { it } }
        known.order[collection] = records.keys.toMutableList()
        known.store[collection] = records
        known.loaded.add(collection)
        if (isSaved) known.saved.add(collection)
        // What an app that ended in the middle of a write left before 0.64. No write uses that name now.
        File(directory, collection.oldFile + ".json.tmp").delete()
        return true
    }

    /** What the file holds, in its order. Nothing when there is none. Null when it is corrupt. Throws when it cannot be read. */
    private fun read(collection: CollectionName): MutableMap<String, PyreonRecord>? {
        val records = linkedMapOf<String, PyreonRecord>()
        val file = fileFor(collection)
        if (!file.exists()) return records
        val rows = PyreonRecordJson.decode(file.readText())
        if (rows == null) {
            onError?.invoke("load:$collection", IllegalStateException("corrupt JSON"))
            return null
        }
        rows.forEach { records[it.id] = it }
        return records
    }

    private fun forget(collection: CollectionName) {
        known.loaded.remove(collection)
        known.saved.remove(collection)
        known.order.remove(collection)
        known.store.remove(collection)
        known.waiting.remove(collection)
    }

    /** Save the last change, which is that of [id], and all that waits. Returns whether that change is on the disk. */
    private fun save(collection: CollectionName, id: String): Boolean {
        val waiting = known.waiting.getOrPut(collection) { linkedSetOf() }
        waiting.add(id)
        try {
            write(collection, recordsOf(collection))
            waiting.clear()
        } catch (t: Throwable) {
            try {
                saveAlone(collection, id, waiting)
            } catch (again: Throwable) {
                // What is not saved goes on waiting.
            }
            onError?.invoke("flush:$collection", t)
        }
        return id !in waiting
    }

    /** All that waits is too much, so only the change of [id] goes on top of what
     * the file holds: a record that is deleted to make room is gone for good, also
     * while a larger one still waits. What fits into the room it leaves goes along.
     * Those that are saved leave [waiting]. */
    private fun saveAlone(collection: CollectionName, id: String, waiting: MutableSet<String>) {
        val now = known.store[collection].orEmpty()
        // Corrupt: one change on top of it would be all that is left, and the rest is known here.
        val file = read(collection) ?: return
        // The file has the same record already, or never had the one that is deleted.
        if (now[id] == file[id]) waiting.remove(id)
        // Nothing else waits: that was the write that did not work.
        if (id !in waiting || waiting.size == 1) return
        fun needs(one: String): Int = sizeOf(now[one]) - sizeOf(file[one])
        fun put(one: String) {
            val record = now[one]
            if (record == null) file.remove(one) else file[one] = record
        }
        fun writeThem() {
            val order = file.keys.filter { it !in now } + known.order[collection].orEmpty().filter { it in file }
            write(collection, order.map { file.getValue(it) })
        }
        var room = -needs(id)
        put(id)
        writeThem()
        waiting.remove(id)
        val fitting = waiting.filter { one ->
            val fits = needs(one) <= room
            if (fits) {
                room -= needs(one)
                put(one)
            }
            fits
        }
        if (fitting.isEmpty()) return
        // The disk held as much before, so it takes this. If not, they go on waiting.
        writeThem()
        waiting.removeAll(fitting.toSet())
    }

    /** In the file, in bytes, with its comma. */
    private fun sizeOf(record: PyreonRecord?): Int =
        if (record == null) 0 else PyreonRecordJson.encode(listOf(record)).toByteArray().size - 1

    /** Throws when they are not on the disk. Then the file is as it was. */
    private fun write(collection: CollectionName, records: List<PyreonRecord>) {
        val target = fileFor(collection)
        val tmp = temporaryFileFor(collection)
        try {
            // The app may have deleted it.
            directory.mkdirs()
            // Write-then-rename: what is on the disk stays intact when the write
            // fails or the app ends in the middle of it. The bytes are on the disk
            // before the file gets its name, so it is whole also when the phone stops
            // right after. Swift gets both from `Data.write(options: .atomic)`.
            writeFile(tmp, PyreonRecordJson.encode(records))
            if (!tmp.renameTo(target)) throw IllegalStateException("rename failed")
            known.saved.add(collection)
        } catch (t: Throwable) {
            // On a full disk the half-written file takes the last of the room.
            tmp.delete()
            throw t
        }
    }

    private fun recordsOf(collection: CollectionName): List<PyreonRecord> {
        val ids = known.order[collection] ?: return emptyList()
        val records = known.store[collection] ?: return emptyList()
        return ids.mapNotNull { records[it] }
    }

    override fun insert(collection: String, record: PyreonRecord): Boolean = synchronized(known) {
        val name = CollectionName(collection)
        val readable = load(name)
        val records = known.store.getOrPut(name) { mutableMapOf() }
        if (record.id !in records) known.order.getOrPut(name) { mutableListOf() }.add(record.id)
        records[record.id] = record
        if (!readable) known.waiting.getOrPut(name) { linkedSetOf() }.add(record.id)
        readable && save(name, record.id)
    }

    override fun get(collection: String, id: String): PyreonRecord? = synchronized(known) {
        val name = CollectionName(collection)
        load(name)
        known.store[name]?.get(id)
    }

    override fun all(collection: String): List<PyreonRecord> = synchronized(known) {
        val name = CollectionName(collection)
        load(name)
        recordsOf(name)
    }

    override fun delete(collection: String, id: String): Boolean = synchronized(known) {
        val name = CollectionName(collection)
        val readable = load(name)
        val removed = known.store[name]?.remove(id) != null
        known.order[name]?.remove(id)
        removed && readable && save(name, id)
    }

    override fun find(collection: String, field: String, value: String): List<PyreonRecord> =
        all(collection).filter { it.fields[field] == value }
}

/** Structured local-storage facade — the Compose half of `useDatabase`.
 *
 * The backend is REQUIRED — there is deliberately no `PyreonDatabase()`. It
 * used to default to [InMemoryDatabaseBackend], which meant the shortest thing
 * you could write was also the one that silently lost every record on
 * relaunch. Making the choice explicit costs one argument and removes a whole
 * class of "my data disappeared" bug:
 *
 *   - `PyreonDatabase(context)`               persistent (see PyreonDatabaseAndroid.kt)
 *   - `PyreonDatabase(InMemoryDatabaseBackend())`  a test wants no filesystem
 *   - `PyreonDatabase(myRoomBackend)`         the app outgrew the file store
 *
 * The compiler emit uses the first form, so `useDatabase()` persists. */
public class PyreonDatabase(private val backend: PyreonDatabaseBackend) {

    /** Insert or replace a record (upsert by id). Returns whether it is saved:
     * false when the disk is full, for example. The record can still be read
     * until the app is closed, and the next change that leaves room for it saves it. */
    public fun insert(collection: String, record: PyreonRecord): Boolean = backend.insert(collection, record)

    /** Fetch a record by id, or null. */
    public fun get(collection: String, id: String): PyreonRecord? = backend.get(collection, id)

    /** All records in [collection]. */
    public fun all(collection: String): List<PyreonRecord> = backend.all(collection)

    /** Delete a record by id. Returns whether it was there and is gone for good:
     * false for an absent id, and false when the change could not be saved. */
    public fun delete(collection: String, id: String): Boolean = backend.delete(collection, id)

    /** All records whose [field] equals [value]. */
    public fun find(collection: String, field: String, value: String): List<PyreonRecord> =
        backend.find(collection, field, value)

    /** Number of records in [collection]. */
    // Long, not Int: a TS `number` count is 64-bit on both targets (Swift
    // `Int`), and the compiler lowers a TS integer to Kotlin `Long`.
    public fun count(collection: String): Long = backend.all(collection).size.toLong()
}
