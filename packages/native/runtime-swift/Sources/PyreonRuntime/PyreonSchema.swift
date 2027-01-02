// PyreonSchema — the types every PMTC-emitted schema struct shares.
//
// A file-scope `s.object({ … })` / `z.object({ … })` lowers to a struct whose
// `parse` throws `PyreonSchemaError` and whose `safeParseResult` returns a
// `PyreonParseResult`. These used to be emitted INTO each file that declared a
// schema, which is fine for one file and fatal for two: two schema-bearing
// modules in one Xcode target each declared `enum PyreonSchemaError`, and the
// target failed with `invalid redeclaration of 'PyreonSchemaError'`. Every
// per-file gate stayed green, because a per-file gate cannot see a
// cross-file collision. Declared once, here, they cannot collide.
//
// `public` because the runtime is its own module (`import PyreonRuntime`).

import Foundation

public enum PyreonSchemaError: Error, LocalizedError, CustomStringConvertible {
    /// The key is absent (or holds `undefined`) where the field requires a value. `nullable`: the field is
    /// `.nullable()`, which accepts a `null` and still requires the key, the most common surprise.
    case missing(field: String, expected: String, nullable: Bool = false)
    /// The key holds a value of the wrong type (a `null` included, for a field that accepts none).
    case wrongType(field: String, expected: String)
    case constraintViolation(field: String, rule: String)
    case unknown

    /// The failure of reading `field` from `input`: `missing` when there is no value at all, else `wrongType`.
    public static func failedRead(_ input: [String: Any], _ field: String, expected: String) -> PyreonSchemaError {
        let raw = input[field]
        return raw == nil || raw is PyreonUndefined ? .missing(field: field, expected: expected) : .wrongType(field: field, expected: expected)
    }

    /// The same text Kotlin's PyreonSchemaError carries as its message, so a caught Pet.parse(x) failure
    /// reads identically on both targets (e.message in the shared source).
    public var errorDescription: String? {
        switch self {
        case let .missing(field, expected, nullable):
            if nullable {
                return "Field '\(field)' is missing (expected \(expected) or null): .nullable() accepts null but still requires the key; use .nullish() to also accept it absent"
            }
            return "Field '\(field)' is missing (expected \(expected))"
        case let .wrongType(field, expected):
            return "Field '\(field)' has the wrong type (expected \(expected))"
        case let .constraintViolation(field, rule):
            return "Field '\(field)' violated constraint '\(rule)'"
        case .unknown:
            return "Schema validation failed"
        }
    }

    public var description: String { errorDescription ?? "Schema validation failed" }
}

// MARK: - Reading a field

/// A typed value's nil member, while it is converted. A struct holds `f?: T` (absent on the web) and `f: T | null`
/// (null on the web) alike as `T? = nil`, so its nil cannot say which it was: the conversion marks it with this, then
/// settles every one before the value reaches a schema (`pyreonSchemaSettled`). A nil whose key the emit PROVED `null`
/// from the TypeScript source (`PyreonSchemaNils.nulls`, `nilValues: "null"`) becomes a JSON `null`; every other one is
/// an absent key. No reader ever sees this.
public struct PyreonTypedNil {
    public init() {}
}

/// A value that was `undefined` on the web where its key is PRESENT: a `Record`'s value typed `T | undefined`, or an
/// object literal's `{ f: undefined }`. The web keeps the difference from a missing key, and so do the readers: an
/// object FIELD reads it as an absent key (`pyreonSchemaPresent`, `pyreonSchemaAbsent`), any other reader (a
/// `z.record` value) finds no value of its type and rejects it, as zod does.
public struct PyreonUndefined {
    public init() {}
}

/// Whether an object field's key is absent: missing, or holding `undefined` (`PyreonUndefined`).
public func pyreonSchemaAbsent(_ input: [String: Any], _ key: String) -> Bool {
    guard let raw = input[key] else { return true }
    return raw is PyreonUndefined
}

