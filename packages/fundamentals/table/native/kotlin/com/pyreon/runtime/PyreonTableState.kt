package com.pyreon.runtime

import androidx.compose.runtime.mutableStateOf

// PyreonTableState — the Android-native port of @pyreon/table's dependency-free
// `createTableState`. Same sort / filter / paginate / row-selection behaviour
// as the TypeScript AND Swift engines, so a table author gets 1:1 results on
// web, iOS, and Android from one mental model — you render `rows()` with a
// Compose `LazyColumn`, no WebView.
//
// Values flow through a typed `PyreonCell` (the analogue of the TS `unknown`
// accessor return) so comparison is total + well-typed: numbers compare
// numerically, dates by time, everything else as a case-insensitive string (matching the TS
// engine + its case-insensitive filter). Pure logic (no Compose import) so it
// compiles + unit-tests headlessly; the `mutableStateOf` binding layers on top.

/** A sortable/filterable cell value — the typed analogue of the TS `unknown`. */
sealed class PyreonCell {
    data class Str(val v: String) : PyreonCell()
    data class Num(val v: Double) : PyreonCell()
    /** A JavaScript `Date` in epoch milliseconds: ordered by time, searched by its text. */
    data class Date(val ms: Double) : PyreonCell()
    object None : PyreonCell()

    /** What JavaScript's `String(value)` gives, and nothing for an absent value. */
    val jsText: String?
        get() = when (this) {
            is Str -> v
            is Num -> pyreonNumberString(v)
            is Date -> pyreonDateText(ms)
            None -> null
        }

    /** The lowercased string form used for filtering + string comparison. */
    val text: String
        get() = (jsText ?: "").lowercase()

    companion object {
        /** The cell of a value whose type the compiler does not know: `string | number`, a field of data without a type. */
        fun of(value: Any?): PyreonCell = when (value) {
            null -> None
            is PyreonCell -> value
            is String -> Str(value)
            is Number -> Num(value.toDouble())
            // An enum of the app says its value.
            is Boolean, is Enum<*> -> Str(value.toString())
            is List<*> -> Str(value.joinToString(",") { of(it).jsText ?: "" })
            else -> Str("[object Object]")
        }
    }
}

/** A column: an id + how to read its cell value from a row. */
class PyreonTableColumn<T>(
    val id: String,
    /** Without one the column shows the row's field called [id]. */
    val accessor: ((T) -> PyreonCell)? = null,
)

/** A column as the app's own `filterFn` gets it: what its `accessor` gives, as text. */
class PyreonFilterColumn<T>(column: PyreonTableColumn<T>) {
    val id: String = column.id
    val accessor: ((T) -> String?)? = column.accessor?.let { read -> { row -> read(row).jsText } }
}

/** Local table state: filter → sort → paginate over `List<T>`, plus multi-row
 *  selection. Behaviour-identical to the TS/Swift engines. */
