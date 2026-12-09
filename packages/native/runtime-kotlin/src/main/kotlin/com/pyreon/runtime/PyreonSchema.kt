// PyreonSchema — the types every PMTC-emitted schema data class shares
// (mirror of PyreonSchema.swift).
//
// A file-scope `s.object({ … })` / `z.object({ … })` lowers to a data class
// whose `parse` throws `PyreonSchemaError` and whose `safeParseResult` returns
// a `PyreonParseResult`. These used to be emitted INTO each file that declared
// a schema; two such files in one Gradle source set are one package, so each
// declared `PyreonSchemaError` and the build failed with a redeclaration.
// Declared once, here, they cannot collide.

package com.pyreon.runtime

import kotlinx.serialization.json.Json
import kotlinx.serialization.serializer

sealed class PyreonSchemaError(message: String) : Exception(message) {
    /** The key is absent (or holds `undefined`) where the field requires a value. `nullable`: the field is `.nullable()`, which accepts a `null` and still requires the key. */
    data class Missing(val field: String, val expected: String, val nullable: Boolean = false) :
        PyreonSchemaError(
            if (nullable) "Field '$field' is missing (expected $expected or null): .nullable() accepts null but still requires the key; use .nullish() to also accept it absent"
            else "Field '$field' is missing (expected $expected)",
        )
    /** The key holds a value of the wrong type (a `null` included, for a field that accepts none). */
    data class WrongType(val field: String, val expected: String) :
        PyreonSchemaError("Field '$field' has the wrong type (expected $expected)")
    data class ConstraintViolation(val field: String, val rule: String) :
        PyreonSchemaError("Field '$field' violated constraint '$rule'")

    companion object {
        /** The failure of reading `field` from `input`: [Missing] when there is no value at all, else [WrongType]. */
        fun failedRead(input: Map<String, Any?>, field: String, expected: String): PyreonSchemaError =
            if (!input.containsKey(field) || input[field] === PyreonUndefined) Missing(field, expected) else WrongType(field, expected)
    }
}

/**
 * A typed value's null member, while it is converted. A data class holds `f?: T` (absent on the web) and `f: T | null`
 * (null on the web) alike as `T? = null`, so its null cannot say which it was: the conversion marks it with this, then
 * settles every one before the value reaches a schema ([pyreonSchemaSettled]). A null whose key the emit PROVED `null`
 * from the TypeScript source ([PyreonSchemaNils.nulls], `nilValues = "null"`) becomes a JSON `null`; every other one is
 * an absent key. No reader ever sees this.
 */
object PyreonTypedNil

/**
 * A value that was `undefined` on the web where its key is PRESENT: a `Record`'s value typed `T | undefined`, or an
 * object literal's `{ f: undefined }`. The web keeps the difference from a missing key, and so do the readers: an
 * object FIELD reads it as an absent key ([pyreonSchemaHasValue], [pyreonSchemaAbsent]), any other reader (a
 * `z.record` value) finds no value of its type and rejects it, as zod does.
 */
object PyreonUndefined

/** Whether an object field's key is absent: missing, or holding `undefined` ([PyreonUndefined]). */
fun pyreonSchemaAbsent(input: Map<String, Any?>, key: String): Boolean = !input.containsKey(key) || input[key] === PyreonUndefined

/**
 * Whether an optional field holds a value: its key is present and holds neither `undefined` nor, when the field
 * accepts one, a JSON `null`. A `null` the field does not accept counts as a value, and fails the type check.
 */
fun pyreonSchemaHasValue(input: Map<String, Any?>, key: String, acceptsNull: Boolean): Boolean {
    if (!input.containsKey(key)) return false
    val raw = input[key]
    return raw !== PyreonUndefined && !(acceptsNull && raw == null)
}

/** Whether a record value is a JSON `null`. */
fun pyreonSchemaIsNull(value: Any?): Boolean = value == null

/**
 * The whole input of a parse, which the web reads as a value of its own: `undefined` / `null` is not an object, so a
 * schema of an object rejects it (with no field in the path), as zod does. A null here never reaches the schema as an
 * empty map, which a schema with no required field would accept.
 */
fun pyreonSchemaObject(input: Map<String, Any?>?): Map<String, Any?> {
    return input ?: throw PyreonSchemaError.WrongType("", "object")
}

/** The web-faithful `{ success, data }` result of `Schema.safeParse(x)`. */
data class PyreonParseResult<T>(val success: Boolean, val data: T?)