/// The value an optional field holds, or nil when it holds none: an absent key (or one holding `undefined`) and, when
/// the field accepts one, a JSON `null` (`NSNull`). A `null` the field does not accept is returned and fails the type
/// check.
public func pyreonSchemaPresent(_ input: [String: Any], _ key: String, acceptsNull: Bool) -> Any? {
    guard let raw = input[key], !(raw is PyreonUndefined) else { return nil }
    return acceptsNull && raw is NSNull ? nil : raw
}

/// Whether a record value is a JSON `null`.
public func pyreonSchemaIsNull(_ value: Any) -> Bool {
    value is NSNull
}

/// The whole input of a parse, which the web reads as a value of its own: `undefined` / `null` is not an object, so a
/// schema of an object rejects it (with no field in the path), as zod does. A nil here never reaches the schema as an
/// empty dictionary, which a schema with no required field would accept.
public func pyreonSchemaObject(_ input: [String: Any]?) throws -> [String: Any] {
    guard let input else { throw PyreonSchemaError.wrongType(field: "", expected: "object") }
    return input
}

/// The web-faithful `{ success, data }` result of `Schema.safeParse(x)`.
/// Swift's `Result` carries no `.success` Bool, so a validated schema also
/// exposes `safeParseResult` returning this shape.
public struct PyreonParseResult<T> {
    public let success: Bool
    public let data: T?

    public init(success: Bool, data: T?) {
        self.success = success
        self.data = data
    }
}

// MARK: - The libraries' own result shapes
//
// Each schema library's `parse` has its OWN web result shape, and the native
// emit reproduces it rather than borrowing zod's:
//
//   @pyreon/validate    `s.object(…).parse(x)` and `.safeParse(x)` (the same
//                       method) → `{ ok, value } | { ok: false, issues }`,
//                       `issues[i].path` an ARRAY of keys. Never throws.
//   @pyreon/validation  `zodSchema(…).parse(x)` (the adapter has no
//                       `safeParse`) → the same, but `issues[i].path` is a
//                       DOT-STRING. Never throws.
//
// `value` is implicitly unwrapped: the shared source reads it only after
// narrowing on `ok` (TypeScript rejects `r.value` otherwise), so `r.value.name`
// must compile as written. A native parse stops at the first failing field, so
// `issues` holds at most one entry where the web may report several.

/// One `@pyreon/validate` issue: the message and the key path (`["address", "city"]`).
public struct PyreonValidateIssue: Codable, Equatable {
    public let message: String
    public let path: [String]
    public init(message: String, path: [String]) {
        self.message = message
        self.path = path
    }
}

/// `@pyreon/validate`'s `{ ok, value } | { ok: false, issues }`.
public struct PyreonValidateResult<T> {
    public let ok: Bool
    public let value: T!
    public let issues: [PyreonValidateIssue]
    public init(ok: Bool, value: T?, issues: [PyreonValidateIssue]) {
        self.ok = ok
        self.value = value
        self.issues = issues
    }
}

/// One `@pyreon/validation` adapter issue: the message and a dot-separated path (`"address.city"`).
public struct PyreonValidationIssue: Codable, Equatable {
    public let path: String
    public let message: String
    public init(path: String, message: String) {
        self.path = path
        self.message = message
    }
}

/// A `@pyreon/validation` adapter's `parse` result: `{ ok, value } | { ok: false, issues }`.
public struct PyreonValidationResult<T> {
    public let ok: Bool
    public let value: T!
    public let issues: [PyreonValidationIssue]
    public init(ok: Bool, value: T?, issues: [PyreonValidationIssue]) {
        self.ok = ok
        self.value = value
        self.issues = issues
    }
}

/// The failing field of a native schema error (`""` when it names none).
func pyreonIssueField(_ e: Error) -> String {
    switch e as? PyreonSchemaError {
    case let .missing(field, _, _)?: return field
    case let .wrongType(field, _)?: return field
    case let .constraintViolation(field, _)?: return field
    default: return ""
    }
}