class PyreonTableState<T>(
    private var dataProvider: () -> List<T> = { emptyList() },
    private var columns: List<PyreonTableColumn<T>> = emptyList(),
    private var pageSize: Long = 0L,
    rowId: ((T, Long) -> String)? = null,
    filterFn: ((T, String, List<PyreonTableColumn<T>>) -> Boolean)? = null,
    private val field: (T, String) -> PyreonCell = { _, _ -> PyreonCell.None },
) {
    private var rowIdOf = rowId
    private var filterImpl = filterFn
    private var followed: List<Any?>? = null
    private val _version = mutableStateOf(0L)

    /**
     * The options of a table whose functions read a prop or another value of one run of the composable that makes it
     * (`{ row -> row.category == category }`): each run gives functions that see its current values. [reads] are those
     * values; a run in which one is another recomposes what shows the rows. How many rows a page has and which columns
     * there are is settled by the first call, as `createTableState` reads them once.
     */
    fun follow(
        reads: List<Any?>,
        data: () -> List<T>,
        columns: List<PyreonTableColumn<T>> = emptyList(),
        pageSize: Long = 0L,
        rowId: ((T, Long) -> String)? = null,
        filterFn: ((T, String, List<PyreonTableColumn<T>>) -> Boolean)? = null,
    ): PyreonTableState<T> {
        val last = followed
        if (last == reads) return this
        followed = reads
        dataProvider = data
        rowIdOf = rowId
        filterImpl = filterFn
        if (last == null) {
            this.columns = columns
            this.pageSize = pageSize
        } else {
            this.columns = this.columns.map { column -> columns.firstOrNull { it.id == column.id } ?: column }
            _version.value += 1L
        }

        return this
    }

    // Compose-observable state (direct mutableStateOf backing, like PyreonMachine)
    // so a mutation (toggleSort/setFilter/setPage/select) recomposes a reader.
    private val _sortColumn = mutableStateOf<String?>(null)
    val sortColumn: String?
        get() = _sortColumn.value
    private val _sortDirection = mutableStateOf("asc")
    /** `asc` or `desc`, as on the web. */
    val sortDirection: String
        get() = _sortDirection.value
    private val _filterValue = mutableStateOf("")
    val filterValue: String
        get() = _filterValue.value
    private val _page = mutableStateOf(0L)
    /**
     * The page the reader is actually on.
     *
     * `setPage` clamps on the way IN, but the row set can shrink underneath a
     * page that was valid when it was set — deleting rows, or a refetch that
     * returns fewer — and neither routes through `setFilter`'s reset. The raw
     * value then points past the end and `rows()` returns an empty window, so
     * the list renders BLANK while `pageCount()` reports a smaller number than
     * `page`. Clamping on READ keeps `page`, `pageCount()` and `rows()` from
     * ever disagreeing, and restores the reader's place after a transient
     * shrink instead of stranding them on the last page.
     */
    val page: Long
        get() = clampPage(_page.value)
    private val _selected = mutableStateOf<List<String>>(emptyList())
    val selected: List<String>
        get() = _selected.value

    // ── default filter: case-insensitive substring across every column ────────
    private fun defaultFilter(row: T, query: String): Boolean {
        val q = query.lowercase()
        return columns.any { value(row, it).text.contains(q) }
    }

    /** What [column] shows for [row]: its accessor's value, or the row's field of that name. */
    private fun value(row: T, column: PyreonTableColumn<T>): PyreonCell =
        column.accessor?.invoke(row) ?: field(row, column.id)

    /** As JavaScript sorts numbers: one that is not a number is before and after none. */
    private fun order(a: Double, b: Double): Int = if (a < b) -1 else if (a > b) 1 else 0

    // ── total comparison: numeric for numbers, else case-insensitive string ───
    private fun compare(a: PyreonCell, b: PyreonCell): Int {
        if (a == b) return 0
        if (a is PyreonCell.None) return -1
        if (b is PyreonCell.None) return 1
        if (a is PyreonCell.Num && b is PyreonCell.Num) return order(a.v, b.v)
        if (a is PyreonCell.Date && b is PyreonCell.Date) return order(a.ms, b.ms)
        return a.text.compareTo(b.text)
    }

    // ── sorting ───────────────────────────────────────────────────────────────
    /** Cycle a column's sort: none → asc → desc → none. */
    fun toggleSort(columnId: String) {
        if (sortColumn != columnId) {
            _sortColumn.value = columnId
            _sortDirection.value = "asc"
        } else if (sortDirection == "asc") {
            _sortDirection.value = "desc"
        } else {
            _sortColumn.value = null
        }
    }

    // ── filtering ─────────────────────────────────────────────────────────────
    fun setFilter(query: String) {
        _filterValue.value = query
        _page.value = 0L
    }

    // ── pagination ──────────────────────────────────────────────────────────────
    fun pageCount(): Long {
        if (pageSize <= 0L) return 1L
        val count = filtered().size.toLong()
        return if (count == 0L) 1L else (count + pageSize - 1L) / pageSize
    }
    private fun clampPage(index: Long): Long {
        val maxPage = pageCount() - 1L
        return if (index < 0L) 0L else if (index > maxPage) maxPage else index
    }
    fun setPage(index: Long) { _page.value = clampPage(index) }
    fun nextPage() { _page.value = clampPage(page + 1L) }
    fun prevPage() { _page.value = clampPage(page - 1L) }

    // ── selection ────────────────────────────────────────────────────────────────
    fun isSelected(id: String): Boolean = selected.contains(id)
    fun toggleSelected(id: String) {
        _selected.value = if (selected.contains(id)) selected.filter { it != id } else selected + id
    }
    fun clearSelection() { _selected.value = emptyList() }
    fun selectedIds(): List<String> = selected
    fun rowId(row: T, index: Long): String = rowIdOf?.invoke(row, index) ?: index.toString()

    // ── derived ────────────────────────────────────────────────────────────────
    private fun filtered(): List<T> {
        // Read, so that `follow` can say that the functions are others.
        _version.value
        val all = dataProvider()
        if (filterValue.isEmpty()) return all
        return all.filter { filterImpl?.invoke(it, filterValue, columns) ?: defaultFilter(it, filterValue) }
    }
    private fun sorted(): List<T> {
        val col = sortColumn ?: return filtered()
        val column = columns.firstOrNull { it.id == col } ?: PyreonTableColumn<T>(col)
        val dir = if (sortDirection == "asc") 1 else -1
        return filtered().sortedWith { a, b -> compare(value(a, column), value(b, column)) * dir }
    }
    /** The rows for the current view: filtered → sorted → paginated. */
    fun rows(): List<T> {
        val list = sorted()
        if (pageSize <= 0L) return list
        val start = page * pageSize
        if (start >= list.size) return emptyList()
        return list.subList(start.toInt(), minOf(start + pageSize, list.size.toLong()).toInt())
    }
    /** Match count AFTER filtering, BEFORE pagination. */
    fun filteredCount(): Long = filtered().size.toLong()
}
