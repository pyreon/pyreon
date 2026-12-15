// PyreonSchema smoke — the shared schema types emitted code throws and returns.

package com.pyreon.runtime

fun testSchemaErrorMessages() {
    val missing: PyreonSchemaError = PyreonSchemaError.Missing("age", "Int")
    check(missing.message == "Field 'age' is missing (expected Int)") { "got=${missing.message}" }
    val nullable: PyreonSchemaError = PyreonSchemaError.Missing("tag", "String", nullable = true)
    check(
        nullable.message == "Field 'tag' is missing (expected String or null): .nullable() accepts null but still requires the key; use .nullish() to also accept it absent",
    ) { "got=${nullable.message}" }
    val wrong: PyreonSchemaError = PyreonSchemaError.WrongType("age", "Int")
    check(wrong.message == "Field 'age' has the wrong type (expected Int)") { "got=${wrong.message}" }
    val violated: PyreonSchemaError = PyreonSchemaError.ConstraintViolation("name", "min length 2")
    check(violated.message == "Field 'name' violated constraint 'min length 2'") { "got=${violated.message}" }
    // Catchable as the sealed base, which is how the emitted safeParse catches it.
    val caught = try { throw violated } catch (e: PyreonSchemaError) { e }
    check(caught is PyreonSchemaError.ConstraintViolation && caught.rule == "min length 2")
}

fun testParseResultShape() {
    val ok = PyreonParseResult(true, 3)
    check(ok.success && ok.data == 3)
    val bad = PyreonParseResult<Int>(false, null)
    check(!bad.success && bad.data == null)
}

// The reader behind `pyreonSchemaInput` — what a typed value becomes on its way
// into a schema. (The kotlinx half is stubbed here; the reader is pure.)
fun testSchemaJsonReader() {
    @Suppress("UNCHECKED_CAST")
    val m = pyreonSchemaJson("""{"name":"Rex","age":3,"w":3.5,"n":3.0,"ok":true,"tags":["a","b"],"owner":{"email":"a@b.co"},"x":null,"q":"say \"hi\"\n\u00e9"}""") as Map<String, Any?>
    check(m["name"] == "Rex")
    check(m["age"] == 3 && m["age"] is Int) { "age=${m["age"]}" }
    check(m["w"] == 3.5)
    // An integral double is an Int, as JS (one number type) and Swift's
    // NSNumber bridging both treat it — so the schema's `as? Int` accepts it.
    check(m["n"] == 3 && m["n"] is Int) { "n=${m["n"]}" }
    check(m["ok"] == true)
    check(m["tags"] == listOf("a", "b"))
    check((m["owner"] as Map<String, Any?>)["email"] == "a@b.co")
    check(m.containsKey("x") && m["x"] == null)
    check(m["q"] == "say \"hi\"\n\u00e9") { "q=${m["q"]}" }
    // Malformed input is null — a schema rejects it, nothing throws.
    check(pyreonSchemaJson("{\"a\":") == null)
    check(pyreonSchemaJson("{} trailing") == null)
    // A map is passed through untouched.
    val lit = mapOf<String, Any?>("a" to 1)
    check(pyreonSchemaInput(lit) === lit)
}

// Reading a field: what an optional field holds, and which error a failed read reports.
fun testSchemaFieldReads() {
    val input = mapOf<String, Any?>("n" to null, "v" to "x")
    check(!pyreonSchemaHasValue(input, "absent", acceptsNull = false))
    check(!pyreonSchemaHasValue(input, "n", acceptsNull = true))
    check(pyreonSchemaHasValue(input, "n", acceptsNull = false)) { "a null the field rejects is a value, to fail its type check" }
    check(pyreonSchemaHasValue(input, "v", acceptsNull = true))
    check(pyreonSchemaIsNull(null) && !pyreonSchemaIsNull("x"))
    check(PyreonSchemaError.failedRead(input, "absent", "String") is PyreonSchemaError.Missing)
    check(PyreonSchemaError.failedRead(input, "n", "String") is PyreonSchemaError.WrongType)
    // A nil whole input is not an object: it fails with no field, as the web's does.
    check(pyreonSchemaObject(input) === input)
    check(try { pyreonSchemaObject(null); false } catch (e: PyreonSchemaError.WrongType) { e.field == "" && e.expected == "object" })
}

// A typed value's JSON: a null PROPERTY (or map value) is a typed nil, a null array element stays null.
fun testSchemaTypedJsonReader() {
    @Suppress("UNCHECKED_CAST")
    val m = pyreonSchemaTypedJson("""{"tag":null,"inner":{"x":null},"list":[null,"a"],"v":1}""") as Map<String, Any?>
    check(m["tag"] === PyreonTypedNil) { "tag=${m["tag"]}" }
    @Suppress("UNCHECKED_CAST")
    check((m["inner"] as Map<String, Any?>)["x"] === PyreonTypedNil)
    check(m["list"] == listOf(null, "a"))
    check(m["v"] == 1)
    // JSON text keeps its nulls: only a typed value has typed nils.
    @Suppress("UNCHECKED_CAST")
    check((pyreonSchemaJson("""{"tag":null}""") as Map<String, Any?>)["tag"] == null)
}