func pyreonIssueMessage(_ e: Error) -> String {
    (e as? LocalizedError)?.errorDescription ?? String(describing: e)
}

/// Run a native schema `parse` and report it as `@pyreon/validate` does: never throwing.
public func pyreonValidateResult<T>(_ parse: () throws -> T) -> PyreonValidateResult<T> {
    do {
        return PyreonValidateResult(ok: true, value: try parse(), issues: [])
    } catch {
        let field = pyreonIssueField(error)
        let path = field.isEmpty ? [] : field.split(separator: ".").map(String.init)
        return PyreonValidateResult(ok: false, value: nil, issues: [PyreonValidateIssue(message: pyreonIssueMessage(error), path: path)])
    }
}

/// Run a native schema `parse` and report it as a `@pyreon/validation` adapter's `parse` does: never throwing.
public func pyreonValidationResult<T>(_ parse: () throws -> T) -> PyreonValidationResult<T> {
    do {
        return PyreonValidationResult(ok: true, value: try parse(), issues: [])
    } catch {
        return PyreonValidationResult(ok: false, value: nil, issues: [PyreonValidationIssue(path: pyreonIssueField(error), message: pyreonIssueMessage(error))])
    }
}

// MARK: - Typed values as schema input
//
// An emitted schema's `parse` reads a `[String: Any]` — the shape an object
// LITERAL lowers to. `Pet.safeParse(pet())`, where `pet` holds a typed struct,
// has to reach the same shape, so the struct goes through its own Codable
// encoding (`PyreonSchemaEncoder`, below) into plain values. Going through
// `encode(to:)` is deliberate: it applies the struct's REAL coding (keys,
// nested structs, custom encodings) rather than a second, hand-rolled reading
// of it that could disagree.
//
// The encoder below marks a nil member as `PyreonTypedNil` (`JSONEncoder` drops
// it, and then the emit's `nulls` rule could not find it), and the conversion
// settles every mark before the value reaches a schema: the rule for each nil
// is ONE, on both targets — a nil the emit proved `null` from the TypeScript
// source is a JSON `null`, and every other nil is an absent key.

/// A typed value as the `[String: Any]` an emitted schema's `parse` reads, every nil member an absent key (there are
/// no rules: see `pyreonSchemaSettled`). A value that does not encode to an object yields `[:]`, which every schema
/// with a required field rejects — an invalid result, never a crash.
public func pyreonSchemaInput<T: Encodable>(_ value: T) -> [String: Any] {
    pyreonSchemaValue(value) as? [String: Any] ?? [:]
}

/// Already a dictionary (a literal lowered elsewhere): passed through.
public func pyreonSchemaInput(_ value: [String: Any]) -> [String: Any] {
    value
}

/// What the TypeScript type of each property of a typed value says its nil is, as the emit read it: `nulls` keys
/// (`f: T | null`) are a JSON `null`, `absent` keys (`f?: T`) are left out, `nested` applies the same to a
/// struct-valued property (or to every element of a list of structs), and `each` to every value of a `Record` (a
/// map is a dictionary too, so the emit says which rules are a map's). `nilValues` says what a `Record`'s nil VALUE
/// is: `"null"` a JSON `null` (`Record<string, T | null>`), anything else a `PyreonUndefined` (an object field reads it
/// as an absent key, a `z.record` rejects it). A nil no rule names (a property typed both, `f?: T | null`, or one of a
/// value whose type the emit did not know) is an absent key (`pyreonSchemaSettled`). A class: `each` holds one of its
/// own kind.
public final class PyreonSchemaNils {
    public let absent: Set<String>
    public let nulls: Set<String>
    public let nested: [String: PyreonSchemaNils]
    public let each: PyreonSchemaNils?
    public let nilValues: String?