// Each schema library's `parse` has its OWN web result shape, reproduced here rather than borrowing zod's:
// `@pyreon/validate`'s `s.object(…).parse(x)` / `.safeParse(x)` (the same method) and a `@pyreon/validation`
// adapter's `parse(x)` both return `{ ok, value } | { ok: false, issues }` and never throw; the validate issue's
// `path` is a list of keys, the adapter's a dot-string. `value` is non-null-typed because the shared source reads it
// only after narrowing on `ok` (TypeScript rejects `r.value` otherwise), so `r.value.name` must compile as written;
// reading it on a failed result throws. A native parse stops at the first failing field, so `issues` holds at most
// one entry where the web may report several.

/** One `@pyreon/validate` issue: the message and the key path (`["address", "city"]`). */
data class PyreonValidateIssue(val message: String, val path: List<String>)

/** `@pyreon/validate`'s `{ ok, value } | { ok: false, issues }`. */
class PyreonValidateResult<T : Any>(val ok: Boolean, private val parsed: T?, val issues: List<PyreonValidateIssue>) {
    val value: T get() = parsed ?: throw IllegalStateException("[Pyreon] read .value of a failed parse — check .ok first")
}

/** One `@pyreon/validation` adapter issue: the message and a dot-separated path (`"address.city"`). */
data class PyreonValidationIssue(val path: String, val message: String)

/** A `@pyreon/validation` adapter's `parse` result: `{ ok, value } | { ok: false, issues }`. */
class PyreonValidationResult<T : Any>(val ok: Boolean, private val parsed: T?, val issues: List<PyreonValidationIssue>) {
    val value: T get() = parsed ?: throw IllegalStateException("[Pyreon] read .value of a failed parse — check .ok first")
}

fun pyreonIssueField(e: Throwable): String = when (e) {
    is PyreonSchemaError.Missing -> e.field
    is PyreonSchemaError.WrongType -> e.field
    is PyreonSchemaError.ConstraintViolation -> e.field
    else -> ""
}

/** Run a native schema `parse` and report it as `@pyreon/validate` does: never throwing. */
inline fun <T : Any> pyreonValidateResult(parse: () -> T): PyreonValidateResult<T> =
    try {
        PyreonValidateResult(true, parse(), emptyList())
    } catch (e: PyreonSchemaError) {
        val field = pyreonIssueField(e)
        PyreonValidateResult(false, null, listOf(PyreonValidateIssue(e.message ?: "Schema validation failed", if (field.isEmpty()) emptyList() else field.split(".").toList())))
    }

/** Run a native schema `parse` and report it as a `@pyreon/validation` adapter's `parse` does: never throwing. */
inline fun <T : Any> pyreonValidationResult(parse: () -> T): PyreonValidationResult<T> =
    try {
        PyreonValidationResult(true, parse(), emptyList())
    } catch (e: PyreonSchemaError) {
        PyreonValidationResult(false, null, listOf(PyreonValidationIssue(pyreonIssueField(e), e.message ?: "Schema validation failed")))
    }

// Typed values as schema input.
//
// An emitted schema's `parse` reads a `Map<String, Any?>` — the shape an
// object LITERAL lowers to. `Pet.safeParse(pet())`, where `pet` holds a
// @Serializable data class, has to reach the same shape, so the value goes
// through its own serializer to JSON and back out as plain values. The JSON
// round trip applies the class's REAL serialization (names, nested classes,
// nulls) rather than a second hand-rolled reading that could disagree; the
// reader below is dependency-free so it is tested without kotlinx.
//
// The serializer writes EVERY property (`encodeDefaults`), a null one as
// `null` (`explicitNulls`), so the emit's `nulls` rule can find it; the reader
// marks a null member [PyreonTypedNil], and the conversion settles every mark
// before the value reaches a schema: a null the emit proved `null` from the
// TypeScript source is a JSON `null`, every other null an absent key.

/** How a typed value is written: every property, a null one as `null`. */
@PublishedApi
internal val pyreonSchemaFormat: Json = Json {
    encodeDefaults = true
    explicitNulls = true
}

/** A typed value as the `Map<String, Any?>` an emitted schema's `parse` reads, every null member an absent key. */
inline fun <reified T> pyreonSchemaInput(value: T): Map<String, Any?> {
    @Suppress("UNCHECKED_CAST")
    return pyreonSchemaValue(value) as? Map<String, Any?> ?: emptyMap()
}

/** Already a map (a literal lowered elsewhere): passed through. */
fun pyreonSchemaInput(value: Map<String, Any?>): Map<String, Any?> = value

/** A typed value as schema input, its null properties resolved by what their TypeScript types say ([nils]). */
inline fun <reified T> pyreonSchemaInput(value: T, nils: PyreonSchemaNils): Map<String, Any?> =
    pyreonSchemaObjectOf(pyreonSchemaValue(value, nils))