// What a typed value's null property is, as the emit read it from the TypeScript type (applied to the reader's tree).
fun testSchemaNilRules() {
    val tree = pyreonSchemaTypedJson("""{"x":null,"inner":{"a":null,"b":null,"c":null},"list":[{"a":null,"b":"q"}]}""")
    val innerRules = PyreonSchemaNils(absent = setOf("a"), nulls = setOf("b"))
    val input = pyreonSchemaObjectOf(PyreonSchemaNils(nulls = setOf("x"), nested = mapOf("inner" to innerRules, "list" to innerRules)).apply(tree))
    check(input.containsKey("x") && input["x"] == null) { "x=${input["x"]}" }
    val inner = input["inner"] as Map<*, *>
    check(!inner.containsKey("a")) { "an `a?: T` property left out is an absent key" }
    check(inner.containsKey("b") && inner["b"] == null) { "a `b: T | null` property holding null is a JSON null" }
    check(inner["c"] === PyreonTypedNil) { "a property typed both keeps its mark until the value is settled" }
    // Settled, a nil no rule names is an ABSENT key at every depth: never a wildcard both readers accept.
    val settled = pyreonSchemaSettled(input) as Map<*, *>
    check(!(settled["inner"] as Map<*, *>).containsKey("c") && (settled["inner"] as Map<*, *>).containsKey("b")) { "settled=$settled" }
    check(settled.containsKey("x") && settled["x"] == null)
    val bare = pyreonSchemaSettled(pyreonSchemaTypedJson("""{"tag":null,"list":[{"t":null},null]}""")) as Map<*, *>
    check(!bare.containsKey("tag") && bare["list"] == listOf(emptyMap<String, Any?>(), null)) { "bare=$bare" }
    val first = (input["list"] as List<*>).first() as Map<*, *>
    check(!first.containsKey("a") && first["b"] == "q")
    val literal = pyreonSchemaWithUndefined(mapOf("id" to "i", "gone" to null, "kept" to null), setOf("gone"))
    check(literal.keys == setOf("id", "gone", "kept") && literal["gone"] === PyreonUndefined && literal["kept"] == null) { "literal=$literal" }
    // An object field reads `undefined` as an absent key; a record reader finds no value in it.
    check(pyreonSchemaAbsent(literal, "gone") && pyreonSchemaAbsent(literal, "missing") && !pyreonSchemaAbsent(literal, "kept"))
    check(!pyreonSchemaHasValue(literal, "gone", acceptsNull = false) && !pyreonSchemaIsNull(PyreonUndefined))
    check(PyreonSchemaError.failedRead(literal, "gone", "String") is PyreonSchemaError.Missing)
    // A Record's values: `each` applies the rules to every value (here a record of objects inside an object).
    val record = pyreonSchemaObjectOf(
        PyreonSchemaNils(nested = mapOf("byId" to PyreonSchemaNils(each = innerRules)))
            .apply(pyreonSchemaTypedJson("{\"byId\":{\"k\":{\"a\":null,\"b\":null,\"c\":null}}}")),
    )
    val k = (record["byId"] as Map<*, *>)["k"] as Map<*, *>
    check(!k.containsKey("a")) { "a record value's `a?: T` left out is an absent key" }
    check(k.containsKey("b") && k["b"] == null) { "a record value's `b: T | null` holding null is a JSON null" }
    check(k["c"] === PyreonTypedNil)
    // A Record's null VALUE: `null` → a JSON null (the reader marked it), anything else → `undefined`.
    val nulled = PyreonSchemaNils(nilValues = "null").apply(pyreonSchemaTypedJson("{\"a\":null,\"c\":\"x\"}")) as Map<*, *>
    check(nulled.containsKey("a") && nulled["a"] == null) { "nulled=$nulled" }
    val undefined = PyreonSchemaNils(nilValues = "absent").apply(pyreonSchemaTypedJson("{\"a\":null,\"c\":\"x\"}")) as Map<*, *>
    check(undefined["a"] === PyreonUndefined && undefined["c"] == "x") { "undefined=$undefined" }
    val either = PyreonSchemaNils(nilValues = "either").apply(mapOf("a" to null)) as Map<*, *>
    check(either["a"] === PyreonUndefined) { "an unproven nil value is `undefined`: either=$either" }
    // An untyped value's nil is not proven `null`: `undefined`.
    check(pyreonSchemaUntyped(null) === PyreonUndefined && pyreonSchemaUntyped("v") == "v")
}

// An object literal with spreads, merged in source order: a later key replaces an earlier one, a part that is not a map
// (a null spread, a value) adds nothing, every nil marker passes through as it is, a nested map is replaced whole.
fun testSchemaSpread() {
    val merged = pyreonSchemaSpread(
        mapOf("id" to "a", "tag" to "x", "box" to mapOf("k" to "1", "j" to "2")),
        null,
        PyreonUndefined,
        "not a map",
        mapOf("id" to "b", "u" to PyreonUndefined, "n" to null, "t" to PyreonTypedNil, "box" to mapOf("k" to "3")),
    )
    check(merged["id"] == "b") { "a later key wins: $merged" }
    check(merged["tag"] == "x") { "a key only an earlier part writes stays: $merged" }
    check(merged["u"] === PyreonUndefined && merged.containsKey("n") && merged["n"] == null && merged["t"] === PyreonTypedNil) { "nils pass through: $merged" }
    check(merged["box"] == mapOf("k" to "3")) { "a nested map is replaced, not merged: $merged" }
    check(merged.keys == setOf("id", "tag", "box", "u", "n", "t")) { "keys=${merged.keys}" }
    check(pyreonSchemaSpread(null, PyreonUndefined).isEmpty()) { "spreading nils adds nothing" }
    check(pyreonSchemaSpread(mapOf("tag" to "x"), mapOf("tag" to PyreonUndefined))["tag"] === PyreonUndefined) { "an explicit undefined replaces" }
}

fun main() {
    testSchemaSpread()
    testSchemaNilRules()
    testSchemaErrorMessages()
    testSchemaFieldReads()
    testSchemaTypedJsonReader()
    testParseResultShape()
    testSchemaJsonReader()
    println("[PyreonSchemaTest] all smoke tests passed")
}
