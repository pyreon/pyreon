// PyreonKept — a value that a component keeps while it is on the screen, and that nothing on the screen follows:
//
//   const seen = new Map<string, number>()      @PyreonKept private var seen = PyreonMap<String, Int>()
//   let runs = 0                                @PyreonKept private var runs = 0
//
// The web runs a component once, so such a value is a plain variable: a function reads and changes it, and nothing is
// drawn again. A computed value with a cache or a counter changes it while the view is drawn, and Apple leaves a write
// to `@State` undefined there. So `@State` keeps a box, which stays the same one, and the value lies in the box.

import SwiftUI

@propertyWrapper
public struct PyreonKept<Value>: DynamicProperty {
    private final class Box {
        /// `nil`: not started yet. A value that is `nil` itself is a present one here.
        var value: Value?

        init(_ value: Value?) { self.value = value }
    }

    @State private var box: Box

    /// A value that `start` gives: it needs something that only exists once the view does.
    public init() { _box = State(initialValue: Box(nil)) }

    public init(wrappedValue: Value) { _box = State(initialValue: Box(wrappedValue)) }

    public init(initialValue: Value) { self.init(wrappedValue: initialValue) }

    public var wrappedValue: Value {
        get { box.value! }
        nonmutating _modify { yield &box.value! }
    }

    /// The first value, given at the top of `body`. Later calls change nothing and do not make the value again.
    public func start(_ pyreonFirst: @autoclosure () -> Value) {
        if box.value == nil { box.value = pyreonFirst() }
    }
}