    public init(absent: Set<String> = [], nulls: Set<String> = [], nested: [String: PyreonSchemaNils] = [:], each: PyreonSchemaNils? = nil, nilValues: String? = nil) {
        self.absent = absent
        self.nulls = nulls
        self.nested = nested
        self.each = each
        self.nilValues = nilValues
    }

    /// `value` (a converted typed value) with each nil property resolved.
    public func apply(_ value: Any) -> Any {
        if let list = value as? [Any] { return list.map(apply) }
        guard var object = value as? [String: Any] else { return value }
        if let each { object = object.mapValues(each.apply) }
        if let nilValues {
            for (key, v) in object where v is NSNull || v is PyreonTypedNil {
                object[key] = pyreonSchemaNilValue(nilValues)
            }
        }
        for key in absent where object[key] is PyreonTypedNil { object.removeValue(forKey: key) }
        for key in nulls where object[key] is PyreonTypedNil { object[key] = NSNull() }
        for (key, rules) in nested {
            if let inner = object[key] { object[key] = rules.apply(inner) }
        }
        return object
    }
}

/// A `Record`'s nil value by its `PyreonSchemaNils.nilValues` rule: a JSON `null` only for `"null"`, else `undefined`.
public func pyreonSchemaNilValue(_ rule: String) -> Any {
    rule == "null" ? NSNull() : PyreonUndefined()
}

/// A typed value as schema input, its nil properties resolved by what their TypeScript types say (`nils`).
public func pyreonSchemaInput<T: Encodable>(_ value: T, nils: PyreonSchemaNils) -> [String: Any] {
    pyreonSchemaSettled(nils.apply(pyreonSchemaEncoded(value))) as? [String: Any] ?? [:]
}

/// A typed value nested in a literal, its nil properties resolved by what their TypeScript types say (`nils`).
public func pyreonSchemaValue<T: Encodable>(_ value: T, nils: PyreonSchemaNils) -> Any {
    pyreonSchemaSettled(nils.apply(pyreonSchemaEncoded(value)))
}

/// A converted value with every nil member no rule settled read as an ABSENT key (removed), at any depth: a nil whose
/// kind the emit did not prove is `undefined`, never a wildcard a `.nullable()` field would also accept.
public func pyreonSchemaSettled(_ value: Any) -> Any {
    if let list = value as? [Any] { return list.map(pyreonSchemaSettled) }
    guard let object = value as? [String: Any] else { return value }
    var out: [String: Any] = [:]
    for (key, v) in object where !(v is PyreonTypedNil) { out[key] = pyreonSchemaSettled(v) }
    return out
}

/// An object literal whose values' nils are `undefined` (`T | undefined`): those `keys` hold a `PyreonUndefined` when
/// nil (an object field reads it as an absent key, a `z.record` rejects it). Any other nil entry (a `null` the literal
/// means) is a JSON `null` (`NSNull`), as in Kotlin's twin.
public func pyreonSchemaWithUndefined(_ object: [String: Any?], _ keys: Set<String>) -> [String: Any] {
    var out: [String: Any] = [:]
    for (key, value) in object {
        if let value { out[key] = value } else { out[key] = keys.contains(key) ? PyreonUndefined() : NSNull() }
    }
    return out
}

/// An object literal with spreads (`{ ...a, f: v, ...b }`) as schema input: its parts (each spread's value and each
/// run of literal fields, already converted) merged in source order, a later key replacing an earlier one, as a JS
/// spread does. A part that is not an object (a nil spread) adds nothing, as spreading `undefined` adds nothing.
public func pyreonSchemaSpread(_ parts: [Any]) -> [String: Any] {
    var out: [String: Any] = [:]
    for part in parts {
        guard let object = part as? [String: Any] else { continue }
        for (key, value) in object { out[key] = value }
    }
    return out
}

