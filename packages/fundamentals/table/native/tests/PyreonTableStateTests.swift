// PyreonTableState behaviour assertions (iOS). Byte-aligned with the TS
// state.test.ts + the Kotlin test: the SAME sort/filter/paginate/select
// results, so a table renders identically on web, iOS, and Android.

import Foundation

struct Row {
    let id: Int
    let name: String
    let age: Int
}

@available(iOS 17.0, macOS 14.0, *)
@main
struct PyreonTableStateTests {
    static func check(_ c: Bool, _ m: String) {
        if !c { fatalError("PyreonTableStateTests: \(m)") }
    }

    static func makeTable(_ rows: [Row], pageSize: Int = 0) -> PyreonTableState<Row> {
        PyreonTableState(
            data: { rows },
            columns: [
                PyreonTableColumn(id: "name", accessor: { .string($0.name) }),
                PyreonTableColumn(id: "age", accessor: { .number(Double($0.age)) }),
            ],
            pageSize: pageSize,
            rowId: { row, _ in String(row.id) }
        )
    }

    static func main() {
        let seed = [
            Row(id: 1, name: "Ada", age: 36),
            Row(id: 2, name: "Linus", age: 54),
            Row(id: 3, name: "Grace", age: 45),
            Row(id: 4, name: "alan", age: 41),
        ]

        // 1. Sort cycles none → asc → desc → none (case-insensitive names).
        let t = makeTable(seed)
        check(t.rows().map { $0.name } == ["Ada", "Linus", "Grace", "alan"], "unsorted order")
        t.toggleSort("name")
        check(t.sortDirection == "asc", "asc after first toggle")
        check(t.rows().map { $0.name } == ["Ada", "alan", "Grace", "Linus"], "asc case-insensitive")
        t.toggleSort("name")
        check(t.rows().map { $0.name } == ["Linus", "Grace", "alan", "Ada"], "desc")
        t.toggleSort("name")
        check(t.sortColumn == nil, "none after third toggle")
        check(t.rows().map { $0.id } == [1, 2, 3, 4], "unsorted after cycle")

        // 2. Numbers sort numerically, not lexically.
        let nums = makeTable([
            Row(id: 1, name: "a", age: 9),
            Row(id: 2, name: "b", age: 100),
            Row(id: 3, name: "c", age: 20),
        ])
        nums.toggleSort("age")
        check(nums.rows().map { $0.age } == [9, 20, 100], "numeric sort")

        // 3. Filter case-insensitive, resets the page.
        let f = makeTable(seed, pageSize: 2)
        f.setPage(1)
        f.setFilter("a") // Ada, Grace, alan
        check(f.page == 0, "filter resets page")
        check(f.filteredCount() == 3, "filtered count")

        // 4. Pagination slices + clamps.
        let p = makeTable(seed, pageSize: 2)
        check(p.pageCount() == 2, "page count")
        check(p.rows().map { $0.id } == [1, 2], "page 0")
        p.nextPage()
        check(p.rows().map { $0.id } == [3, 4], "page 1")
        p.nextPage() // clamp
        check(p.page == 1, "page clamps high")
        p.setPage(-5)
        check(p.page == 0, "page clamps low")

        // 6. A shrinking data source never leaves the reader on a blank page.
        //    `setFilter` resets to page 0, but nothing else does — so a page
        //    that was valid when it was set can fall off the end when rows go
        //    away, and `rows()` would slice an empty window.
        var live = seed + [Row(id: 5, name: "Edsger", age: 72), Row(id: 6, name: "Barbara", age: 51)]
        let d = makeTable([], pageSize: 2)
        d.setData { live }
        d.setPage(2)
        check(d.rows().map { $0.id } == [5, 6], "page 2 before the shrink")

        live = Array(live.prefix(4)) // 3 pages → 2
        check(d.pageCount() == 2, "page count after the shrink")
        check(d.page == 1, "page clamped to the last page after a shrink")
        check(d.rows().map { $0.id } == [3, 4], "the page went blank after a shrink")

        live = []
        check(d.page == 0, "page settles at 0 when the data empties")
        check(d.rows().isEmpty, "no rows when the data empties")

        // 5. Selection toggles by rowId.
        let s = makeTable(seed)
        check(!s.isSelected("1"), "not selected initially")
        s.toggleSelected("1")
        s.toggleSelected("3")
        check(s.selectedIds().sorted() == ["1", "3"], "selected ids")
        s.toggleSelected("1")
        check(!s.isSelected("1"), "deselected")
        s.clearSelection()
        check(s.selectedIds().isEmpty, "cleared")

        // 7. A column without an accessor, and an id that no column has, show the row's field of that name.
        let open = PyreonTableState<Row>(
            data: { seed },
            columns: [PyreonTableColumn(id: "name")],
            field: { row, id in id == "name" ? .string(row.name) : id == "age" ? .number(Double(row.age)) : .none }
        )
        open.toggleSort("age")
        check(open.rows().map { $0.id } == [1, 4, 3, 2], "sorted by a field that is no column")
        open.toggleSort("missing")
        check(open.rows().map { $0.id } == [1, 2, 3, 4], "an unknown field orders nothing")
        open.setFilter("LINUS")
        check(open.rows().map { $0.id } == [2], "filtered by the field of the column")

        // 8. Dates are ordered by time and searched by their text; a value without a type says its JavaScript text.
        let days = PyreonTableState<Double>(
            data: { [6 * 86_400_000, 1 * 86_400_000, 4 * 86_400_000] },
            columns: [PyreonTableColumn(id: "at", accessor: { .date($0) })]
        )
        days.toggleSort("at")
        check(days.rows() == [86_400_000, 4 * 86_400_000, 6 * 86_400_000], "dates by time")
        days.setFilter("1970")
        check(days.filteredCount() == 3, "dates by text")
        let absent: Int? = nil
        let some: Any = Optional("x") as Any
        check(PyreonCell.of(absent) == .none && PyreonCell.of(some) == .string("x"), "optional values")
        check(PyreonCell.of(true) == .string("true") && PyreonCell.of(3) == .number(3) && PyreonCell.of(2.5) == .number(2.5), "scalars")
        check(PyreonCell.of([1, 2]) == .string("1,2") && PyreonCell.of(seed[0]) == .string("[object Object]"), "lists and objects")

        // 9. `follow` gives new functions; the page size and the set of columns stay those of the first call.
        var least = 40
        let live9 = PyreonTableState<Row>()
        let run = { (size: Int) in
            live9.follow(
                data: { seed },
                columns: [PyreonTableColumn(id: "age", accessor: { [least] row in .number(Double(row.age - least)) })],
                pageSize: size,
                filterFn: { [least] row, _, _ in row.age > least }
            )
        }
        run(2)
        live9.setFilter("x")
        check(live9.filteredCount() == 3 && live9.pageCount() == 2, "the first functions")
        least = 44
        run(1)
        check(live9.filteredCount() == 2 && live9.pageCount() == 1, "the functions of the last call")

        print("[PyreonTableStateTests] all assertions passed")
    }
}
