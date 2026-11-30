// @main entry point for the Pyreon iOS TodoMVC reference.
//
// SwiftUI's `@main App` protocol is the canonical app entrypoint for
// iOS 14+. Pyreon's compiler-emitted code consumes SwiftUI primitives
// natively; the iOS host code is structurally identical to any
// hand-written SwiftUI app.

import SwiftUI

@main
struct PyreonTodoMVCApp: App {
    init() {
        // UI tests launch from a fresh-install state (see UITestAppState.swift).
        UITestAppState.resetIfRequested()
        // The release crash lane (CRA-5); inert without its launch argument.
        ReleaseCrashLane.armIfRequested()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