/// A literal's value whose type the compiler does not know (an `any` / untyped variable). A nil reaches here as nil, or as
/// an `Optional<T>.none` in an `Any` box, which no schema field reads as `null` or as absent: it is unwrapped, and a nil is
/// `undefined` (`PyreonUndefined`: its kind is not proven, so an object field reads it as an absent key), as Kotlin's
/// `pyreonSchemaUntyped` makes it. A JSON `null` (`NSNull`) and any other value are unchanged.
public func pyreonSchemaUntyped(_ value: Any?) -> Any {
    pyreonSchemaOptional(value) ?? PyreonUndefined()
}

/// A value whose type the compiler does not know, as an optional: nil when it is nil or a boxed nil (`Optional<T>.none` in an
/// `Any`), else the value unwrapped. What `a ?? b` reads its untyped `a` through.
public func pyreonSchemaOptional(_ value: Any?) -> Any? {
    guard let value else { return nil }
    let mirror = Mirror(reflecting: value)
    guard mirror.displayStyle == .optional else { return value }
    return mirror.children.first.flatMap { pyreonSchemaOptional($0.value) }
}

/// A typed value as the plain value (`String`, `NSNumber`, `Bool`, `[Any]`, `[String: Any]`, `NSNull`) a schema reads
/// for a field, every nil member an absent key (there are no rules: see `pyreonSchemaSettled`). A nil element of an
/// array, or a nil passed on its own, is a JSON `null`.
public func pyreonSchemaValue<T: Encodable>(_ value: T) -> Any {
    pyreonSchemaSettled(pyreonSchemaEncoded(value))
}

/// A typed value encoded, its nil members still marked (`PyreonTypedNil`) for the emit's rules to settle.
func pyreonSchemaEncoded<T: Encodable>(_ value: T) -> Any {
    let encoder = PyreonSchemaEncoder(codingPath: [], slot: PyreonSchemaSlot())
    guard (try? value.encode(to: encoder)) != nil else { return NSNull() }
    return pyreonSchemaNormalize(encoder.slot.resolved())
}

/// Where one encoded value lands. A container writes into its slot's storage
/// after the slot is placed in its parent, so the tree is built by reference
/// and resolved into plain values once encoding is done.
final class PyreonSchemaSlot {
    var value: Any?

    func resolved() -> Any {
        PyreonSchemaSlot.resolve(value ?? [String: Any]())
    }

    static func resolve(_ node: Any) -> Any {
        switch node {
        case let slot as PyreonSchemaSlot: return slot.resolved()
        case let object as PyreonSchemaObject: return object.entries.mapValues(resolve)
        case let array as PyreonSchemaArray: return array.items.map(resolve)
        default: return node
        }
    }
}

final class PyreonSchemaObject {
    var entries: [String: Any] = [:]
}

final class PyreonSchemaArray {
    var items: [Any] = []
}

/// A leaf as the plain value JSONSerialization would hand back for it: numbers
/// as `NSNumber` (whose bridging — `as? Int` fails for 3.5, succeeds for 3 —
/// matches a JS number's), the Foundation types the way `JSONEncoder` writes
/// them by default, everything else through its own `encode(to:)`.
func pyreonSchemaEncodeValue<T: Encodable>(_ value: T, _ codingPath: [CodingKey]) throws -> Any {
    switch value {
    case let v as String: return v
    case let v as Bool: return v
    case let v as Int: return NSNumber(value: v)
    case let v as Double: return NSNumber(value: v)
    // Every other number too: each one's own `encode(to:)` writes it back through a single-value container, which
    // lands here again, so a type left to the default branch would recurse.
    case let v as Float: return NSNumber(value: v)
    case let v as Int8: return NSNumber(value: v)
    case let v as Int16: return NSNumber(value: v)
    case let v as Int32: return NSNumber(value: v)
    case let v as Int64: return NSNumber(value: v)
    case let v as UInt: return NSNumber(value: v)
    case let v as UInt8: return NSNumber(value: v)
    case let v as UInt16: return NSNumber(value: v)
    case let v as UInt32: return NSNumber(value: v)
    case let v as UInt64: return NSNumber(value: v)
    case let v as URL: return v.absoluteString
    case let v as Data: return v.base64EncodedString()
    case let v as Decimal: return NSDecimalNumber(decimal: v)
    default:
        let nested = PyreonSchemaEncoder(codingPath: codingPath, slot: PyreonSchemaSlot())
        try value.encode(to: nested)
        return nested.slot
    }
}