/** A typed value as the plain value (String/Int/Double/Boolean/List/Map/null) a schema reads, every null member absent. */
inline fun <reified T> pyreonSchemaValue(value: T): Any? =
    pyreonSchemaSettled(pyreonSchemaTypedJson(pyreonSchemaFormat.encodeToString(serializer<T>(), value)))

/** A typed value nested in a literal, its null properties resolved by what their TypeScript types say ([nils]). */
inline fun <reified T> pyreonSchemaValue(value: T, nils: PyreonSchemaNils): Any? =
    pyreonSchemaSettled(nils.apply(pyreonSchemaTypedJson(pyreonSchemaFormat.encodeToString(serializer<T>(), value))))

/**
 * A converted value with every null member no rule settled read as an ABSENT key (removed), at any depth: a null whose
 * kind the emit did not prove is `undefined`, never a wildcard a `.nullable()` field would also accept.
 */
fun pyreonSchemaSettled(value: Any?): Any? {
    if (value is List<*>) return value.map { pyreonSchemaSettled(it) }
    if (value !is Map<*, *>) return value
    val out = LinkedHashMap<Any?, Any?>()
    for ((k, v) in value) if (v !== PyreonTypedNil) out[k] = pyreonSchemaSettled(v)
    return out
}

/** A converted value as the String-keyed map a schema reads, else empty (which every required field rejects). */
fun pyreonSchemaObjectOf(value: Any?): Map<String, Any?> {
    if (value !is Map<*, *>) return emptyMap()
    val out = LinkedHashMap<String, Any?>()
    for ((k, v) in value) if (k is String) out[k] = v
    return out
}

/**
 * What the TypeScript type of each property of a typed value says its null is, as the emit read it: [nulls] keys
 * (`f: T | null`) are a JSON `null`, [absent] keys (`f?: T`) are left out, [nested] applies the same to a class-valued
 * property (or to every element of a list of them), and [each] to every value of a `Record` (a map is a map too, so
 * the emit says which rules are a map's). [nilValues] says what a `Record`'s null VALUE is: `"null"` a JSON `null`
 * (`Record<string, T | null>`; the reader marked it, as any object member), anything else [PyreonUndefined] (an object
 * field reads it as an absent key, a `z.record` rejects it). A null no rule names (a property typed both,
 * `f?: T | null`, or one of a value whose type the emit did not know) is an absent key ([pyreonSchemaSettled]).
 */
class PyreonSchemaNils(val absent: Set<String> = emptySet(), val nulls: Set<String> = emptySet(), val nested: Map<String, PyreonSchemaNils> = emptyMap(), val each: PyreonSchemaNils? = null, val nilValues: String? = null) {
    /** [value] (a converted typed value) with each null property resolved. */
    fun apply(value: Any?): Any? {
        if (value is List<*>) return value.map { apply(it) }
        if (value !is Map<*, *>) return value
        val out = LinkedHashMap<String, Any?>()
        for ((k, v) in value) {
            if (k !is String) continue
            if (v === PyreonTypedNil && k in absent) continue
            val nil = v == null || v === PyreonTypedNil
            val own = if (nil && nilValues != null) pyreonSchemaNilValue(nilValues) else if (each != null) each.apply(v) else v
            out[k] = if (own === PyreonTypedNil && k in nulls) null else nested[k]?.apply(own) ?: own
        }
        return out
    }
}

/** A `Record`'s nil value by its [PyreonSchemaNils.nilValues] rule: a JSON `null` only for `"null"`, else `undefined`. */
fun pyreonSchemaNilValue(rule: String): Any? = if (rule == "null") null else PyreonUndefined

/**
 * An object literal whose values' nulls are `undefined` (`T | undefined`): those [keys] hold [PyreonUndefined] when
 * null (an object field reads it as an absent key, a `z.record` rejects it). A `null` the literal means stays (Swift's
 * twin takes the same key set).
 */
fun pyreonSchemaWithUndefined(value: Map<String, Any?>, keys: Set<String>): Map<String, Any?> {
    return value.mapValues { (k, v) -> if (v == null && k in keys) PyreonUndefined else v }
}

/**
 * An object literal with spreads (`{ ...a, f: v, ...b }`) as schema input: its [parts] (each spread's value and each
 * run of literal fields, already converted) merged in source order, a later key replacing an earlier one, as a JS
 * spread does. A part that is not a map (a null spread) adds nothing, as spreading `undefined` adds nothing.
 */
fun pyreonSchemaSpread(vararg parts: Any?): Map<String, Any?> {
    val out = LinkedHashMap<String, Any?>()
    for (part in parts) if (part is Map<*, *>) for ((k, v) in part) if (k is String) out[k] = v
    return out
}

