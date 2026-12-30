// PyreonKept — a value that a component keeps while it is on the screen, and that nothing on the screen follows:
//
//   let runs = 0        var runs by remember { PyreonKept(0L) }
//
// The web runs a component once, so such a value is a plain variable: a function reads and changes it, and nothing is
// drawn again. `mutableStateOf` is for what the screen follows. This is only a box with the value.
//
// A value that is changed in place and never replaced (`const seen = new Map()`) needs no box: `remember { … }`
// keeps the one object. Mirrors `PyreonKept.swift`.

package com.pyreon.runtime

import kotlin.reflect.KProperty

public class PyreonKept<T>(private var value: T) {
    public operator fun getValue(thisRef: Any?, property: KProperty<*>): T = value

    public operator fun setValue(thisRef: Any?, property: KProperty<*>, value: T) {
        this.value = value
    }
}