struct PyreonSchemaEncoder: Encoder {
    let codingPath: [CodingKey]
    let slot: PyreonSchemaSlot
    var userInfo: [CodingUserInfoKey: Any] { [:] }

    func container<Key: CodingKey>(keyedBy type: Key.Type) -> KeyedEncodingContainer<Key> {
        let object = slot.value as? PyreonSchemaObject ?? PyreonSchemaObject()
        slot.value = object
        return KeyedEncodingContainer(PyreonSchemaKeyed<Key>(codingPath: codingPath, object: object))
    }

    func unkeyedContainer() -> UnkeyedEncodingContainer {
        let array = slot.value as? PyreonSchemaArray ?? PyreonSchemaArray()
        slot.value = array
        return PyreonSchemaUnkeyed(codingPath: codingPath, array: array)
    }

    func singleValueContainer() -> SingleValueEncodingContainer {
        PyreonSchemaSingle(codingPath: codingPath, slot: slot)
    }
}

/// A struct's synthesized `encode(to:)` writes an optional property through
/// `encodeIfPresent`, whose default skips a nil. Every overload is implemented
/// here so a nil PROPERTY is written, as `PyreonTypedNil`. So is every other nil
/// MEMBER (a `Record`'s nil value, which `Optional.encode(to:)` writes as a
/// single nil): Kotlin's reader cannot tell the two apart, and neither may this,
/// or a nil no rule settles would differ between the targets.
struct PyreonSchemaKeyed<Key: CodingKey>: KeyedEncodingContainerProtocol {
    let codingPath: [CodingKey]
    let object: PyreonSchemaObject

    mutating func encodeNil(forKey key: Key) throws { typedNil(key) }
    mutating func encode<T: Encodable>(_ value: T, forKey key: Key) throws {
        let encoded = try pyreonSchemaEncodeValue(value, codingPath + [key])
        object.entries[key.stringValue] = (encoded as? PyreonSchemaSlot)?.value is NSNull ? PyreonTypedNil() : encoded
    }
    mutating func encode(_ value: Bool, forKey key: Key) throws { object.entries[key.stringValue] = value }
    mutating func encode(_ value: String, forKey key: Key) throws { object.entries[key.stringValue] = value }
    mutating func encode(_ value: Double, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: Float, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: Int, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: Int8, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: Int16, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: Int32, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: Int64, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: UInt, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: UInt8, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: UInt16, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: UInt32, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }
    mutating func encode(_ value: UInt64, forKey key: Key) throws { object.entries[key.stringValue] = NSNumber(value: value) }

    private mutating func typedNil(_ key: Key) { object.entries[key.stringValue] = PyreonTypedNil() }
    mutating func encodeIfPresent<T: Encodable>(_ value: T?, forKey key: Key) throws {
        if let value { try encode(value, forKey: key) } else { typedNil(key) }
    }
    mutating func encodeIfPresent(_ value: Bool?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: String?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: Double?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: Float?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: Int?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: Int8?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: Int16?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: Int32?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: Int64?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: UInt?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: UInt8?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: UInt16?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: UInt32?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }
    mutating func encodeIfPresent(_ value: UInt64?, forKey key: Key) throws { if let value { try encode(value, forKey: key) } else { typedNil(key) } }

