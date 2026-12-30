// PyreonTableState — the iOS-native port of @pyreon/table's dependency-free
// `createTableState`. Same sort / filter / paginate / row-selection behaviour
// as the TypeScript engine, so a table author gets 1:1 results on web AND
// native from one mental model — you render `rows()` with SwiftUI (a `List` /
// `ForEach`), no WebView.
//
// Values flow through a typed `PyreonCell` (the native analogue of the TS
// `unknown` accessor return) so comparison is total + well-typed on Swift:
// numbers compare numerically, dates by time, everything else as a
// case-insensitive string (matching the TS engine + its case-insensitive
// filter). Pure logic, no
// SwiftUI import, so it compiles + unit-tests headlessly; the `@Observable`
// binding layers on top.

import Foundation
import Observation
import PyreonRuntime

/// A sortable/filterable cell value — the typed analogue of the TS `unknown`.
public enum PyreonCell: Equatable {
    case string(String)
    case number(Double)
    /// A JavaScript `Date` in epoch milliseconds: ordered by time, searched by its text.
    case date(Double)
    case none

    /// What JavaScript's `String(value)` gives, and nothing for an absent value.
    public var jsText: String? {
        switch self {
        case .string(let s): return s
        case .number(let n): return pyreonNumberString(n)
        case .date(let ms): return pyreonDateText(ms)
        case .none: return nil
        }
    }

    /// The lowercased string form used for filtering + string comparison.
    var text: String { (jsText ?? "").lowercased() }

    /// The cell of a value whose type the compiler does not know: `string | number`, a field of data without a type.
    public static func of(_ value: Any?) -> PyreonCell {
        guard let value else { return .none }
        let mirror = Mirror(reflecting: value)
        if mirror.displayStyle == .optional { return of(mirror.children.first?.value) }
        switch value {
        case let cell as PyreonCell: return cell
        case let text as String: return .string(text)
        case let flag as Bool: return .string(String(flag))
        case let number as Double: return .number(number)
        case let number as any BinaryInteger: return .number(Double(number))
        case let number as any BinaryFloatingPoint: return .number(Double(number))
        case let named as any RawRepresentable: return of(named.rawValue)
        case let list as [Any]: return .string(list.map { of($0).jsText ?? "" }.joined(separator: ","))
        default: return .string("[object Object]")
        }
    }
}

/// A column: an id + how to read its cell value from a row.
public struct PyreonTableColumn<T> {
    public let id: String
    /// Without one the column shows the row's field called `id`.
    public let accessor: ((T) -> PyreonCell)?
    public init(id: String, accessor: ((T) -> PyreonCell)? = nil) {
        self.id = id
        self.accessor = accessor
    }
}

/// A column as the app's own `filterFn` gets it: what its `accessor` gives, as text.
public struct PyreonFilterColumn<T> {
    public let id: String
    public let accessor: ((T) -> String?)?
    public init(_ column: PyreonTableColumn<T>) {
        id = column.id
        accessor = column.accessor.map { read in { row in read(row).jsText } }
    }
}

/// LWW-free, local table state: filter → sort → paginate over `[T]`, plus
/// multi-row selection. Behaviour-identical to the TS `createTableState`.
///
/// `@Observable` so a SwiftUI view reading `rows()` re-renders when sort /
/// filter / page / selection change (the mutating methods below). The data
/// itself flows through the `data` closure, which reads a source the view also
/// observes — so a row change re-renders too.
@available(iOS 17.0, macOS 14.0, *)
@Observable
public final class PyreonTableState<T> {
    private var dataProvider: () -> [T]
    // What `follow` gives again in each run of a view's `body`. A view must not change what it observes there, so none
    // of these is observed: the view that hands them over reads them in the same run.
    @ObservationIgnored private var followed: (() -> [T])?
    @ObservationIgnored private var isSetUp = false
    @ObservationIgnored private var columns: [PyreonTableColumn<T>]
    @ObservationIgnored private var pageSize: Int
    @ObservationIgnored private var rowIdOf: (T, Int) -> String
    @ObservationIgnored private var filterFn: ((T, String, [PyreonTableColumn<T>]) -> Bool)?
    @ObservationIgnored private let field: (T, String) -> PyreonCell

    public private(set) var sortColumn: String?
    /// `asc` or `desc`, as on the web.
    public private(set) var sortDirection: String = "asc"
    public private(set) var filterValue: String = ""
    private var rawPage: Int = 0

    /// The page the reader is actually on.
    ///
    /// `setPage` clamps on the way IN, but the row set can shrink underneath a
    /// page that was valid when it was set — deleting rows, or a refetch that
    /// returns fewer — and neither routes through `setFilter`'s reset. The raw
    /// value then points past the end and `rows()` returns an empty window, so
    /// the list renders BLANK while `pageCount()` reports a smaller number than
    /// `page`. Clamping on READ keeps `page`, `pageCount()` and `rows()` from
    /// ever disagreeing, and restores the reader's place after a transient
    /// shrink instead of stranding them on the last page.
    public var page: Int { clampPage(rawPage) }
    public private(set) var selected: [String] = []

