// PyreonTableState behaviour assertions (Android). Byte-aligned with the TS
// state.test.ts + the Swift test: the SAME sort/filter/paginate/select results,
// so a table renders identically on web, iOS, and Android.

import com.pyreon.runtime.PyreonCell
import com.pyreon.runtime.PyreonTableColumn
import com.pyreon.runtime.PyreonTableState

private data class Row(val id: Int, val name: String, val age: Int)

private fun check(cond: Boolean, msg: String) {
    if (!cond) throw AssertionError("PyreonTableStateTest: $msg")
}

private fun makeTable(rows: List<Row>, pageSize: Long = 0L): PyreonTableState<Row> =
    PyreonTableState(
        dataProvider = { rows },
        columns = listOf(
            PyreonTableColumn("name") { PyreonCell.Str(it.name) },
            PyreonTableColumn("age") { PyreonCell.Num(it.age.toDouble()) },
        ),
        pageSize = pageSize,
        rowId = { row, _ -> row.id.toString() },
    )

fun main() {
    val seed = listOf(
        Row(1, "Ada", 36),
        Row(2, "Linus", 54),
        Row(3, "Grace", 45),
        Row(4, "alan", 41),
    )

    // 1. Sort cycles none → asc → desc → none (case-insensitive names).
    val t = makeTable(seed)
    check(t.rows().map { it.name } == listOf("Ada", "Linus", "Grace", "alan"), "unsorted order")
    t.toggleSort("name")
    check(t.sortDirection == "asc", "asc after first toggle")
    check(t.rows().map { it.name } == listOf("Ada", "alan", "Grace", "Linus"), "asc case-insensitive")
    t.toggleSort("name")
    check(t.rows().map { it.name } == listOf("Linus", "Grace", "alan", "Ada"), "desc")
    t.toggleSort("name")
    check(t.sortColumn == null, "none after third toggle")
    check(t.rows().map { it.id } == listOf(1, 2, 3, 4), "unsorted after cycle")

    // 2. Numbers sort numerically, not lexically.
    val nums = makeTable(listOf(Row(1, "a", 9), Row(2, "b", 100), Row(3, "c", 20)))
    nums.toggleSort("age")
    check(nums.rows().map { it.age } == listOf(9, 20, 100), "numeric sort")

    // 3. Filter case-insensitive, resets the page.
    val f = makeTable(seed, pageSize = 2)
    f.setPage(1)
    f.setFilter("a")
    check(f.page == 0L, "filter resets page")
    check(f.filteredCount() == 3L, "filtered count")

    // 4. Pagination slices + clamps.
    val p = makeTable(seed, pageSize = 2)
    check(p.pageCount() == 2L, "page count")
    check(p.rows().map { it.id } == listOf(1, 2), "page 0")
    p.nextPage()
    check(p.rows().map { it.id } == listOf(3, 4), "page 1")
    p.nextPage()
    check(p.page == 1L, "page clamps high")
    p.setPage(-5)
    check(p.page == 0L, "page clamps low")

    // 6. A shrinking data source never leaves the reader on a blank page.
    //    `setFilter` resets to page 0, but nothing else does — so a page that
    //    was valid when it was set can fall off the end when rows go away, and
    //    `rows()` would slice an empty window.
    var live = seed + listOf(Row(5, "Edsger", 72), Row(6, "Barbara", 51))
    val d = PyreonTableState<Row>(
        dataProvider = { live },
        columns = listOf(
            PyreonTableColumn("name") { PyreonCell.Str(it.name) },
            PyreonTableColumn("age") { PyreonCell.Num(it.age.toDouble()) },
        ),
        pageSize = 2,
        rowId = { row, _ -> row.id.toString() },
    )
    d.setPage(2)
    check(d.rows().map { it.id } == listOf(5, 6), "page 2 before the shrink")

    live = live.take(4) // 3 pages -> 2
    check(d.pageCount() == 2L, "page count after the shrink")
    check(d.page == 1L, "page clamped to the last page after a shrink")
    check(d.rows().map { it.id } == listOf(3, 4), "the page went blank after a shrink")

    live = emptyList()
    check(d.page == 0L, "page settles at 0 when the data empties")
    check(d.rows().isEmpty(), "no rows when the data empties")

    // 5. Selection toggles by rowId.
    val s = makeTable(seed)
    check(!s.isSelected("1"), "not selected initially")
    s.toggleSelected("1")
    s.toggleSelected("3")
    check(s.selectedIds().sorted() == listOf("1", "3"), "selected ids")
    s.toggleSelected("1")
    check(!s.isSelected("1"), "deselected")
    s.clearSelection()
    check(s.selectedIds().isEmpty(), "cleared")

    // 7. A column without an accessor, and an id that no column has, show the row's field of that name.
    val open = PyreonTableState<Row>(
        { seed },
        listOf(PyreonTableColumn("name")),
        field = { row, id ->
            when (id) {
                "name" -> PyreonCell.Str(row.name)
                "age" -> PyreonCell.Num(row.age.toDouble())
                else -> PyreonCell.None
            }
        },
    )
    open.toggleSort("age")
    check(open.rows().map { it.id } == listOf(1, 4, 3, 2), "sorted by a field that is no column")
    open.toggleSort("missing")
    check(open.rows().map { it.id } == listOf(1, 2, 3, 4), "an unknown field orders nothing")
    open.setFilter("LINUS")
    check(open.rows().map { it.id } == listOf(2), "filtered by the field of the column")

    // 8. Dates are ordered by time and searched by their text; a value without a type says its JavaScript text.
    val days = PyreonTableState<Double>(
        { listOf(6 * 86_400_000.0, 86_400_000.0, 4 * 86_400_000.0) },
        listOf(PyreonTableColumn("at") { PyreonCell.Date(it) }),
    )
    days.toggleSort("at")
    check(days.rows() == listOf(86_400_000.0, 4 * 86_400_000.0, 6 * 86_400_000.0), "dates by time")
    days.setFilter("1970")
    check(days.filteredCount() == 3L, "dates by text")
    check(PyreonCell.of(null) == PyreonCell.None && PyreonCell.of("x") == PyreonCell.Str("x"), "absent and text")
    check(PyreonCell.of(true) == PyreonCell.Str("true") && PyreonCell.of(3) == PyreonCell.Num(3.0) && PyreonCell.of(2.5) == PyreonCell.Num(2.5), "scalars")
    check(PyreonCell.of(listOf(1, null, 2)) == PyreonCell.Str("1,,2") && PyreonCell.of(seed[0]) == PyreonCell.Str("[object Object]"), "lists and objects")

    // 9. `follow` gives new functions when a value they read is another; the page size and the set of columns stay those
    //    of the first call.
    val live9 = PyreonTableState<Row>()
    fun run(least: Int, size: Long) = live9.follow(
        listOf(least),
        { seed },
        listOf(PyreonTableColumn("age") { PyreonCell.Num((it.age - least).toDouble()) }),
        size,
        filterFn = { row, _, _ -> row.age > least },
    )
    run(40, 2)
    live9.setFilter("x")
    check(live9.filteredCount() == 3L && live9.pageCount() == 2L, "the first functions")
    run(44, 1)
    check(live9.filteredCount() == 2L && live9.pageCount() == 1L, "the functions of the last call")

    println("[PyreonTableStateTest] all assertions passed")
}