    mutating func nestedContainer<NestedKey: CodingKey>(keyedBy keyType: NestedKey.Type, forKey key: Key) -> KeyedEncodingContainer<NestedKey> {
        let nested = PyreonSchemaObject()
        object.entries[key.stringValue] = nested
        return KeyedEncodingContainer(PyreonSchemaKeyed<NestedKey>(codingPath: codingPath + [key], object: nested))
    }
    mutating func nestedUnkeyedContainer(forKey key: Key) -> UnkeyedEncodingContainer {
        let nested = PyreonSchemaArray()
        object.entries[key.stringValue] = nested
        return PyreonSchemaUnkeyed(codingPath: codingPath + [key], array: nested)
    }
    mutating func superEncoder() -> Encoder { superEncoder(forKey: Key(stringValue: "super")!) }
    mutating func superEncoder(forKey key: Key) -> Encoder {
        let slot = PyreonSchemaSlot()
        object.entries[key.stringValue] = slot
        return PyreonSchemaEncoder(codingPath: codingPath + [key], slot: slot)
    }
}

/// An array element's position in a coding path. (Prefixed: the runtime's type names are reserved in user code.)
struct PyreonSchemaIndexKey: CodingKey {
    let intValue: Int?
    var stringValue: String { String(intValue ?? 0) }
    init(_ i: Int) { intValue = i }
    init?(stringValue: String) { nil }
    init?(intValue: Int) { self.intValue = intValue }
}

/// An array's elements: a nil element is a JSON `null` (it is not a property).
struct PyreonSchemaUnkeyed: UnkeyedEncodingContainer {
    let codingPath: [CodingKey]
    let array: PyreonSchemaArray
    var count: Int { array.items.count }

    private var next: [CodingKey] { codingPath + [PyreonSchemaIndexKey(array.items.count)] }

    mutating func encodeNil() throws { array.items.append(NSNull()) }
    mutating func encode<T: Encodable>(_ value: T) throws { array.items.append(try pyreonSchemaEncodeValue(value, next)) }
    mutating func nestedContainer<NestedKey: CodingKey>(keyedBy keyType: NestedKey.Type) -> KeyedEncodingContainer<NestedKey> {
        let nested = PyreonSchemaObject()
        let path = next
        array.items.append(nested)
        return KeyedEncodingContainer(PyreonSchemaKeyed<NestedKey>(codingPath: path, object: nested))
    }
    mutating func nestedUnkeyedContainer() -> UnkeyedEncodingContainer {
        let nested = PyreonSchemaArray()
        let path = next
        array.items.append(nested)
        return PyreonSchemaUnkeyed(codingPath: path, array: nested)
    }
    mutating func superEncoder() -> Encoder {
        let slot = PyreonSchemaSlot()
        let path = next
        array.items.append(slot)
        return PyreonSchemaEncoder(codingPath: path, slot: slot)
    }
}

/// A single value: a nil is a JSON `null` (`Optional.encode(to:)` writes one here).
struct PyreonSchemaSingle: SingleValueEncodingContainer {
    let codingPath: [CodingKey]
    let slot: PyreonSchemaSlot

    mutating func encodeNil() throws { slot.value = NSNull() }
    mutating func encode<T: Encodable>(_ value: T) throws { slot.value = try pyreonSchemaEncodeValue(value, codingPath) }
}

/// JSONSerialization hands booleans back as `NSNumber`, which would satisfy a
/// schema's `as? Int` for a Bool field and its `as? Bool` for a 0/1 number.
/// Booleans become Swift `Bool`; numbers stay `NSNumber`, whose bridging
/// (`as? Int` fails for 3.5, succeeds for 3) matches a JS number's.
func pyreonSchemaNormalize(_ value: Any) -> Any {
    switch value {
    case let n as NSNumber where CFGetTypeID(n) == CFBooleanGetTypeID():
        return n.boolValue
    case let a as [Any]:
        return a.map(pyreonSchemaNormalize)
    case let d as [String: Any]:
        return d.mapValues(pyreonSchemaNormalize)
    default:
        return value
    }
}