/**
 * A literal's value whose type the compiler does not know (an `any` / untyped variable): a null is `undefined`
 * ([PyreonUndefined]: its kind is not proven, so an object field reads it as an absent key), as Swift's twin makes it
 * (there a nil arrives as a boxed optional). Any other value is unchanged.
 */
fun pyreonSchemaUntyped(value: Any?): Any? = value ?: PyreonUndefined

/**
 * [pyreonSchemaJson] for a typed value's JSON: a `null` object member is [PyreonTypedNil] (the serializer writes a
 * null property and a null map value alike; a record read treats both as its `null`), an array's `null` stays null.
 */
fun pyreonSchemaTypedJson(text: String): Any? {
    val reader = PyreonSchemaJsonReader(text, typedNils = true)
    return try {
        val v = reader.value()
        reader.skipWs()
        if (reader.atEnd()) v else null
    } catch (_: IllegalArgumentException) {
        null
    }
}

/**
 * Parse JSON text into plain values. A number that is integral and fits an
 * Int becomes an Int (JS has one number type, and the schema's `as? Int` must
 * accept `3.0` exactly as Swift's NSNumber bridging does); anything else is a
 * Double. Malformed input yields null — a schema rejects it, it never throws.
 */
fun pyreonSchemaJson(text: String): Any? {
    val reader = PyreonSchemaJsonReader(text)
    return try {
        val v = reader.value()
        reader.skipWs()
        if (reader.atEnd()) v else null
    } catch (_: IllegalArgumentException) {
        null
    }
}

class PyreonSchemaJsonReader(private val s: String, private val typedNils: Boolean = false) {
    private var i = 0

    fun atEnd(): Boolean = i >= s.length

    fun skipWs() {
        while (i < s.length && s[i].isWhitespace()) i++
    }

    fun value(): Any? {
        skipWs()
        require(i < s.length) { "unexpected end" }
        return when (s[i]) {
            '{' -> obj()
            '[' -> arr()
            '"' -> str()
            't' -> word("true", true)
            'f' -> word("false", false)
            'n' -> word("null", null)
            else -> num()
        }
    }

    private fun word(w: String, v: Any?): Any? {
        require(s.startsWith(w, i)) { "bad literal" }
        i += w.length
        return v
    }

    private fun obj(): Map<String, Any?> {
        val out = LinkedHashMap<String, Any?>()
        i++
        skipWs()
        if (i < s.length && s[i] == '}') { i++; return out }
        while (true) {
            skipWs()
            val k = str()
            skipWs()
            require(i < s.length && s[i] == ':') { "expected :" }
            i++
            val v = value()
            out[k] = if (typedNils && v == null) PyreonTypedNil else v
            skipWs()
            require(i < s.length) { "unexpected end" }
            if (s[i] == ',') { i++; continue }
            require(s[i] == '}') { "expected }" }
            i++
            return out
        }
    }

    private fun arr(): List<Any?> {
        val out = ArrayList<Any?>()
        i++
        skipWs()
        if (i < s.length && s[i] == ']') { i++; return out }
        while (true) {
            out.add(value())
            skipWs()
            require(i < s.length) { "unexpected end" }
            if (s[i] == ',') { i++; continue }
            require(s[i] == ']') { "expected ]" }
            i++
            return out
        }
    }

    private fun str(): String {
        require(i < s.length && s[i] == '"') { "expected string" }
        i++
        val b = StringBuilder()
        while (true) {
            require(i < s.length) { "unterminated string" }
            val c = s[i++]
            when (c) {
                '"' -> return b.toString()
                '\\' -> {
                    require(i < s.length) { "bad escape" }
                    when (val e = s[i++]) {
                        'n' -> b.append('\n')
                        't' -> b.append('\t')
                        'r' -> b.append('\r')
                        'b' -> b.append('\b')
                        'f' -> b.append('\u000C')
                        'u' -> {
                            require(i + 4 <= s.length) { "bad unicode escape" }
                            b.append(s.substring(i, i + 4).toInt(16).toChar())
                            i += 4
                        }
                        else -> b.append(e)
                    }
                }
                else -> b.append(c)
            }
        }
    }

    private fun num(): Any {
        val start = i
        while (i < s.length && (s[i].isDigit() || s[i] in "+-.eE")) i++
        val d = s.substring(start, i).toDoubleOrNull()
        require(d != null) { "bad number" }
        return if (d == Math.floor(d) && d >= Int.MIN_VALUE && d <= Int.MAX_VALUE) d.toInt() else d
    }
}