    public init(
        data: (() -> [T])? = nil,
        columns: [PyreonTableColumn<T>] = [],
        pageSize: Int = 0,
        rowId: ((T, Int) -> String)? = nil,
        filterFn: ((T, String, [PyreonTableColumn<T>]) -> Bool)? = nil,
        field: @escaping (T, String) -> PyreonCell = { _, _ in .none }
    ) {
        self.dataProvider = data ?? { [] }
        self.columns = columns
        self.pageSize = pageSize
        self.rowIdOf = rowId ?? { _, index in String(index) }
        self.filterFn = filterFn
        self.field = field
    }

    /// The options of a table whose functions read the view that makes it (`{ row in row.category == category }`): at the
    /// top of the view's `body`, so that each run of it gives functions that see its current values. How many rows a page
    /// has and which columns there are is settled by the first call, as `createTableState` reads them once.
    public func follow(
        data: @escaping () -> [T],
        columns: @autoclosure () -> [PyreonTableColumn<T>] = [],
        pageSize: @autoclosure () -> Int = 0,
        rowId: ((T, Int) -> String)? = nil,
        filterFn: ((T, String, [PyreonTableColumn<T>]) -> Bool)? = nil
    ) {
        followed = data
        if let rowId { rowIdOf = rowId }
        self.filterFn = filterFn
        let current = columns()
        if isSetUp {
            self.columns = self.columns.map { column in current.first { $0.id == column.id } ?? column }
            return
        }
        isSetUp = true
        self.columns = current
        self.pageSize = pageSize()
    }

    /// Wire the reactive data source AFTER init (SwiftUI `.onAppear`), so the
    /// closure can capture the view's @State — a @State initializer cannot.
    public func setData(_ data: @escaping () -> [T]) { self.dataProvider = data }

    /// What `column` shows for `row`: its accessor's value, or the row's field of that name.
    private func value(_ row: T, _ column: PyreonTableColumn<T>) -> PyreonCell {
        column.accessor?(row) ?? field(row, column.id)
    }

    // ── default filter: case-insensitive substring across every column ────────
    private func defaultFilter(_ row: T, _ query: String) -> Bool {
        let q = query.lowercased()
        return columns.contains { value(row, $0).text.contains(q) }
    }

    // ── total comparison: numeric for numbers, else case-insensitive string ───
    private static func compare(_ a: PyreonCell, _ b: PyreonCell) -> Int {
        if a == b { return 0 }
        if case .none = a { return -1 }
        if case .none = b { return 1 }
        if case .number(let an) = a, case .number(let bn) = b {
            return an < bn ? -1 : an > bn ? 1 : 0
        }
        if case .date(let at) = a, case .date(let bt) = b {
            return at < bt ? -1 : at > bt ? 1 : 0
        }
        let at = a.text
        let bt = b.text
        return at < bt ? -1 : at > bt ? 1 : 0
    }

    // ── sorting ───────────────────────────────────────────────────────────────
    /// Cycle a column's sort: none → asc → desc → none.
    public func toggleSort(_ columnId: String) {
        if sortColumn != columnId {
            sortColumn = columnId
            sortDirection = "asc"
        } else if sortDirection == "asc" {
            sortDirection = "desc"
        } else {
            sortColumn = nil
        }
    }

    // ── filtering ─────────────────────────────────────────────────────────────
    public func setFilter(_ query: String) {
        filterValue = query
        rawPage = 0
    }

    // ── pagination ──────────────────────────────────────────────────────────────
    public func pageCount() -> Int {
        if pageSize <= 0 { return 1 }
        let count = filtered().count
        return count == 0 ? 1 : (count + pageSize - 1) / pageSize
    }
    private func clampPage(_ index: Int) -> Int {
        let maxPage = pageCount() - 1
        return index < 0 ? 0 : (index > maxPage ? maxPage : index)
    }
    public func setPage(_ index: Int) { rawPage = clampPage(index) }
    public func nextPage() { rawPage = clampPage(page + 1) }
    public func prevPage() { rawPage = clampPage(page - 1) }

    // ── selection ────────────────────────────────────────────────────────────────
    public func isSelected(_ id: String) -> Bool { selected.contains(id) }
    public func toggleSelected(_ id: String) {
        if let i = selected.firstIndex(of: id) {
            selected.remove(at: i)
        } else {
            selected.append(id)
        }
    }
    public func clearSelection() { selected = [] }
    public func selectedIds() -> [String] { selected }
    public func rowId(_ row: T, _ index: Int) -> String { rowIdOf(row, index) }

    // ── derived ────────────────────────────────────────────────────────────────
    private func filtered() -> [T] {
        let all = (followed ?? dataProvider)()
        if filterValue.isEmpty { return all }
        return all.filter { filterFn?($0, filterValue, columns) ?? defaultFilter($0, filterValue) }
    }
    private func sorted() -> [T] {
        guard let col = sortColumn else { return filtered() }
        let column = columns.first(where: { $0.id == col }) ?? PyreonTableColumn<T>(id: col)
        let dir = sortDirection == "asc" ? 1 : -1
        return filtered().sorted {
            PyreonTableState.compare(value($0, column), value($1, column)) * dir < 0
        }
    }
    /// The rows for the current view: filtered → sorted → paginated.
    public func rows() -> [T] {
        let list = sorted()
        if pageSize <= 0 { return list }
        let start = page * pageSize
        if start >= list.count { return [] }
        let end = min(start + pageSize, list.count)
        return Array(list[start..<end])
    }
    /// Match count AFTER filtering, BEFORE pagination.
    public func filteredCount() -> Int { filtered().count }
}
