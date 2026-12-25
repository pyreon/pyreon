// Pyreon JSX reactive transform — Rust implementation via oxc-parser.
// Produces identical output to the JS version in `../src/jsx.ts`.
#![allow(dead_code, unused_imports)]

use napi_derive::napi;

mod built_here;
mod built_in_calls;
mod plain;
mod read_once;
mod shown_in_html;
mod sourcemap;
mod taken_values;
use oxc_allocator::Allocator;
use oxc_ast::ast::*;
use oxc_ast_visit::Visit;
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};
use rustc_hash::{FxHashMap, FxHashSet};
use built_here::{is_known_element, Elements};
use shown_in_html::{is_shown_in_html, ShownInHtml};
use taken_values::{take_as, taken_values, Part, TakeAs, TakenValues};

#[napi(object)]
pub struct CompilerWarning {
    pub message: String,
    pub line: u32,
    pub column: u32,
    pub code: String,
}

/// Resolved emission data for ONE collapsible rocketstyle call site — the
/// Rust mirror of the JS `collapseRocketstyle.sites` value (jsx.ts). The
/// Vite plugin's nested-SSR resolver produces these; the compiler looks
/// them up by the canonical FNV key. napi maps the camelCase JS fields
/// (`templateHtml` / `lightClass` / `darkClass` / `ruleKey`) onto these
/// snake_case fields.
#[napi(object)]
pub struct CollapseSite {
    pub template_html: String,
    pub light_class: String,
    pub dark_class: String,
    pub rules: Vec<String>,
    pub rule_key: String,
}

/// The context a collapsed site reads the mode from. Mirrors
/// `collapseRocketstyle.modeContext` (`{ name, source }`).
#[napi(object)]
pub struct CollapseModeContext {
    pub name: String,
    pub source: String,
}

/// Rocketstyle-collapse config threaded across the napi boundary — the Rust
/// mirror of the JS `TransformOptions.collapseRocketstyle`. The JS side's
/// `candidates: Set` / `sites: Map` are passed as a plain `string[]` /
/// `Record<string, CollapseSite>` (napi has no Set/Map mapping), which the
/// caller converts. Absent ⇒ collapse is off (the normal mount is kept).
#[napi(object)]
pub struct CollapseConfig {
    pub candidates: Vec<String>,
    pub sites: std::collections::HashMap<String, CollapseSite>,
    pub mode_context: CollapseModeContext,
    pub runtime_dom_source: Option<String>,
    pub styler_source: Option<String>,
}

/// Reactivity-lens span — the Rust mirror of `ReactivitySpan` in
/// `src/jsx.ts`. Each is a faithful RECORD of a codegen decision the
/// compiler already made (never an approximation). Populated ONLY when
/// `transform_jsx`'s `reactivity_lens` arg is `Some(true)`; the emitted
/// `code` is byte-identical whether or not this is collected. napi-rs
/// maps the snake_case fields to camelCase (`endLine` / `endColumn` /
/// the parent `reactivityLens`) so the JS shape matches `src/jsx.ts`
/// exactly.
#[napi(object)]
pub struct ReactivitySpan {
    pub start: u32,
    pub end: u32,
    pub line: u32,
    pub column: u32,
    pub end_line: u32,
    pub end_column: u32,
    pub kind: String,
    pub detail: String,
}

#[napi(object)]
pub struct TransformResult {
    pub code: String,
    pub uses_templates: Option<bool>,
    pub warnings: Vec<CompilerWarning>,
    pub reactivity_lens: Option<Vec<ReactivitySpan>>,
    /// V3 `mappings` for the transform, byte-identical to the JS backend's
    /// magic-string `generateMap({ hires: 'boundary' })`. `None` exactly when the JS
    /// backend returns no map (nothing was transformed). The JS wrapper builds
    /// the full map object around it (`sources`, `sourcesContent`, …).
    pub map_mappings: Option<String>,
}

// ─── Constants ────────────────────────────────────────────────────────────────

fn is_event_handler(name: &str) -> bool {
    name.len() > 2
        && name.starts_with("on")
        && name
            .as_bytes()
            .get(2)
            .map_or(false, |b| b.is_ascii_uppercase())
}

fn is_delegated_event(name: &str) -> bool {
    matches!(
        name,
        "click"
            | "dblclick"
            | "contextmenu"
            | "focusin"
            | "focusout"
            | "input"
            | "change"
            | "keydown"
            | "keyup"
            | "mousedown"
            | "mouseup"
            | "mousemove"
            | "mouseover"
            | "mouseout"
            | "pointerdown"
            | "pointerup"
            | "pointermove"
            | "pointerover"
            | "pointerout"
            | "touchstart"
            | "touchend"
            | "touchmove"
            | "submit"
    )
}

/// Raw-text elements — the parser never decodes character references inside
/// them. Mirrors JS `RAW_TEXT_ELEMENTS`.
fn is_raw_text_element(tag: &str) -> bool {
    matches!(
        tag,
        "script" | "style" | "xmp" | "noembed" | "noframes" | "plaintext" | "noscript"
    )
}

/// Elements that hold text and no element, in every namespace: the parser reads
/// a comment in the HTML ones as text. Mirrors JS `TEXT_ONLY_ELEMENTS`.
fn is_text_only_element(tag: &str) -> bool {
    matches!(tag, "title" | "textarea")
}

/// Every SVG element name (case-sensitive) that is NOT also an HTML element
/// name. A template rooted at one carries `_tpl` flag 2, so the runtime parses
/// it inside an `<svg>` wrapper. Mirrors JS `SVG_ROOT_TAGS` — see its doc
/// comment for why the list must be complete and why `a`/`script`/`style`/
/// `title`/`font` are left out.
fn is_svg_root_tag(tag: &str) -> bool {
    matches!(
        tag,
        "altGlyph" | "altGlyphDef" | "altGlyphItem" | "animate" | "animateColor" | "animateMotion"
            | "animateTransform" | "circle" | "clipPath" | "color-profile" | "cursor" | "defs"
            | "desc" | "discard" | "ellipse" | "feBlend" | "feColorMatrix" | "feComponentTransfer"
            | "feComposite" | "feConvolveMatrix" | "feDiffuseLighting" | "feDisplacementMap"
            | "feDistantLight" | "feDropShadow" | "feFlood" | "feFuncA" | "feFuncB" | "feFuncG"
            | "feFuncR" | "feGaussianBlur" | "feImage" | "feMerge" | "feMergeNode"
            | "feMorphology" | "feOffset" | "fePointLight" | "feSpecularLighting"
            | "feSpotLight" | "feTile" | "feTurbulence" | "filter" | "font-face"
            | "font-face-format" | "font-face-name" | "font-face-src" | "font-face-uri"
            | "foreignObject" | "g" | "glyph" | "glyphRef" | "hkern" | "image" | "line"
            | "linearGradient" | "marker" | "mask" | "metadata" | "missing-glyph" | "mpath"
            | "path" | "pattern" | "polygon" | "polyline" | "radialGradient" | "rect" | "set"
            | "stop" | "switch" | "symbol" | "text" | "textPath" | "tref" | "tspan" | "use"
            | "view" | "vkern"
    )
}

/// Every MathML presentation element name plus the semantics/annotation
/// elements. A template rooted at one carries `_tpl` flag 4, so the runtime
/// parses it inside a `<math>` wrapper (#5279). Mirrors JS `MATHML_ROOT_TAGS` —
/// see its doc comment for what is in it and why content MathML is not.
fn is_mathml_root_tag(tag: &str) -> bool {
    matches!(
        tag,
        "annotation" | "annotation-xml" | "maction" | "maligngroup" | "malignmark" | "menclose"
            | "merror" | "mfenced" | "mfrac" | "mglyph" | "mi" | "mlabeledtr" | "mlongdiv"
            | "mmultiscripts" | "mn" | "mo" | "mover" | "mpadded" | "mphantom" | "mprescripts"
            | "mroot" | "mrow" | "ms" | "mscarries" | "mscarry" | "msgroup" | "msline" | "mspace"
            | "msqrt" | "msrow" | "mstack" | "mstyle" | "msub" | "msubsup" | "msup" | "mtable"
            | "mtd" | "mtext" | "mtr" | "munder" | "munderover" | "none" | "semantics"
    )
}

/// The foreign-root bit of a template rooted at `tag`: 2 parses it inside an
/// `<svg>` wrapper, 4 inside a `<math>` wrapper, 0 as HTML. Mirrors JS
/// `foreignRootFlag`.
fn foreign_root_flag(tag: &str) -> u32 {
    if is_svg_root_tag(tag) {
        2
    } else if is_mathml_root_tag(tag) {
        4
    } else {
        0
    }
}

/// The HTML elements that end foreign content (the parser's "breakout" start
/// tags; `font` whatever its attributes). Under an SVG or MathML element that
/// is not an integration point the parser moves them out of the `<svg>` /
/// `<math>` wrapper, where `_tpl` drops them. Mirrors JS `BREAKOUT_TAGS`.
fn is_breakout_tag(tag: &str) -> bool {
    matches!(
        tag,
        "b" | "big" | "blockquote" | "body" | "br" | "center" | "code" | "dd" | "div" | "dl"
            | "dt" | "em" | "embed" | "font" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "head"
            | "hr" | "i" | "img" | "li" | "listing" | "menu" | "meta" | "nobr" | "ol" | "p"
            | "pre" | "ruby" | "s" | "small" | "span" | "strong" | "strike" | "sub" | "sup"
            | "table" | "tt" | "u" | "ul" | "var"
    )
}

#[derive(PartialEq, Clone, Copy)]
enum AnnotationEncoding {
    Html,
    Foreign,
    Dynamic,
}

/// How an `<annotation-xml>`'s `encoding` makes the parser treat its children.
/// Mirrors JS `annotationEncoding`.
fn annotation_encoding(el: &JSXElement) -> AnnotationEncoding {
    let mut kind = AnnotationEncoding::Foreign;
    for attr in &el.opening_element.attributes {
        match attr {
            JSXAttributeItem::SpreadAttribute(_) => return AnnotationEncoding::Dynamic,
            JSXAttributeItem::Attribute(a) => {
                if jsx_attr_name(&a.name) != "encoding" {
                    continue;
                }
                kind = match &a.value {
                    None => AnnotationEncoding::Foreign,
                    Some(JSXAttributeValue::StringLiteral(s)) => {
                        let enc = js_text(s.value).to_lowercase();
                        if enc == "text/html" || enc == "application/xhtml+xml" {
                            AnnotationEncoding::Html
                        } else {
                            AnnotationEncoding::Foreign
                        }
                    }
                    Some(_) => AnnotationEncoding::Dynamic,
                };
            }
        }
    }
    kind
}

/// Does any child element (through fragments) have a lowercase tag `pred`
/// accepts? Mirrors JS `childElementTags(...).some(pred)`.
fn any_child_tag(children: &[JSXChild], pred: &dyn Fn(&str) -> bool) -> bool {
    children.iter().any(|child| match child {
        JSXChild::Fragment(f) => any_child_tag(&f.children, pred),
        JSXChild::Element(el) => {
            let t = jsx_tag_name(el);
            !t.is_empty() && is_lower_case(t) && pred(t)
        }
        _ => false,
    })
}

/// The names HTML and SVG share (#5285). Mirrors JS `SHARED_TAGS`.
fn is_shared_tag(tag: &str) -> bool {
    matches!(tag, "a" | "font" | "script" | "style" | "title")
}

/// Are this element's CHILDREN parsed as SVG/MathML content? Mirrors JS
/// `childrenForeign` — see its doc comment.
fn children_foreign(el: &JSXElement, tag: &str, foreign: bool) -> bool {
    if tag == "foreignObject" || matches!(tag, "mi" | "mo" | "mn" | "ms" | "mtext") {
        return false;
    }
    if tag == "annotation-xml" {
        return annotation_encoding(el) != AnnotationEncoding::Html;
    }
    if tag == "svg" || tag == "math" || is_svg_root_tag(tag) || is_mathml_root_tag(tag) {
        return true;
    }
    foreign
}

/// Would parsing this element's template string put one of its children
/// somewhere else than `h()` does? `foreign` is `children_foreign`. Mirrors JS
/// `foreignChildrenBreakOut` — see its doc comment.
fn foreign_children_break_out(el: &JSXElement, tag: &str, foreign: bool) -> bool {
    if !foreign {
        return false;
    }
    let dynamic = tag == "annotation-xml" && annotation_encoding(el) == AnnotationEncoding::Dynamic;
    any_child_tag(&el.children, &|t| is_breakout_tag(t) || (dynamic && t != "svg"))
}

/// `_tpl` flag for a shared-tag root (#5285): built in the namespace of the
/// parent it is inserted into. Mirrors JS `TPL_PLACED`.
const TPL_PLACED: u32 = 64;

/// `_tpl` flag: a shared-tag root that is HTML. Mirrors JS `TPL_SHOWN_IN_HTML`.
const TPL_SHOWN_IN_HTML: u32 = 128;

/// The last arguments of an `__rsCollapse*` call (no binder, then the flags)
/// when the root of the baked HTML is a shared tag. Mirrors JS `collapseFlag`.
fn collapse_flag(html: &str) -> String {
    let mut tags = html.split('<').skip(1).filter_map(|rest| {
        let end = rest.find(|c: char| !c.is_ascii_alphanumeric() && c != '-').unwrap_or(rest.len());
        rest.starts_with(|c: char| c.is_ascii_alphabetic()).then(|| &rest[..end])
    });
    match tags.next() {
        Some(root) if is_shared_tag(root) && !tags.any(is_breakout_tag) => format!(", null, {}", TPL_PLACED),
        _ => String::new(),
    }
}

/// The namespace bits of a template rooted at `el`. A shared tag is placed by
/// its parent, unless its content breaks out of foreign content: the count,
/// taken as if the root were in SVG content, refuses exactly that, and the
/// template is HTML. Mirrors JS `rootFlag`.
fn root_flag(el: &JSXElement, ctx: &mut Ctx) -> u32 {
    let tag = jsx_tag_name(el);
    if !is_shared_tag(tag) {
        return foreign_root_flag(tag);
    }
    if template_element_count(el, true, ctx.templatize_component_children, true, Some(ctx)) < 0 {
        0
    } else {
        TPL_PLACED
    }
}

/// `<input>`, `<textarea>`, `<select>`: their `value` goes through the runtime
/// `_setValue`. Mirrors jsx.ts `isValueControlTag`.
fn is_value_control_tag(tag: &str) -> bool {
    tag == "input" || tag == "textarea" || tag == "select"
}

fn is_void_element(tag: &str) -> bool {
    matches!(
        tag,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

/// The QUALIFIED name of a JSX attribute — the ONE reader for the whole emitter.
///
/// `xlink:href` parses as `JSXAttributeName::NamespacedName`, and every reader
/// here used to be spelled `JSXAttributeName::Identifier(id) => …, _ => return`.
/// The qualified name therefore reached NONE of them and this backend DROPPED
/// the attribute outright, while the JS backend baked a malformed
/// `<use ="/static">` — two different wrong answers, neither an error, from one
/// source file. `<use xlink:href="#icon">` rendered nothing in every compiled
/// app.
///
/// `Cow` rather than `&str` is what made the one-reader shape possible at all:
/// a namespaced name has to be BUILT (`prefix` + `:` + `local`), so it cannot be
/// borrowed out of the AST the way an identifier can — which is the structural
/// reason the readers each grew their own `_ => return` instead. The dominant
/// identifier path still borrows and allocates nothing.
///
/// A site that must treat a namespaced attribute differently asks
/// `is_namespaced_attr_name` explicitly, so the decision stays visible instead
/// of hiding in a fallthrough.
///
/// Mirrors `jsxAttrName` in `src/jsx.ts`; byte-identity of the two emits is
/// asserted by the native-equivalence suite.
fn jsx_attr_name<'a>(name: &'a JSXAttributeName<'a>) -> std::borrow::Cow<'a, str> {
    match name {
        JSXAttributeName::Identifier(id) => std::borrow::Cow::Borrowed(id.name.as_str()),
        JSXAttributeName::NamespacedName(ns) => std::borrow::Cow::Owned(format!(
            "{}:{}",
            ns.namespace.name.as_str(),
            ns.name.name.as_str()
        )),
    }
}

/// Is this attribute's name namespaced (`xlink:href`) rather than a plain
/// identifier? Mirrors `isNamespacedAttrName` in `src/jsx.ts`.
fn is_namespaced_attr_name(name: &JSXAttributeName) -> bool {
    matches!(name, JSXAttributeName::NamespacedName(_))
}

/// The attribute a prop writes: `className` is `class`, `ariaExpanded` is
/// `aria-expanded`. Mirrors `jsxToHtmlAttr` in `src/jsx.ts`.
fn jsx_to_html_attr(name: &str) -> std::borrow::Cow<'_, str> {
    use std::borrow::Cow;
    match name {
        "className" => Cow::Borrowed("class"),
        "htmlFor" => Cow::Borrowed("for"),
        _ => match name.strip_prefix("aria") {
            Some(rest) if rest.starts_with(|c: char| c.is_ascii_uppercase()) => {
                Cow::Owned(format!("aria-{}", rest.to_lowercase()))
            }
            _ => Cow::Borrowed(name),
        },
    }
}

/// Attributes that take the words `true` and `false`: a boolean on them is
/// written as its word, not as the attribute's presence. Mirrors `isWordAttr`
/// and `WORD_ATTRS` in `src/jsx.ts`.
fn is_word_attr(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.starts_with("aria")
        || matches!(
            lower.as_str(),
            "contenteditable" | "draggable" | "preservealpha" | "spellcheck" | "value" | "writingsuggestions"
        )
}

/// A callee name following the framework-wide HOOK / FACTORY convention
/// (`useX` / `createX`). Mirrors `isFactoryConventionName` in the JS
/// backend — see its doc comment for why the explicit `STATEFUL_CALLS`
/// list alone is a silent-hole generator.
fn is_factory_convention_name(name: &str) -> bool {
    for prefix in ["use", "create"] {
        if let Some(rest) = name.strip_prefix(prefix) {
            if rest.chars().next().is_some_and(|c| c.is_ascii_uppercase()) {
                return true;
            }
        }
    }
    false
}

fn is_stateful_call(name: &str) -> bool {
    if is_factory_convention_name(name) {
        return true;
    }
    // Only the names the `use`/`create` convention cannot reach — every other
    // stateful callee is covered above. Mirrors `STATEFUL_CALLS` in jsx.ts.
    matches!(name, "signal" | "computed" | "effect" | "batch" | "defineStore")
}

fn is_pure_call(name: &str) -> bool {
    matches!(
        name,
        "Math.max"
            | "Math.min"
            | "Math.abs"
            | "Math.floor"
            | "Math.ceil"
            | "Math.round"
            | "Math.pow"
            | "Math.sqrt"
            | "Math.random"
            | "Math.trunc"
            | "Math.sign"
            | "Number.parseInt"
            | "Number.parseFloat"
            | "Number.isNaN"
            | "Number.isFinite"
            | "parseInt"
            | "parseFloat"
            | "isNaN"
            | "isFinite"
            | "String.fromCharCode"
            | "String.fromCodePoint"
            | "Object.keys"
            | "Object.values"
            | "Object.entries"
            | "Object.assign"
            | "Object.freeze"
            | "Object.create"
            | "Array.from"
            | "Array.isArray"
            | "Array.of"
            | "JSON.stringify"
            | "JSON.parse"
            | "encodeURIComponent"
            | "decodeURIComponent"
            | "encodeURI"
            | "decodeURI"
            | "Date.now"
    )
}

fn is_lower_case(s: &str) -> bool {
    s.as_bytes()
        .first()
        .map_or(false, |b| b.is_ascii_lowercase())
}

/// Sentinel marking a PRESERVED HOLE inside a generated template body — the
/// source range of an absorbed COMPONENT child, spliced back out by
/// `try_template_emit` so the walk can transform that child in place. A NUL can
/// never occur in the generated body. Mirrors the JS backend's
/// `HOLE_SENTINEL` (built there with `fromCharCode` for the same reason a
/// literal NUL is avoided here: it breaks grep, formatters and diff tooling).
const HOLE_SENTINEL: char = '\u{0}';
/// Marks a value a late template may take early (`TemplateBuilder::take_early`),
/// as `HOLE_SENTINEL` marks a hole. Mirrors jsx.ts `VALUE_SENTINEL`.
const VALUE_SENTINEL: char = '\u{1}';

/// A JSX attribute STRING value (`title="…"`) baked into the `<template>` HTML.
/// Mirrors the JS backend's `escapeHtmlAttr` byte-for-byte: a well-formed
/// entity is preserved (oxc keeps entities literal in `.value`; the downstream
/// JSX transform and the `<template>` parser decode them identically), a bare
/// `&` and `"` are escaped, and line terminators become numeric entities (the
/// template HTML is a double-quoted JS string that escapes only `\\` and `"`).
/// oxc 0.155 made string-literal values a `JSStr`: canonical WTF-8, so a
/// string can hold a LONE SURROGATE (`"\uD800"`), which a Rust `str` cannot.
/// Valid text borrows as-is. A lone surrogate becomes U+FFFD, which is what
/// any UTF-8 output writes for it — the same bytes the JS backend's string
/// ends up as once encoded — so the two backends agree on the emitted text.
pub(crate) fn js_text<'a>(s: oxc_str::JSStr<'a>) -> std::borrow::Cow<'a, str> {
    match s.as_str() {
        Some(v) => std::borrow::Cow::Borrowed(v),
        None => std::borrow::Cow::Owned(String::from_utf16_lossy(&s.encode_utf16().collect::<Vec<u16>>())),
    }
}

fn escape_html_attr(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for (i, ch) in s.char_indices() {
        match ch {
            '&' => {
                // Already a valid HTML entity `&...;`? Leave the `&` as-is.
                let valid = s[i + 1..]
                    .find(';')
                    .is_some_and(|semi_pos| is_valid_entity(&s[i + 1..i + 1 + semi_pos]));
                if valid {
                    out.push('&');
                } else {
                    out.push_str("&amp;");
                }
            }
            c => push_attr_char(&mut out, c),
        }
    }
    out
}

/// Unconditional twin of `escape_html_attr` for a JS string literal
/// (`title={"…"}`) — `&` is always data. Mirrors JS `escapeLiteralAttr`.
fn escape_literal_attr(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            c => push_attr_char(&mut out, c),
        }
    }
    out
}

fn push_attr_char(out: &mut String, ch: char) {
    match ch {
        '"' => out.push_str("&quot;"),
        '\n' => out.push_str("&#10;"),
        '\r' => out.push_str("&#13;"),
        '\u{2028}' => out.push_str("&#8232;"),
        '\u{2029}' => out.push_str("&#8233;"),
        c => out.push(c),
    }
}

/// Serialize a string as a double-quoted JS string literal — mirrors the JS
/// backend's `escapeJsString` (= `JSON.stringify(s)`) byte-for-byte: `"`/`\`
/// escaped, named C0 escapes for \b \t \n \f \r, other control chars as
/// lowercase `\u00XX`, non-ASCII passed through raw (JSON.stringify does not
/// unicode-escape). Used to emit a parsed JSX attribute string value into a
/// bind line independent of the JSX quote style — today only the
/// `<select value="…">` deferred property set (PZ-09). The
/// native-equivalence suite is the parity oracle.

/// One static HTML run as a JS string literal for the emitted module.
///
/// Mirrors `ssrStaticLit` in `jsx.ts` EXACTLY — see the doc comment there for
/// why `</script` and U+2028/U+2029 are escaped on top of ordinary JS string
/// quoting. Both backends must agree byte-for-byte, so this is deliberately a
/// thin wrapper over the SAME `escape_js_string` the other statics sites use
/// rather than a second quoting implementation.
fn ssr_static_lit(s: &str) -> String {
    let quoted = escape_js_string(s);
    let mut out = String::with_capacity(quoted.len());
    let mut rest = quoted.as_str();
    loop {
        match rest.find("</") {
            Some(idx) => {
                let after = &rest[idx + 2..];
                out.push_str(&rest[..idx]);
                if after
                    .get(..6)
                    .map_or(false, |p| p.eq_ignore_ascii_case("script"))
                {
                    out.push_str("<\\/");
                } else {
                    out.push_str("</");
                }
                rest = after;
            }
            None => {
                out.push_str(rest);
                break;
            }
        }
    }
    out.replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029")
}

fn escape_js_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{8}' => out.push_str("\\b"),
            '\t' => out.push_str("\\t"),
            '\n' => out.push_str("\\n"),
            '\u{c}' => out.push_str("\\f"),
            '\r' => out.push_str("\\r"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

// Mirrors the JS `escapeHtmlText` entity-validity rule EXACTLY (jsx.ts):
//   &(?!(?:#\d+|#x[\da-fA-F]+|[a-zA-Z]\w*);)  →  &amp;
// i.e. the run between `&` and `;` is a valid char-ref iff it is:
//   - `#` + one-or-more ASCII DECIMAL digits        (`#123`)
//   - `#x` (lowercase x) + one-or-more HEX digits    (`#x1f`)
//   - an ASCII LETTER followed by word chars         (`amp`, `a1_2`)
// A bare numeric run without `#` (`123`) is NOT valid → the `&` must be
// escaped. The previous Rust check `entity.chars().all(is_ascii_alphanumeric)`
// wrongly accepted `&123;` (digit-led, no `#`) and left it unescaped, diverging
// from the JS backend on `&<digits>;` text (cross-backend bug, uncovered by the
// equivalence suite until now).
fn is_valid_entity(e: &str) -> bool {
    let b = e.as_bytes();
    if b.is_empty() {
        return false;
    }
    if b[0] == b'#' {
        // `#x<hex+>` (lowercase x only, matching the JS regex) ...
        if b.len() >= 3 && b[1] == b'x' {
            return e[2..].bytes().all(|c| c.is_ascii_hexdigit());
        }
        // ... or `#<dec+>`.
        return b.len() >= 2 && e[1..].bytes().all(|c| c.is_ascii_digit());
    }
    // Named: a leading ASCII letter then `\w*` (= [A-Za-z0-9_]).
    b[0].is_ascii_alphabetic() && e.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}

/// Base-36 of a u32 using 0-9a-z (matches JS `(n >>> 0).toString(36)`).
fn to_base36(mut n: u32) -> String {
    if n == 0 {
        return "0".to_string();
    }
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut buf = Vec::new();
    while n > 0 {
        buf.push(DIGITS[(n % 36) as usize]);
        n /= 36;
    }
    buf.reverse();
    // SAFETY: DIGITS are all ASCII.
    String::from_utf8(buf).unwrap()
}

/// Canonical key for a collapsible rocketstyle call site — byte-for-byte
/// identical to the JS `rocketstyleCollapseKey` (jsx.ts). The Vite plugin
/// computes this when it resolves a site; both compiler backends recompute
/// the IDENTICAL key from the JSX node to look the resolution up.
///
/// `props` is iterated in SORTED key order (BTreeMap) — matching JS
/// `Object.keys(props).sort()` for the ASCII prop names rocketstyle uses.
/// The FNV-1a hash iterates UTF-16 code units (`encode_utf16`) so it matches
/// JS `charCodeAt` exactly, including for non-BMP input. Delimiters: `\u{0001}`
/// between `k=v` pairs, `\u{0000}` between component/props/children segments.
fn rocketstyle_collapse_key(
    component: &str,
    props: &std::collections::BTreeMap<String, String>,
    children_text: &str,
) -> String {
    let prop_str = props
        .iter()
        .map(|(k, v)| format!("{}={}", k, v))
        .collect::<Vec<_>>()
        .join("\u{0001}");
    let src = format!("{}\u{0000}{}\u{0000}{}", component, prop_str, children_text);
    let mut h: u32 = 2166136261;
    for unit in src.encode_utf16() {
        h ^= unit as u32;
        h = h.wrapping_mul(16777619);
    }
    to_base36(h)
}

fn escape_html_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.char_indices().peekable();
    while let Some((i, ch)) = chars.next() {
        if ch == '<' {
            out.push_str("&lt;");
        } else if ch == '&' {
            // Already a valid HTML entity `&...;`? Leave the `&` as-is.
            if let Some(semi_pos) = s[i + 1..].find(';') {
                if is_valid_entity(&s[i + 1..i + 1 + semi_pos]) {
                    out.push('&');
                    continue;
                }
            }
            out.push_str("&amp;");
        } else {
            out.push(ch);
        }
    }
    out
}

// React/Babel JSX whitespace algorithm (cleanJSXElementLiteralChild).
// Same-line text is preserved verbatim so adjacent expressions keep their
// spacing (`<p>doubled: {x}</p>` keeps the trailing space). Multi-line text
// strips leading whitespace from non-first lines and trailing whitespace
// from non-last lines, drops fully-empty lines, and joins the survivors
// with a single space — collapsing JSX indentation without losing
// intentional inline spacing.
fn clean_jsx_text(raw: &str) -> String {
    if !raw.contains('\n') && !raw.contains('\r') {
        return raw.to_string();
    }
    let lines: Vec<&str> = raw.split(|c| c == '\n' || c == '\r').collect();
    let last_non_empty: Option<usize> = lines
        .iter()
        .enumerate()
        .filter(|(_, l)| l.bytes().any(|b| b != b' ' && b != b'\t'))
        .map(|(i, _)| i)
        .last();
    // One output buffer, no per-line allocation: replacing tabs with spaces and
    // then trimming spaces is the same as trimming spaces AND tabs, then
    // mapping the remaining (interior) tabs to spaces as they are copied.
    let mut out = String::with_capacity(raw.len());
    let line_count = lines.len();
    let ws = |c: char| c == ' ' || c == '\t';
    for (i, line_raw) in lines.iter().enumerate() {
        let mut line: &str = line_raw;
        if i != 0 {
            line = line.trim_start_matches(ws);
        }
        if i != line_count - 1 {
            line = line.trim_end_matches(ws);
        }
        if !line.is_empty() {
            for ch in line.chars() {
                out.push(if ch == '\t' { ' ' } else { ch });
            }
            if Some(i) != last_non_empty {
                out.push(' ');
            }
        }
    }
    out
}

// ─── Line index ───────────────────────────────────────────────────────────────

struct LineIndex {
    line_starts: Vec<u32>,
}

impl LineIndex {
    fn new(source: &str) -> Self {
        let mut line_starts = vec![0u32];
        for (i, b) in source.bytes().enumerate() {
            if b == b'\n' {
                line_starts.push(i as u32 + 1);
            }
        }
        LineIndex { line_starts }
    }

    fn locate(&self, offset: u32) -> (u32, u32) {
        let mut lo = 0usize;
        let mut hi = self.line_starts.len() - 1;
        while lo <= hi {
            let mid = (lo + hi) / 2;
            if self.line_starts[mid] <= offset {
                lo = mid + 1;
            } else {
                if mid == 0 {
                    break;
                }
                hi = mid - 1;
            }
        }
        let line = lo as u32; // 1-based
        let column = offset - self.line_starts[lo - 1];
        (line, column)
    }
}

// ─── Transform context ──────────────────────────────────────────────────────

struct Replacement {
    start: u32,
    end: u32,
    text: String,
}

struct Hoist {
    name: String,
    text: String,
}

struct Ctx<'a> {
    source: &'a str,
    program: &'a Program<'a>,
    /// `String` / `Number` are provably the globals (see `global_intact`).
    string_global_intact: std::cell::OnceCell<bool>,
    number_global_intact: std::cell::OnceCell<bool>,
    boolean_global_intact: std::cell::OnceCell<bool>,
    /// Roots of `PURE_CALLS` names (`parseInt`, `Math`, …) the file never
    /// rebinds (see `global_intact`), memoised per root (#5244).
    pure_root_intact: std::cell::RefCell<FxHashMap<String, bool>>,
    line_index: LineIndex,
    ssr: bool,
    /// Compile-to-string SSR fast path (`options.ssrTemplate`). Only true when
    /// `ssr` is ALSO true (mutually exclusive with the `_tpl` DOM path). Mirrors
    /// the JS backend's `ssrTemplate = ssr && options.ssrTemplate === true`.
    ssr_template: bool,
    /// Absorb COMPONENT children into the enclosing `_tpl()` instead of bailing
    /// the element to `h()` (`options.templatizeComponentChildren`). Client emit
    /// only — mirrors the JS backend's
    /// `tplComponentChildren = !ssr && options.templatizeComponentChildren === true`.
    templatize_component_children: bool,

    replacements: Vec<Replacement>,
    warnings: Vec<CompilerWarning>,
    hoists: Vec<Hoist>,
    hoist_idx: u32,

    needs_tpl_import: bool,
    /// The module's controls that need a handler of the runtime (see `find_controls`).
    controls: Controls,
    needs_rp_import: bool,
    needs_rpd_import: bool,
    needs_pk_import: bool,
    needs_pp_import: bool,
    needs_fuse_import: bool,
    needs_wrap_spread_import: bool,
    needs_cx_import: bool,
    needs_set_style_import: bool,
    needs_set_style_once_import: bool,
    needs_set_class_import: bool,
    needs_set_attr_import: bool,
    needs_set_value_import: bool,
    needs_set_prop_import: bool,
    needs_set_prop_static_import: bool,
    needs_set_attr_static_import: bool,
    needs_set_class_static_import: bool,
    needs_set_html_static_import: bool,
    needs_set_html_import: bool,
    needs_set_text_import: bool,
    needs_ref_import: bool,
    /// Template cleanup helpers used in the file: `_dispose2`, `_dispose3`,
    /// `_dispose4`, `_disposeN` (in that index order).
    needs_dispose_import: [bool; 4],
    needs_bind_text_import: bool,
    needs_bind_prop_import: bool,
    needs_bind_direct_import: bool,
    needs_bind_import: bool,
    needs_render_effect_import: bool,
    needs_bind_poly_import: bool,
    needs_set_child_import: bool,
    needs_set_child_at_import: bool,
    needs_apply_props_import: bool,
    needs_live_spread_import: bool,
    needs_custom_spread_import: bool,
    needs_after_content_import: bool,
    needs_late_node_import: bool,
    needs_mount_slot_import: bool,
    needs_cond_import: bool,
    needs_text_slot_import: bool,
    /// `_mountChild` — the APPEND form of an absorbed COMPONENT child
    /// (`templatize_component_children`), used when nothing static follows it.
    needs_mount_child_import: bool,

    // Compile-to-string SSR fast path helpers (`@pyreon/runtime-server`).
    // Mutually exclusive with the `_tpl` DOM path (that only fires for
    // `ssr: false`). Mirror the JS backend's `needsSsr*` flags 1:1.
    needs_ssr_import: bool,
    needs_ssr_children_import: bool,
    needs_ssr_item_import: bool,
    needs_ssr_node_import: bool,
    /// `_ssrDeferred` without `_ssrNode` (a deferred call whose only preserved
    /// or JSX-bearing holes are expressions). Mirrors JS `needsSsrDeferredImport`.
    needs_ssr_deferred_import: bool,
    /// Set by `ssr_lower_nested_elements`: its `Some` result still contains JSX
    /// in an operand kept as source. Mirrors JS `ssrLowerResidualJsx`.
    ssr_lower_residual_jsx: bool,
    needs_ssr_for_keyed_import: bool,
    needs_esc_import: bool,
    needs_esc_sole_import: bool,
    /// The baked namespace-changing ancestors (`s` svg, `m` math, `f`
    /// foreignObject; `i` an element of MathML whose content is HTML; `d` desc;
    /// `t` a `<title>` or `<textarea>`, see `is_text_only_element`) of the
    /// element `ssr_serialize_element` is walking; every CHILD hole under them carries it as a trailing argument so the runtime
    /// renders the hole in the parser's namespace. Mirrors the JS backend's
    /// `ssrNsPath` (see its docblock).
    ssr_ns_path: String,
    needs_ssr_attr_import: bool,
    needs_ssr_attr_gen_import: bool,
    needs_ssr_attr_url_import: bool,

    props_names: FxHashSet<String>,
    /// The subset of `props_names` the static-prop fold may read through
    /// `_pk` / `_pp`. Mirrors jsx.ts `foldPropsNames`.
    fold_props: FxHashSet<String>,
    /// Name of the capitalized `const X = …` declarator whose initializer (an
    /// arrow or function expression) is being walked; taken by that function.
    fold_decl_name: Option<String>,
    prop_derived_vars: FxHashMap<String, Span>,
    /// Inliner hygiene: every identifier name an alias's inlined text mentions,
    /// keyed by its initializer's start. Mirrors jsx.ts `aliasFreeNames`.
    alias_free_names: FxHashMap<u32, FxHashSet<String>>,
    /// Undo log for lexical scoping of `prop_derived_vars` (issue #3815).
    prop_derived_log: Vec<ScopeLog>,
    /// Prop-derived consts whose initializer is a function expression — see the
    /// JS twin `propDerivedFnInits`. Scoped through `prop_derived_log`.
    prop_derived_fn_inits: FxHashSet<String>,
    resolved_cache: FxHashMap<u32, String>,
    /// Start offsets of expression statements that need a leading `;` once their first token is parenthesized
    /// (see `asi_hazard_starts`). Built lazily on the first substitution.
    asi_hazards: std::cell::OnceCell<FxHashSet<u32>>,
    resolving: FxHashSet<String>,
    warned_cycles: FxHashSet<String>,

    /// Keyed by the node's ADDRESS (identity), not its start offset: a
    /// conditional and its test, a member and its object share a start.
    /// Mirrors jsx.ts `_isDynamicCache` (a WeakMap keyed by node).
    is_dynamic_cache: FxHashMap<usize, bool>,
    /// `contains_suspension` verdicts, keyed by the full span (an operand can
    /// share its parent's start).
    suspension_cache: FxHashMap<(u32, u32), bool>,
    callback_depth: u32,

    /// Whether the current JSX element's parent is another JSX element/fragment.
    parent_is_jsx: bool,

    /// Whether the IMMEDIATE parent JSX element is a COMPONENT (uppercase
    /// tag). Set inside `handle_jsx_element` for the duration of the
    /// component's children walk, then restored. Consumed by
    /// `handle_jsx_expression_child` to decide whether to skip the
    /// accessor wrap for stable-reference children — see the JS backend's
    /// `handleJsxExpression(node, parentJsx)` for the rationale + bisect
    /// reference (`packages/core/compiler/src/tests/component-child-no-wrap.test.ts`).
    parent_is_component_jsx_element: bool,
    /// The CLIENT compile's `templatizeComponentChildren`, read by the SSR emit
    /// to work out which elements the client lowers to templates (see
    /// `ssr_enter_element`). `templatize_component_children` is `false` under SSR.
    client_tpl_components: bool,
    /// Child expressions (raw span start) a client template never walks: their
    /// element is in SVG/MathML content (`collect_foreign_content`).
    foreign_holes: FxHashSet<u32>,
    /// Elements (span start) in SVG/MathML content, themselves included.
    foreign_elements: FxHashSet<u32>,
    /// SSR walk: the client-template state at this point (`SSR_CLIENT_*`).
    /// Mirrors the JS backend's `ssrClient`.
    ssr_client: u8,
    /// SSR walk: when the element whose expression children are being emitted
    /// is IN a client template and not text-fused, `Some(sole)` where `sole` is
    /// the span start of its SSR sole child. Mirrors the JS `ssrOwner`.
    ssr_owner: Option<Option<u32>>,
    needs_slot_import: bool,

    /// Whether the expression currently being walked is the DIRECT child
    /// render-callback of a JSX element (`<For>{(row) => …}</For>`,
    /// `<Index>`, `<Show>`, `<Switch>`). Set by `handle_jsx_expression_child`
    /// only when the child expression is directly an arrow/function, and
    /// consumed+cleared by that arrow's `walk_expression` branch so the
    /// callback's parameter is NOT registered as reactive component props.
    /// Mirrors the JS backend's `maybeRegisterComponentProps` skip for
    /// `parent === JSXExpressionContainer && grandparent === JSXElement`.
    /// Attribute-value arrows (`component={(p) => …}`) take a different path
    /// and are NOT affected — they can be real inline components.
    in_jsx_child_callback: bool,
    /// > 0 while walking JSX inside an accessor the emit wraps (`wrap_walked`):
    /// that JSX keeps the h() path. Mirrors JS `wrappedJsxDepth`.
    wrapped_jsx_depth: u32,
    /// True while `slice_handler_value` slices an `on*` / `ref` value: the
    /// exactly-bare skip then covers component props and children too.
    /// Mirrors JS `inHandlerSlice`.
    in_handler_slice: bool,
    /// Start offset of the object literal being sliced as a DOM element's
    /// spread argument (`u32::MAX` = none): its exactly-bare signal property
    /// values stay bare. Mirrors JS `isBareDomSpreadValue`.
    dom_spread_obj: u32,
    /// Span starts of preserved template holes in SVG/MathML content that build
    /// JSX: walked like every hole, but under `wrapped_jsx_depth` so the JSX
    /// keeps the h() path (mounted in its parent's namespace). Mirrors JS
    /// `hPathHoles`.
    h_path_holes: FxHashSet<u32>,
    /// Starts of the arms of a `_cond`, which the runtime builds at the mount.
    cond_arms: FxHashSet<u32>,
    /// What `can_change` and `is_mounted_at_once` ask about the file, computed
    /// by the first template that asks.
    late_facts: Option<std::rc::Rc<LateFacts>>,
    /// The variables of the file, see `taken_values.rs`.
    taken_values: Option<std::rc::Rc<TakenValues>>,
    /// The variables with an element that is shown in HTML only, see `shown_in_html.rs`.
    shown_in_html: Option<std::rc::Rc<ShownInHtml>>,
    /// What the elements of the file call and place, see `built_here.rs`.
    elements: Option<std::rc::Rc<Elements>>,
    /// Spans of the calls that are plain values, see `built_in_calls.rs`.
    built_ins: Option<built_in_calls::BuiltIns>,

    /// Whether the expression currently being walked is a DIRECT
    /// argument-position arrow/function of a CallExpression
    /// (`items.map((item) => …)`, `arr.filter((x) => …)`, any callback).
    /// Set by the CallExpression arm only when the argument is directly an
    /// arrow/function, and consumed+cleared by that arrow/function's
    /// `walk_expression` branch so the callback's parameter is NOT registered
    /// as reactive component props. Mirrors the JS backend's
    /// `maybeRegisterComponentProps` skip for
    /// `parent === CallExpression && parent.arguments.includes(node)`
    /// (`packages/core/compiler/src/jsx.ts:1801`). Without this, a
    /// `.map`-callback item read like `{item.label}` in a compiled element
    /// gets a wasteful per-row `_bind()` instead of a static `textContent`.
    in_callback_argument: bool,

    /// Signal variables: `const x = signal(...)` or `const x = computed(...)`
    signal_vars: FxHashSet<String>,
    /// The ones that the caller named. `signal_vars` gets those of the file as well.
    known_signals: Vec<String>,
    /// Shadowed signal names in current scope (for scope-aware auto-call)
    shadowed_signals: FxHashSet<String>,
    /// Selector variables: `const x = createSelector(...)` — drives the
    /// `selector(k) ? a : b` ternary auto-promotion to `.subscribe(k, m => ...)`.
    /// See JS backend's `selectorVars` for parity.
    selector_vars: FxHashSet<String>,
    /// Shadowed selector names. Currently always empty (the JS backend's
    /// `shadowedSelectors` set is likewise never populated).
    shadowed_selectors: FxHashSet<String>,
    /// Bindings whose initializer is DIRECTLY a JSX element/fragment
    /// (optionally parenthesized) — e.g. `const header = <h1/>`. A bare
    /// `{header}` child of such a binding must MOUNT via `_mountSlot`, not be
    /// text-coerced through `createTextNode` (which stringifies the NativeItem
    /// → "[object Object]"). Mirrors the JS backend's `elementVars` exactly so
    /// the two backends stay 1:1. Tracks `let`/callback-scope too: routing to
    /// `_mountSlot` renders strings/numbers/elements all correctly, so the
    /// only cost of imprecision is skipping the text fast path, never a wrong
    /// render.
    element_vars: FxHashSet<String>,
    /// PZ-02 fix: in-file function bindings that RETURN JSX (`const cell =
    /// (v) => <b>{v}</b>`, `function cell(v) { return <b>{v}</b> }`). A call
    /// child of such a binding under a DOM-element parent (`{cell(x)}`, incl.
    /// the accessor form `{() => cell(x)}`) must MOUNT via `_mountSlot`, not
    /// bind as reactive TEXT (which stringifies the returned VNode to
    /// "[object Object]"; SSR mounted the shape correctly — a guaranteed
    /// SSR↔client mismatch). Mirrors the JS backend's `jsxFnVars` exactly.
    /// Cross-file callees are out of scope (no type info at this seam).
    jsx_fn_vars: FxHashSet<String>,
    /// Scope-aware shadowing for `jsx_fn_vars` — same discipline as
    /// `shadowed_signals` (mirrors JS `shadowedJsxFns`).
    shadowed_jsx_fns: FxHashSet<String>,

    /// Reactivity-lens sidecar (opt-in via `transform_jsx`'s 5th arg).
    /// Mirrors `src/jsx.ts`'s `collectLens` / `reactivityLens` exactly:
    /// purely additive, recorded at the SAME codegen-decision sites as
    /// the existing `replacements`/`hoists` pushes — never a second pass.
    collect_lens: bool,
    reactivity_lens: Vec<ReactivitySpan>,

    /// Rocketstyle-collapse config (the napi `collapse` arg). None ⇒ collapse
    /// off (normal mount kept). Mirrors `options.collapseRocketstyle` in JS.
    collapse: Option<CollapseConfig>,
    /// Set once a full-collapse `__rsCollapse(...)` is emitted — gates the
    /// `_rsCollapse` / `sheet` / mode imports + the injectRules prologue.
    /// (The on*-handler partial path ALSO sets this — matching the JS
    /// `tryPartialCollapse`, which sets BOTH `needsCollapse` and
    /// `needsCollapseH` — so a partial-only module imports both helpers.)
    needs_collapse: bool,
    /// Set once an on*-handler partial `__rsCollapseH(...)` is emitted — gates
    /// the `_rsCollapseH as __rsCollapseH` import.
    needs_collapse_h: bool,
    /// Set once a dynamic-prop `__rsCollapseDyn(...)` (no handlers) is emitted.
    needs_collapse_dyn: bool,
    /// Set once a handler-combined dynamic `__rsCollapseDynH(...)` is emitted.
    /// (Unlike the on*-handler partial path, the dynamic paths do NOT set
    /// needs_collapse — they import only their own helper, matching JS — so the
    /// preamble gate is `needs_collapse || needs_collapse_dyn || needs_collapse_dyn_h`.)
    needs_collapse_dyn_h: bool,
    /// Distinct collapse rule bundles, injected once each (deduped by ruleKey).
    collapse_rule_keys: FxHashSet<String>,
    collapse_rules: Vec<(String, Vec<String>)>,
}

impl<'a> Ctx<'a> {
    fn new(
        source: &'a str,
        program: &'a Program<'a>,
        ssr: bool,
        ssr_template: bool,
        templatize_component_children: bool,
        collect_lens: bool,
        collapse: Option<CollapseConfig>,
    ) -> Self {
        Ctx {
            source,
            program,
            // LAZY (each is a whole-source scan): only the SSR template emit's
            // `ssr_provably_*` checks read them, so a client transform never
            // pays. Mirrors the JS twin's `globalIntactMemo`.
            string_global_intact: std::cell::OnceCell::new(),
            number_global_intact: std::cell::OnceCell::new(),
            boolean_global_intact: std::cell::OnceCell::new(),
            pure_root_intact: std::cell::RefCell::new(FxHashMap::default()),
            collapse,
            ssr_template,
            templatize_component_children,
            needs_ssr_import: false,
            needs_ssr_children_import: false,
            needs_ssr_item_import: false,
            needs_ssr_node_import: false,
            needs_ssr_deferred_import: false,
            ssr_lower_residual_jsx: false,
            needs_ssr_for_keyed_import: false,
            needs_esc_import: false,
            needs_esc_sole_import: false,
            ssr_ns_path: String::new(),
            needs_ssr_attr_import: false,
            needs_ssr_attr_gen_import: false,
            needs_ssr_attr_url_import: false,
            needs_collapse: false,
            needs_collapse_h: false,
            needs_collapse_dyn: false,
            needs_collapse_dyn_h: false,
            collapse_rule_keys: FxHashSet::default(),
            collapse_rules: Vec::new(),
            line_index: LineIndex::new(source),
            ssr,
            replacements: Vec::new(),
            warnings: Vec::new(),
            hoists: Vec::new(),
            hoist_idx: 0,
            needs_tpl_import: false,
            controls: Controls::default(),
            needs_rp_import: false,
            needs_rpd_import: false,
            needs_pk_import: false,
            needs_pp_import: false,
            needs_fuse_import: false,
            needs_wrap_spread_import: false,
            needs_cx_import: false,
            needs_set_style_import: false,
            needs_set_style_once_import: false,
            needs_set_class_import: false,
            needs_set_attr_import: false,
            needs_set_value_import: false,
            needs_set_prop_import: false,
            needs_set_prop_static_import: false,
            needs_set_attr_static_import: false,
            needs_set_class_static_import: false,
            needs_set_html_static_import: false,
            needs_set_html_import: false,
            needs_set_text_import: false,
            needs_ref_import: false,
            needs_dispose_import: [false; 4],
            needs_bind_text_import: false,
            needs_bind_prop_import: false,
            needs_bind_direct_import: false,
            needs_bind_import: false,
            needs_render_effect_import: false,
            needs_bind_poly_import: false,
            needs_set_child_import: false,
            needs_set_child_at_import: false,
            needs_apply_props_import: false,
            needs_live_spread_import: false,
            needs_custom_spread_import: false,
            needs_after_content_import: false,
            needs_late_node_import: false,
            needs_mount_slot_import: false,
            needs_cond_import: false,
            needs_text_slot_import: false,
            needs_mount_child_import: false,
            props_names: FxHashSet::default(),
            fold_props: FxHashSet::default(),
            fold_decl_name: None,
            prop_derived_vars: FxHashMap::default(),
            alias_free_names: FxHashMap::default(),
            prop_derived_log: Vec::new(),
            prop_derived_fn_inits: FxHashSet::default(),
            resolved_cache: FxHashMap::default(),
            asi_hazards: std::cell::OnceCell::new(),
            resolving: FxHashSet::default(),
            warned_cycles: FxHashSet::default(),
            is_dynamic_cache: FxHashMap::default(),
            suspension_cache: FxHashMap::default(),
            callback_depth: 0,
            parent_is_jsx: false,
            parent_is_component_jsx_element: false,
            client_tpl_components: false,
            foreign_holes: FxHashSet::default(),
            foreign_elements: FxHashSet::default(),
            ssr_client: SSR_CLIENT_NONE,
            ssr_owner: None,
            needs_slot_import: false,
            in_jsx_child_callback: false,
            wrapped_jsx_depth: 0,
            in_handler_slice: false,
            dom_spread_obj: u32::MAX,
            h_path_holes: FxHashSet::default(),
            cond_arms: FxHashSet::default(),
            late_facts: None,
            taken_values: None,
            shown_in_html: None,
            elements: None,
            built_ins: None,
            in_callback_argument: false,
            signal_vars: FxHashSet::default(),
            known_signals: Vec::new(),
            shadowed_signals: FxHashSet::default(),
            selector_vars: FxHashSet::default(),
            shadowed_selectors: FxHashSet::default(),
            element_vars: FxHashSet::default(),
            jsx_fn_vars: FxHashSet::default(),
            shadowed_jsx_fns: FxHashSet::default(),
            collect_lens,
            reactivity_lens: Vec::new(),
        }
    }

    /// Record a reactivity-lens span. Byte-for-byte mirror of
    /// `src/jsx.ts`'s `lens(start, end, kind, detail)`: `locate(start)`
    /// → (line, column); `locate(end)` → (endLine, endColumn). No-op
    /// when `collect_lens` is false (zero cost on the default path).
    fn lens(&mut self, start: u32, end: u32, kind: &str, detail: String) {
        if !self.collect_lens {
            return;
        }
        let (line, column) = self.line_index.locate(start);
        let (end_line, end_column) = self.line_index.locate(end);
        self.reactivity_lens.push(ReactivitySpan {
            start,
            end,
            line,
            column,
            end_line,
            end_column,
            kind: kind.to_string(),
            detail,
        });
    }

    fn slice(&self, span: Span) -> &'a str {
        &self.source[span.start as usize..span.end as usize]
    }

    fn warn(&mut self, span: Span, message: String, code: &str) {
        let (line, column) = self.line_index.locate(span.start);
        self.warnings.push(CompilerWarning {
            message,
            line,
            column,
            code: code.to_string(),
        });
    }

    fn add_replacement(&mut self, start: u32, end: u32, text: String) {
        self.replacements.push(Replacement { start, end, text });
    }

    fn next_hoist_name(&mut self) -> String {
        let name = format!("_$h{}", self.hoist_idx);
        self.hoist_idx += 1;
        name
    }

    fn build_result(mut self) -> TransformResult {
        let control_hooks: Vec<&str> = [
            (self.controls.has_select_value, "trackSelectOptions"),
            (self.controls.has_input_limits, "trackInputLimits"),
        ]
        .into_iter()
        .filter_map(|(is_needed, hook)| (is_needed && !self.ssr).then_some(hook))
        .collect();
        if self.replacements.is_empty() && self.hoists.is_empty() && control_hooks.is_empty() {
            return TransformResult {
                code: self.source.to_string(),
                uses_templates: None,
                warnings: self.warnings,
                reactivity_lens: if self.collect_lens {
                    Some(self.reactivity_lens)
                } else {
                    None
                },
                map_mappings: None,
            };
        }

        // By (start, end): a zero-width insertion at a position where a range
        // replacement also STARTS goes first. Sorting by start alone left their
        // order to push order, and an auto-call `()` inserted at the end of a
        // preserved hole (`{c() ? <b/> : x}`, `x` a known signal) landed after
        // the template's bracket replacement starting at the same offset, so
        // the splice read a reversed range and PANICKED (parity audit of #5041;
        // present before it).
        self.replacements.sort_by_key(|r| (r.start, r.end));

        let mut parts = Vec::new();
        let mut last_pos = 0usize;
        for r in &self.replacements {
            parts.push(&self.source[last_pos..r.start as usize]);
            parts.push(&r.text);
            last_pos = r.end as usize;
        }
        parts.push(&self.source[last_pos..]);
        let mut result = parts.join("");
        // Everything below only PREPENDS (hoists, then imports, then the
        // collapse prologue), so the final preamble is the prefix of `result`
        // in front of these `body_len` bytes.
        let body_len = result.len();

        if !self.hoists.is_empty() {
            let preamble: String = self
                .hoists
                .iter()
                .map(|h| format!("const {} = /*@__PURE__*/ {};\n", h.name, h.text))
                .collect();
            result = preamble + &result;
        }

        // `<select value>` in the module: turn on the runtime's late-option
        // handling (#4820), and the one of an `<input>` whose limits can change
        // its value. Under a name of their own: an app may import the public one
        // itself. Mirrors the JS preamble (below the runtime-dom import).
        for hook in control_hooks {
            result = format!("import {{ {hook} as _${hook} }} from \"@pyreon/runtime-dom\";\n_${hook}();\n{result}");
        }

        if self.needs_tpl_import
            || self.needs_live_spread_import
            || self.needs_custom_spread_import
            || self.needs_late_node_import
        {
            let mut imports = Vec::new();
            if self.needs_tpl_import {
                imports.push("_tpl");
            }
            if self.needs_live_spread_import {
                imports.push("_liveSpread");
            }
            if self.needs_custom_spread_import {
                imports.push("_customSpread");
            }
            if self.needs_after_content_import {
                imports.push("_afterContent");
            }
            if self.needs_late_node_import {
                imports.push("_lateNode");
            }
            if self.needs_bind_direct_import {
                imports.push("_bindDirect");
            }
            if self.needs_bind_text_import {
                imports.push("_bindText");
            }
            if self.needs_bind_prop_import {
                imports.push("_bindProp");
            }
            if self.needs_apply_props_import {
                imports.push("_applyProps");
            }
            if self.needs_mount_slot_import {
                imports.push("_mountSlot");
            }
            if self.needs_cond_import {
                imports.push("_cond");
            }
            if self.needs_text_slot_import {
                imports.push("_textSlot");
            }
            if self.needs_mount_child_import {
                imports.push("_mountChild");
            }
            if self.needs_bind_poly_import {
                imports.push("bindPolymorphicText");
            }
            if self.needs_set_child_import {
                imports.push("_setChild");
            }
            if self.needs_set_child_at_import {
                imports.push("_setChildAt");
            }
            if self.needs_set_style_import {
                imports.push("_setStyle");
            }
            if self.needs_set_style_once_import {
                imports.push("_setStyleOnce");
            }
            if self.needs_set_class_import {
                imports.push("_setClass");
            }
            if self.needs_set_attr_import {
                imports.push("_setAttr");
            }
            if self.needs_set_value_import {
                imports.push("_setValue");
            }
            if self.needs_set_prop_import {
                imports.push("_setProp");
            }
            if self.needs_set_prop_static_import {
                imports.push("_setPropStatic");
            }
            if self.needs_set_attr_static_import {
                imports.push("_setAttrStatic");
            }
            if self.needs_set_class_static_import {
                imports.push("_setClassStatic");
            }
            if self.needs_set_html_static_import {
                imports.push("_setHtmlStatic");
            }
            if self.needs_set_html_import {
                imports.push("_setHtml");
            }
            if self.needs_set_text_import {
                imports.push("_setText");
            }
            if self.needs_ref_import {
                imports.push("_ref");
            }
            for (i, name) in ["_dispose2", "_dispose3", "_dispose4", "_disposeN"].iter().enumerate() {
                if self.needs_dispose_import[i] {
                    imports.push(name);
                }
            }
            let mut reactivity_specs: Vec<&str> = Vec::new();
            if self.needs_bind_import {
                reactivity_specs.push("_bind");
            }
            if self.needs_render_effect_import {
                reactivity_specs.push("renderEffect");
            }
            let reactivity = if reactivity_specs.is_empty() {
                String::new()
            } else {
                format!(
                    "\nimport {{ {} }} from \"@pyreon/reactivity\";",
                    reactivity_specs.join(", ")
                )
            };
            result = format!(
                "import {{ {} }} from \"@pyreon/runtime-dom\";{}\n{}",
                imports.join(", "),
                reactivity,
                result
            );
        }

        // Compile-to-string SSR fast path helpers (`options.ssrTemplate`).
        // Mutually exclusive with the `_tpl` DOM path above. Prepended AFTER
        // the tpl import (so it lands above it) and BEFORE the core import
        // (which lands above this) — byte-identical ordering to the JS
        // `build_result` (collapse > core > runtime-server > runtime-dom > hoists).
        if self.needs_ssr_import {
            let mut ssr_imports = vec!["_ssr"];
            if self.needs_ssr_children_import {
                ssr_imports.push("_ssrChildren");
            }
            if self.needs_ssr_item_import {
                ssr_imports.push("_ssrItem");
            }
            if self.needs_ssr_node_import {
                ssr_imports.push("_ssrNode");
                ssr_imports.push("_ssrDeferred");
            } else if self.needs_ssr_deferred_import {
                ssr_imports.push("_ssrDeferred");
            }
            if self.needs_ssr_for_keyed_import {
                ssr_imports.push("_ssrForKeyed");
            }
            if self.needs_esc_import {
                ssr_imports.push("_esc");
            }
            if self.needs_esc_sole_import {
                ssr_imports.push("_escSole");
            }
            if self.needs_ssr_attr_import {
                ssr_imports.push("_ssrAttr");
            }
            if self.needs_ssr_attr_gen_import {
                ssr_imports.push("_ssrAttrGen");
            }
            if self.needs_ssr_attr_url_import {
                ssr_imports.push("_ssrAttrUrl");
            }
            result = format!(
                "import {{ {} }} from \"@pyreon/runtime-server\";\n{}",
                ssr_imports.join(", "),
                result
            );
        }

        if self.needs_rp_import
            || self.needs_rpd_import
            || self.needs_pk_import
            || self.needs_pp_import
            || self.needs_fuse_import
            || self.needs_slot_import
            || self.needs_wrap_spread_import
            || self.needs_cx_import
        {
            let mut core_imports: Vec<&str> = Vec::new();
            // Alias to an internal name — `cx` is a public export users import
            // directly, so a bare injected `cx` import collides.
            if self.needs_cx_import {
                core_imports.push("cx as _cx");
            }
            if self.needs_fuse_import {
                core_imports.push("_fuse");
            }
            if self.needs_pk_import {
                core_imports.push("_pk");
            }
            if self.needs_pp_import {
                core_imports.push("_pp");
            }
            if self.needs_rp_import {
                core_imports.push("_rp");
            }
            if self.needs_rpd_import {
                core_imports.push("_rpd");
            }
            if self.needs_slot_import {
                core_imports.push("_slot");
            }
            if self.needs_wrap_spread_import {
                core_imports.push("_wrapSpread");
            }
            result = format!(
                "import {{ {} }} from \"@pyreon/core\";\n{}",
                core_imports.join(", "),
                result
            );
        }

        // Collapse imports + injectRules prologue — prepended LAST so they land
        // at the very top of the module (matches the JS build_result ordering).
        // Gate mirrors JS: `needsCollapse || needsCollapseDyn || needsCollapseDynH`
        // (the on*-handler partial path always co-sets needs_collapse, so it
        // doesn't need its own term; the dynamic paths set only their own flag).
        if self.needs_collapse || self.needs_collapse_dyn || self.needs_collapse_dyn_h {
            result = self.collapse_preamble() + &result;
        }

        let edits: Vec<sourcemap::Edit> = self
            .replacements
            .iter()
            .map(|r| sourcemap::Edit {
                start: r.start as usize,
                end: r.end as usize,
                text: &r.text,
            })
            .collect();
        let map_mappings = Some(sourcemap::boundary_mappings(
            self.source,
            &result[..result.len() - body_len],
            &edits,
        ));

        TransformResult {
            code: result,
            map_mappings,
            uses_templates: if self.needs_tpl_import {
                Some(true)
            } else {
                None
            },
            warnings: self.warnings,
            reactivity_lens: if self.collect_lens {
                Some(self.reactivity_lens)
            } else {
                None
            },
        }
    }
}

// ─── Analysis helpers ────────────────────────────────────────────────────────

/// True for string/number/boolean/null literals and no-substitution template
/// literals. `undefined` is an Identifier in ESTree, NOT static.
fn is_static(expr: &Expression) -> bool {
    match expr {
        Expression::StringLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_) => true,
        Expression::TemplateLiteral(tpl) => tpl.expressions.is_empty(),
        Expression::TSAsExpression(e) => is_static(&e.expression),
        Expression::TSSatisfiesExpression(e) => is_static(&e.expression),
        Expression::TSNonNullExpression(e) => is_static(&e.expression),
        Expression::TSTypeAssertion(e) => is_static(&e.expression),
        Expression::ParenthesizedExpression(p) => is_static(&p.expression),
        _ => false,
    }
}

fn is_static_jsx_attr_value(value: &JSXAttributeValue) -> bool {
    match value {
        JSXAttributeValue::StringLiteral(_) => true,
        JSXAttributeValue::ExpressionContainer(c) => match &c.expression {
            JSXExpression::EmptyExpression(_) => true,
            _ => jsx_expr_as_expression(&c.expression).map_or(true, |e| is_static(e)),
        },
        _ => false,
    }
}

/// Extract a callee name string from a call expression.
/// Returns "Foo.bar" for member expressions, "foo" for identifiers.
fn callee_name(expr: &Expression) -> Option<String> {
    match expr {
        Expression::Identifier(id) => Some(id.name.to_string()),
        Expression::StaticMemberExpression(m) => {
            if let Expression::Identifier(obj) = &m.object {
                Some(format!("{}.{}", obj.name, m.property.name))
            } else {
                None
            }
        }
        _ => None,
    }
}

/// True if the call is a pure static call (callee in PURE_CALLS and all args static).
fn is_pure_static_call(call: &CallExpression) -> bool {
    let name = match callee_name(&call.callee) {
        Some(n) => n,
        None => return false,
    };
    if !is_pure_call(&name) {
        return false;
    }
    call.arguments.iter().all(|arg| match arg {
        Argument::SpreadElement(_) => false,
        _ => arg.as_expression().map_or(false, |e| is_static(e)),
    })
}

/// `is_pure_static_call` whose callee root is the global (`global_intact`,
/// memoised per root on the ctx). A file-local `parseInt` or `Math` that
/// returns an accessor must bind live (#5244). Mirrors the JS
/// `isGlobalPureStaticCall`.
fn is_global_pure_static_call(call: &CallExpression, ctx: &Ctx) -> bool {
    if !is_pure_static_call(call) {
        return false;
    }
    let root = match &call.callee {
        Expression::Identifier(id) => id.name.as_str(),
        Expression::StaticMemberExpression(m) => match &m.object {
            Expression::Identifier(obj) => obj.name.as_str(),
            _ => return false,
        },
        _ => return false,
    };
    if let Some(&v) = ctx.pure_root_intact.borrow().get(root) {
        return v;
    }
    let v = global_intact(ctx.source, root);
    ctx.pure_root_intact.borrow_mut().insert(root.to_string(), v);
    v
}

/// Pure-coercion globals (String/Number/Boolean) — referentially transparent
/// functions whose result depends ONLY on their argument. Unlike
/// `is_pure_static_call` (requires all args be literals), only checks the
/// CALLEE shape. The argument's dynamism is handled by the recurse in
/// `is_dynamic_impl`. Mirrors the JS path's `isPureCoercionCall`.
fn is_pure_coercion_call(call: &CallExpression) -> bool {
    let id = match &call.callee {
        Expression::Identifier(id) => id,
        _ => return false,
    };
    let name = id.name.as_str();
    if name != "String" && name != "Number" && name != "Boolean" {
        return false;
    }
    if call.arguments.len() > 1 {
        return false;
    }
    if let Some(arg) = call.arguments.first() {
        if matches!(arg, Argument::SpreadElement(_)) {
            return false;
        }
    }
    true
}

/// The callee of a pure-coercion call is the GLOBAL `String` / `Number` /
/// `Boolean`: the file never rebinds the name (`global_intact`, memoised
/// per name). A file-local `String` that returns an accessor must bind live
/// (#5217). Mirrors the JS `globalIntact(callee.name)` gate.
fn coercion_global_intact(call: &CallExpression, ctx: &Ctx) -> bool {
    let Expression::Identifier(id) = &call.callee else {
        return false;
    };
    let cell = match id.name.as_str() {
        "String" => &ctx.string_global_intact,
        "Number" => &ctx.number_global_intact,
        "Boolean" => &ctx.boolean_global_intact,
        _ => return false,
    };
    *cell.get_or_init(|| global_intact(ctx.source, id.name.as_str()))
}

/// `new` callees whose instances are used as VALUES (`Date`, `URL`, `RegExp`,
/// `Intl.*`): re-constructing one per read is not observable in practice, so a
/// prop-derived const built from one stays inlined and live. Mirrors
/// `isValueConstructor` in jsx.ts.
fn is_value_constructor(callee: &Expression) -> bool {
    match callee {
        Expression::Identifier(id) => matches!(id.name.as_str(), "Date" | "URL" | "RegExp"),
        Expression::StaticMemberExpression(m) => {
            matches!(&m.object, Expression::Identifier(o) if o.name.as_str() == "Intl")
        }
        _ => false,
    }
}

fn is_stateful_call_expr(expr: &Expression) -> bool {
    if let Expression::CallExpression(call) = expr {
        match &call.callee {
            Expression::Identifier(id) => return is_stateful_call(id.name.as_str()),
            // `Posts.useSearch(term)` — the convention lives on the PROPERTY.
            Expression::StaticMemberExpression(m) => {
                return is_factory_convention_name(m.property.name.as_str())
            }
            _ => {}
        }
    }
    false
}

/// Check if a call expression is `signal(...)` or `computed(...)`.
fn is_signal_call_expr(expr: &Expression) -> bool {
    if let Expression::CallExpression(call) = expr {
        if let Expression::Identifier(id) = &call.callee {
            let name = id.name.as_str();
            return name == "signal" || name == "computed";
        }
    }
    false
}

/// Check if an identifier name is an active (non-shadowed) signal variable.
fn is_active_signal(name: &str, ctx: &Ctx) -> bool {
    ctx.signal_vars.contains(name) && !ctx.shadowed_signals.contains(name)
}

/// A bare identifier the Plain Mode pre-pass wrote for `signalOf(x)`
/// (`SIGNAL_OF_MARK` directly before it): the signal ITSELF, never a read.
/// Every bare-signal-as-read site goes through `is_signal_read`. Mirrors
/// `isIdentityRef` in jsx.ts.
fn is_identity_ref(start: u32, ctx: &Ctx) -> bool {
    ctx.source[..start as usize].ends_with(plain::SIGNAL_OF_MARK)
}

/// A bare identifier that READS an active signal (not a `signalOf` identity).
/// Mirrors `isSignalRead` in jsx.ts.
fn is_signal_read(id: &IdentifierReference, ctx: &Ctx) -> bool {
    is_active_signal(id.name.as_str(), ctx) && !is_identity_ref(id.span.start, ctx)
}

/// `sig()` — a zero-arg call of an active signal/computed — returns the callee
/// name. Mirrors jsx.ts `bareSignalCallee`.
fn bare_signal_callee(expr: &Expression, ctx: &Ctx) -> Option<String> {
    if let Expression::CallExpression(call) = expr {
        if !call.arguments.is_empty() {
            return None;
        }
        if let Expression::Identifier(id) = &call.callee {
            if is_active_signal(id.name.as_str(), ctx) {
                return Some(id.name.to_string());
            }
        }
    }
    None
}

/// `props.key` (or `() => props.key`) on a component's props param with a
/// plain identifier key — the shape `_bindProp` binds by descriptor. Mirrors
/// jsx.ts `propMemberRead`.
fn prop_member_read(expr: &Expression, ctx: &Ctx) -> Option<(String, String)> {
    let mut inner = expr;
    if let Expression::ArrowFunctionExpression(arrow) = inner {
        inner = arrow.get_expression()?;
    }
    let inner = unwrap_type_layers(inner);
    if let Expression::StaticMemberExpression(m) = inner {
        if let Expression::Identifier(obj) = &m.object {
            if ctx.props_names.contains(obj.name.as_str()) {
                return Some((obj.name.to_string(), m.property.name.to_string()));
            }
        }
    }
    None
}

/// Check if a call expression creates a selector (`createSelector(...)`).
fn is_selector_call_expr(expr: &Expression) -> bool {
    if let Expression::CallExpression(call) = expr {
        if let Expression::Identifier(id) = &call.callee {
            return id.name.as_str() == "createSelector";
        }
    }
    false
}

/// Check if an identifier name is an active (non-shadowed) selector variable.
fn is_active_selector(name: &str, ctx: &Ctx) -> bool {
    ctx.selector_vars.contains(name) && !ctx.shadowed_selectors.contains(name)
}

/// Conservative reactivity check for the selector-promote bail catalog.
/// Returns true iff the subtree contains a CallExpression whose callee is a
/// known active signal — i.e. an actual reactive read. Plain member access
/// (`row.id`, `obj.deep.x`) returns FALSE even though it would trip the more
/// permissive `is_dynamic` (which also flags props access). That distinction
/// matters for `<For>` row keys — the callback parameter is stable, and its
/// member chain is a safe key for `.subscribe`. Mirrors JS `containsSignalCall`.
fn contains_signal_call(expr: &Expression, ctx: &Ctx) -> bool {
    if let Expression::CallExpression(call) = expr {
        if let Expression::Identifier(id) = &call.callee {
            if is_active_signal(id.name.as_str(), ctx) {
                return true;
            }
        }
    }
    match expr {
        Expression::CallExpression(c) => {
            contains_signal_call(&c.callee, ctx)
                || c.arguments
                    .iter()
                    .any(|a| a.as_expression().map_or(false, |e| contains_signal_call(e, ctx)))
        }
        Expression::StaticMemberExpression(m) => contains_signal_call(&m.object, ctx),
        Expression::ComputedMemberExpression(m) => {
            contains_signal_call(&m.object, ctx) || contains_signal_call(&m.expression, ctx)
        }
        Expression::BinaryExpression(b) => {
            contains_signal_call(&b.left, ctx) || contains_signal_call(&b.right, ctx)
        }
        Expression::LogicalExpression(l) => {
            contains_signal_call(&l.left, ctx) || contains_signal_call(&l.right, ctx)
        }
        Expression::ConditionalExpression(c) => {
            contains_signal_call(&c.test, ctx)
                || contains_signal_call(&c.consequent, ctx)
                || contains_signal_call(&c.alternate, ctx)
        }
        Expression::UnaryExpression(u) => contains_signal_call(&u.argument, ctx),
        Expression::ParenthesizedExpression(p) => contains_signal_call(&p.expression, ctx),
        Expression::TemplateLiteral(t) => t.expressions.iter().any(|e| contains_signal_call(e, ctx)),
        Expression::TSAsExpression(e) => contains_signal_call(&e.expression, ctx),
        Expression::TSSatisfiesExpression(e) => contains_signal_call(&e.expression, ctx),
        Expression::TSNonNullExpression(e) => contains_signal_call(&e.expression, ctx),
        Expression::TSTypeAssertion(e) => contains_signal_call(&e.expression, ctx),
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::CallExpression(call) => {
                contains_signal_call(&call.callee, ctx)
                    || call
                        .arguments
                        .iter()
                        .any(|a| a.as_expression().map_or(false, |e| contains_signal_call(e, ctx)))
            }
            ChainElement::StaticMemberExpression(m) => contains_signal_call(&m.object, ctx),
            ChainElement::ComputedMemberExpression(m) => {
                contains_signal_call(&m.object, ctx) || contains_signal_call(&m.expression, ctx)
            }
            ChainElement::PrivateFieldExpression(p) => contains_signal_call(&p.object, ctx),
            ChainElement::TSNonNullExpression(e) => contains_signal_call(&e.expression, ctx),
        },
        _ => false,
    }
}

/// Detect the `selector(key) ? consequent : alternate` ternary shape for
/// effect-free promotion to `selector.subscribe(key, m => ...)`. Mirrors
/// JS backend's `tryDirectSelectorTernary` — conservative, bails on every
/// shape we can't prove safe. See JS comment for the full bail catalog.
struct SelectorTernary {
    selector_ref: String,
    key_expr: String,
    consequent: String,
    alternate: String,
}

fn try_direct_selector_ternary(
    expr_node: &Expression,
    ctx: &mut Ctx,
) -> Option<SelectorTernary> {
    // Unwrap a leading arrow function expression body (`() => sel(k) ? a : b`).
    // oxc represents `(x) => expr` with the expression hanging off `body`
    // body's single statement wrapping the expression.
    let mut inner: &Expression = expr_node;
    if let Expression::ArrowFunctionExpression(arrow) = expr_node {
        if let Some(e) = arrow.get_expression() {
            inner = e;
        }
    }
    while let Expression::ParenthesizedExpression(p) = inner {
        inner = &p.expression;
    }
    let cond = match inner {
        Expression::ConditionalExpression(c) => c,
        _ => return None,
    };
    let test_call = match &cond.test {
        Expression::CallExpression(c) => c,
        _ => return None,
    };
    if test_call.arguments.len() != 1 {
        return None;
    }
    let callee_name = match &test_call.callee {
        Expression::Identifier(id) => id.name.to_string(),
        _ => return None,
    };
    if !is_active_selector(&callee_name, ctx) {
        return None;
    }
    let key_arg = test_call.arguments.first()?.as_expression()?;
    if contains_signal_call(key_arg, ctx) {
        return None;
    }
    if contains_signal_call(&cond.consequent, ctx) {
        return None;
    }
    if contains_signal_call(&cond.alternate, ctx) {
        return None;
    }
    let key_expr = slice_expr(key_arg, ctx);
    let consequent = slice_expr(&cond.consequent, ctx);
    let alternate = slice_expr(&cond.alternate, ctx);
    Some(SelectorTernary {
        selector_ref: callee_name,
        key_expr,
        consequent,
        alternate,
    })
}

/// Result of `try_direct_signal_method_call`: the signal reference (for
/// `_bindDirect` first arg) and the method-call suffix (e.g. `.toFixed(2)`)
/// applied to `v` in the updater body.
struct SignalMethodCall {
    signal_ref: String,
    method_call: String,
}

/// Detect `signalRef().method(...args)` where `method` is in the pure
/// primitive safelist and args are non-reactive. Mirrors JS backend's
/// `tryDirectSignalMethodCall` byte-for-byte. Used by `emit_reactive_text_child`
/// to auto-promote `<span>{count().toFixed(2)}</span>` to
/// `_bindDirect(count, (v) => { textNode.data = v.toFixed(2) })`.
fn try_direct_signal_method_call(
    expr_node: &Expression,
    ctx: &mut Ctx,
) -> Option<SignalMethodCall> {
    let mut inner: &Expression = expr_node;
    if let Expression::ArrowFunctionExpression(arrow) = expr_node {
        if let Some(e) = arrow.get_expression() {
            inner = e;
        }
    }
    while let Expression::ParenthesizedExpression(p) = inner {
        inner = &p.expression;
    }
    let method_call_expr = match inner {
        Expression::CallExpression(c) => c,
        _ => return None,
    };
    // Method callee must be a non-computed static member expression.
    let method_callee = match &method_call_expr.callee {
        Expression::StaticMemberExpression(m) => m,
        _ => return None,
    };
    let method_name = method_callee.property.name.as_str();
    if !is_pure_primitive_method(method_name) {
        return None;
    }
    // Receiver must be a zero-arg call to a known signal identifier.
    let recv = match &method_callee.object {
        Expression::CallExpression(c) => c,
        _ => return None,
    };
    if !recv.arguments.is_empty() {
        return None;
    }
    let sig_name = match &recv.callee {
        Expression::Identifier(id) => id.name.to_string(),
        _ => return None,
    };
    if !is_active_signal(&sig_name, ctx) {
        return None;
    }
    // Method args must not contain reactive reads.
    for arg in &method_call_expr.arguments {
        match arg {
            Argument::SpreadElement(_) => return None,
            _ => {
                if let Some(e) = arg.as_expression() {
                    if contains_signal_call(e, ctx) {
                        return None;
                    }
                }
            }
        }
    }
    // Slice `.method(...args)` from source — prepend the dot.
    let method_start = method_callee.property.span().start as usize;
    let method_end = method_call_expr.span().end as usize;
    let method_call = format!(".{}", &ctx.source[method_start..method_end]);
    Some(SignalMethodCall {
        signal_ref: sig_name,
        method_call,
    })
}

/// Number / String / Boolean prototype methods that are provably pure.
/// MUST stay in sync with JS backend's `PURE_PRIMITIVE_METHODS`.
fn is_pure_primitive_method(name: &str) -> bool {
    matches!(
        name,
        "toFixed"
            | "toExponential"
            | "toPrecision"
            | "toString"
            | "valueOf"
            | "toUpperCase"
            | "toLowerCase"
            | "toLocaleUpperCase"
            | "toLocaleLowerCase"
            | "trim"
            | "trimStart"
            | "trimEnd"
            | "slice"
            | "substring"
            | "substr"
            | "charAt"
            | "charCodeAt"
            | "codePointAt"
            | "padStart"
            | "padEnd"
            | "repeat"
            | "normalize"
            | "concat"
            | "startsWith"
            | "endsWith"
            | "includes"
            | "indexOf"
            | "lastIndexOf"
            | "at"
    )
}

/// Every name a binding PATTERN introduces — nested object/array patterns,
/// defaults, rest. Mirrors the JS backend's `collectPatternNames`.
fn collect_pattern_names(p: &BindingPattern, out: &mut Vec<String>) {
    match p {
        BindingPattern::BindingIdentifier(id) => out.push(id.name.to_string()),
        BindingPattern::ObjectPattern(obj) => {
            for prop in &obj.properties {
                collect_pattern_names(&prop.value, out);
            }
            if let Some(rest) = &obj.rest {
                collect_pattern_names(&rest.argument, out);
            }
        }
        BindingPattern::ArrayPattern(arr) => {
            for el in arr.elements.iter().flatten() {
                collect_pattern_names(el, out);
            }
            if let Some(rest) = &arr.rest {
                collect_pattern_names(&rest.argument, out);
            }
        }
        BindingPattern::AssignmentPattern(asg) => collect_pattern_names(&asg.left, out),
    }
}

/// A name a function binds plus, for a plain `const x = …` declarator, its
/// initializer (so callers can apply their "re-declared as the same kind"
/// carve-out). Mirrors the JS backend's `FunctionBinding`.
struct FunctionBinding<'a, 'b> {
    name: String,
    init: Option<&'b Expression<'a>>,
}

/// Every name a FUNCTION binds — params plus every declaration in its body at
/// ANY block depth (variable declarations of any pattern, function/class
/// declarations, `catch (e)`, `for` heads, and the same inside
/// `if`/`try`/`switch`/loops/labels). Nested function and class BODIES are
/// not descended — they get their own scope pass. Block scoping is
/// deliberately flattened (a name bound anywhere shadows for the whole
/// function): that can only SKIP an auto-call, never mis-call a non-signal.
/// Mirrors the JS backend's `collectFunctionBindings` — both backends walk
/// the identical statement set.
fn collect_function_bindings<'a, 'b>(
    params: &'b oxc_ast::ast::FormalParameters<'a>,
    body: Option<&'b oxc_ast::ast::FunctionBody<'a>>,
) -> Vec<FunctionBinding<'a, 'b>> {
    let mut out = Vec::new();
    let mut names = Vec::new();
    for param in &params.items {
        collect_pattern_names(&param.pattern, &mut names);
    }
    if let Some(rest) = &params.rest {
        collect_pattern_names(&rest.rest.argument, &mut names);
    }
    for name in names {
        out.push(FunctionBinding { name, init: None });
    }
    if let Some(body) = body {
        collect_statement_bindings(&body.statements, &mut out);
    }
    out
}

fn collect_statement_bindings<'a, 'b>(stmts: &'b [Statement<'a>], out: &mut Vec<FunctionBinding<'a, 'b>>) {
    for stmt in stmts {
        collect_statement_binding(stmt, out);
    }
}

fn collect_variable_declaration<'a, 'b>(
    decl: &'b oxc_ast::ast::VariableDeclaration<'a>,
    out: &mut Vec<FunctionBinding<'a, 'b>>,
) {
    for declarator in &decl.declarations {
        if let BindingPattern::BindingIdentifier(id) = &declarator.id {
            out.push(FunctionBinding { name: id.name.to_string(), init: declarator.init.as_ref() });
        } else {
            let mut names = Vec::new();
            collect_pattern_names(&declarator.id, &mut names);
            for name in names {
                out.push(FunctionBinding { name, init: None });
            }
        }
    }
}

fn collect_statement_binding<'a, 'b>(stmt: &'b Statement<'a>, out: &mut Vec<FunctionBinding<'a, 'b>>) {
    match stmt {
        Statement::VariableDeclaration(decl) => collect_variable_declaration(decl, out),
        Statement::FunctionDeclaration(func) => {
            if let Some(id) = &func.id {
                out.push(FunctionBinding { name: id.name.to_string(), init: None });
            }
        }
        Statement::ClassDeclaration(class) => {
            if let Some(id) = &class.id {
                out.push(FunctionBinding { name: id.name.to_string(), init: None });
            }
        }
        Statement::BlockStatement(block) => collect_statement_bindings(&block.body, out),
        Statement::IfStatement(if_stmt) => {
            collect_statement_binding(&if_stmt.consequent, out);
            if let Some(alt) = &if_stmt.alternate {
                collect_statement_binding(alt, out);
            }
        }
        Statement::ForStatement(for_stmt) => {
            if let Some(oxc_ast::ast::ForStatementInit::VariableDeclaration(decl)) = &for_stmt.init {
                collect_variable_declaration(decl, out);
            }
            collect_statement_binding(&for_stmt.body, out);
        }
        Statement::ForInStatement(for_in) => {
            if let oxc_ast::ast::ForStatementLeft::VariableDeclaration(decl) = &for_in.left {
                collect_variable_declaration(decl, out);
            }
            collect_statement_binding(&for_in.body, out);
        }
        Statement::ForOfStatement(for_of) => {
            if let oxc_ast::ast::ForStatementLeft::VariableDeclaration(decl) = &for_of.left {
                collect_variable_declaration(decl, out);
            }
            collect_statement_binding(&for_of.body, out);
        }
        Statement::WhileStatement(w) => collect_statement_binding(&w.body, out),
        Statement::DoWhileStatement(d) => collect_statement_binding(&d.body, out),
        Statement::LabeledStatement(l) => collect_statement_binding(&l.body, out),
        Statement::TryStatement(t) => {
            collect_statement_bindings(&t.block.body, out);
            if let Some(handler) = &t.handler {
                if let Some(param) = &handler.param {
                    let mut names = Vec::new();
                    collect_pattern_names(&param.pattern, &mut names);
                    for name in names {
                        out.push(FunctionBinding { name, init: None });
                    }
                }
                collect_statement_bindings(&handler.body.body, out);
            }
            if let Some(fin) = &t.finalizer {
                collect_statement_bindings(&fin.body, out);
            }
        }
        Statement::SwitchStatement(sw) => {
            for case in &sw.cases {
                collect_statement_bindings(&case.consequent, out);
            }
        }
        _ => {}
    }
}

/// Find declarations/params in a function that shadow signal names — a
/// same-named re-declaration that is ITSELF `signal(...)` is not a shadow.
/// Mirrors JS `findShadowingNames`.
fn find_shadowing_names(node: &oxc_ast::ast::Function, ctx: &Ctx) -> Vec<String> {
    shadowing_signal_names(collect_function_bindings(&node.params, node.body.as_deref()), ctx)
}

/// Arrow function variant of find_shadowing_names.
fn find_shadowing_names_arrow(node: &ArrowFunctionExpression, ctx: &Ctx) -> Vec<String> {
    shadowing_signal_names(collect_function_bindings(&node.params, node.get_function_body()), ctx)
}

fn shadowing_signal_names(bindings: Vec<FunctionBinding>, ctx: &Ctx) -> Vec<String> {
    let mut shadows = Vec::new();
    for b in bindings {
        if is_active_signal(b.name.as_str(), ctx) && !b.init.is_some_and(is_signal_call_expr) {
            shadows.push(b.name);
        }
    }
    shadows
}

/// Check if an identifier name is an active (non-shadowed) JSX-returning fn.
/// Mirrors JS `isActiveJsxFn` (PZ-02).
fn is_active_jsx_fn(name: &str, ctx: &Ctx) -> bool {
    ctx.jsx_fn_vars.contains(name) && !ctx.shadowed_jsx_fns.contains(name)
}

/// Value shape that IS JSX after unwrapping value-transparent layers — a
/// direct element/fragment, or a conditional/logical whose branch is
/// (`cond ? <b/> : v`, `flag && <b/>`). Deliberately narrow — mirrors JS
/// `returnsJsxValue` 1:1 (PZ-02).
fn returns_jsx_value(expr: &Expression) -> bool {
    let u = unwrap_type_layers(expr);
    match u {
        Expression::JSXElement(_) | Expression::JSXFragment(_) => true,
        Expression::ConditionalExpression(c) => {
            returns_jsx_value(&c.consequent) || returns_jsx_value(&c.alternate)
        }
        Expression::LogicalExpression(l) => {
            returns_jsx_value(&l.left) || returns_jsx_value(&l.right)
        }
        _ => false,
    }
}

/// Any `return` statement in this statement subtree whose argument
/// `returns_jsx_value` — statement-recursive, does NOT descend into nested
/// functions (an inner closure's return is not this function's return).
/// Mirrors JS `fnReturnsJsx`'s block-body scan (PZ-02).
fn stmt_has_jsx_return(stmt: &Statement) -> bool {
    match stmt {
        Statement::ReturnStatement(ret) => ret
            .argument
            .as_ref()
            .map_or(false, |a| returns_jsx_value(a)),
        Statement::IfStatement(s) => {
            stmt_has_jsx_return(&s.consequent)
                || s.alternate.as_ref().map_or(false, |a| stmt_has_jsx_return(a))
        }
        Statement::BlockStatement(b) => b.body.iter().any(stmt_has_jsx_return),
        Statement::ForStatement(f) => stmt_has_jsx_return(&f.body),
        Statement::ForInStatement(f) => stmt_has_jsx_return(&f.body),
        Statement::ForOfStatement(f) => stmt_has_jsx_return(&f.body),
        Statement::WhileStatement(w) => stmt_has_jsx_return(&w.body),
        Statement::DoWhileStatement(d) => stmt_has_jsx_return(&d.body),
        Statement::SwitchStatement(s) => s
            .cases
            .iter()
            .any(|c| c.consequent.iter().any(stmt_has_jsx_return)),
        Statement::TryStatement(t) => {
            t.block.body.iter().any(stmt_has_jsx_return)
                || t
                    .handler
                    .as_ref()
                    .map_or(false, |h| h.body.body.iter().any(stmt_has_jsx_return))
                || t
                    .finalizer
                    .as_ref()
                    .map_or(false, |f| f.body.iter().any(stmt_has_jsx_return))
        }
        Statement::LabeledStatement(l) => stmt_has_jsx_return(&l.body),
        _ => false,
    }
}

/// Does this function DECLARATION/EXPRESSION return JSX on any path?
fn fn_returns_jsx(func: &oxc_ast::ast::Function) -> bool {
    func.body
        .as_ref()
        .map_or(false, |b| b.statements.iter().any(stmt_has_jsx_return))
}

/// Does this arrow return JSX? Concise body, or any block-body return.
fn arrow_returns_jsx(arrow: &ArrowFunctionExpression) -> bool {
    if let Some(expr) = arrow.get_expression() {
        return returns_jsx_value(expr);
    }
    arrow
        .get_function_body()
        .is_some_and(|b| b.statements.iter().any(stmt_has_jsx_return))
}

/// Is this declarator init (parens-unwrapped) a JSX-returning fn value?
/// Mirrors JS `isJsxFnInit` (PZ-02).
fn is_jsx_fn_init(init: &Expression) -> bool {
    let mut e = init;
    while let Expression::ParenthesizedExpression(p) = e {
        e = &p.expression;
    }
    match e {
        Expression::ArrowFunctionExpression(a) => arrow_returns_jsx(a),
        Expression::FunctionExpression(f) => fn_returns_jsx(f),
        _ => false,
    }
}

/// Is this init a JSX COLLECTION — an array literal with >=1 JSX element
/// (`[<a/>, <b/>]`) or a `.map()` whose callback returns JSX
/// (`items.map(i => <li/>)`)? A bare `{x}` child of such a binding must be
/// MOUNTED (`_mountSlot` -> `mountChild`, which renders arrays element-by-
/// element), not text-coerced — pre-fix the compiler baked
/// `textContent = arr`, stringifying a VNode[] to "[object Object]".
/// Mirrors JS `isJsxCollectionInit` 1:1.
fn is_jsx_collection_init(init: &Expression) -> bool {
    let mut e = init;
    while let Expression::ParenthesizedExpression(p) = e {
        e = &p.expression;
    }
    match e {
        Expression::ArrayExpression(arr) => arr.elements.iter().any(|el| match el {
            ArrayExpressionElement::SpreadElement(_) => false,
            _ => el.as_expression().map_or(false, |ex| returns_jsx_value(ex)),
        }),
        Expression::CallExpression(call) => {
            if let Expression::StaticMemberExpression(m) = &call.callee {
                if m.property.name.as_str() == "map" {
                    if let Some(last) = call.arguments.last() {
                        if let Some(ex) = last.as_expression() {
                            return match ex {
                                Expression::ArrowFunctionExpression(a) => arrow_returns_jsx(a),
                                Expression::FunctionExpression(f) => fn_returns_jsx(f),
                                _ => false,
                            };
                        }
                    }
                }
            }
            false
        }
        _ => false,
    }
}

/// PZ-02: is this (type-layer-unwrapped) child expression a call to an
/// in-file JSX-returning helper? Accepts the bare call (`{cell(x)}`) and the
/// concise-arrow accessor form (`{() => cell(x)}`, body type-layer
/// transparent). Member calls and block-body arrows bail. Mirrors JS
/// `isJsxHelperCall` 1:1.
fn is_jsx_helper_call(expr: &Expression, ctx: &Ctx) -> bool {
    let mut inner = expr;
    if let Expression::ArrowFunctionExpression(arrow) = inner {
        match arrow.get_expression() {
            Some(body) => inner = unwrap_type_layers(body),
            None => return false,
        }
    }
    if let Expression::CallExpression(call) = inner {
        if let Expression::Identifier(id) = &call.callee {
            return is_active_jsx_fn(id.name.as_str(), ctx);
        }
    }
    false
}

/// PZ-02: register a named function DECLARATION returning JSX as a
/// JSX-returning helper binding — registered at its statement position (a
/// helper declared AFTER the JSX that calls it is NOT tracked; both backends
/// agree on this source-order boundary). Mirrors the JS walkNode arm.
fn maybe_register_jsx_fn_decl(func: &oxc_ast::ast::Function, ctx: &mut Ctx) {
    if let Some(id) = &func.id {
        if fn_returns_jsx(func) {
            ctx.jsx_fn_vars.insert(id.name.to_string());
        }
    }
}

/// `find_shadowing_names` applied to `jsx_fn_vars` — a same-named re-decl
/// that is ITSELF a JSX-returning fn is not a shadow (mirrors the
/// `is_signal_call_expr` carve-out). Mirrors JS `findShadowingJsxFnNames` (PZ-02).
fn find_shadowing_jsx_fn_names(node: &oxc_ast::ast::Function, ctx: &Ctx) -> Vec<String> {
    shadowing_jsx_fn_names(collect_function_bindings(&node.params, node.body.as_deref()), ctx)
}

/// Arrow variant of `find_shadowing_jsx_fn_names`.
fn find_shadowing_jsx_fn_names_arrow(node: &ArrowFunctionExpression, ctx: &Ctx) -> Vec<String> {
    shadowing_jsx_fn_names(collect_function_bindings(&node.params, node.get_function_body()), ctx)
}

fn shadowing_jsx_fn_names(bindings: Vec<FunctionBinding>, ctx: &Ctx) -> Vec<String> {
    let mut shadows = Vec::new();
    for b in bindings {
        if is_active_jsx_fn(b.name.as_str(), ctx) && !b.init.is_some_and(is_jsx_fn_init) {
            shadows.push(b.name);
        }
    }
    shadows
}

/// Finds an `await` / `yield` at the visited node's own function level: nested
/// function bodies are skipped, JSX is walked. See `contains_suspension`.
struct SuspensionFinder {
    found: bool,
}

impl<'a> Visit<'a> for SuspensionFinder {
    fn visit_await_expression(&mut self, _: &AwaitExpression<'a>) {
        self.found = true;
    }
    fn visit_yield_expression(&mut self, _: &YieldExpression<'a>) {
        self.found = true;
    }
    fn visit_function(&mut self, _: &Function<'a>, _: oxc_syntax::scope::ScopeFlags) {}
    fn visit_arrow_function_expression(&mut self, _: &ArrowFunctionExpression<'a>) {}
}

/// Does evaluating this expression SUSPEND the function it sits in (an `await`
/// or `yield` outside any nested function)? Such an expression is a VALUE,
/// evaluated once: it never moves into an accessor the compiler builds (`_rp`,
/// `() => …` children and attributes, `_tpl` bind callbacks, `_fuse`,
/// `_ssrDeferred`), which are plain arrows that cannot hold an `await` (#5006).
/// Mirrors `containsSuspension` in jsx.ts.
fn contains_suspension(expr: &Expression, ctx: &mut Ctx) -> bool {
    match expr {
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => return false,
        Expression::AwaitExpression(_) | Expression::YieldExpression(_) => return true,
        _ => {}
    }
    let span = expr.span();
    let key = (span.start, span.end);
    if let Some(&cached) = ctx.suspension_cache.get(&key) {
        return cached;
    }
    let mut finder = SuspensionFinder { found: false };
    finder.visit_expression(expr);
    ctx.suspension_cache.insert(key, finder.found);
    finder.found
}

/// `contains_suspension` over a JSX element's attributes and children. A
/// template ROOT's `key` is skipped: it is emitted verbatim as `_tpl`'s fourth
/// argument, evaluated at the call site. Mirrors `elementContainsSuspension`.
fn element_contains_suspension(el: &JSXElement, is_root: bool) -> bool {
    let mut finder = SuspensionFinder { found: false };
    for attr in &el.opening_element.attributes {
        if is_root {
            if let JSXAttributeItem::Attribute(a) = attr {
                if jsx_attr_name(&a.name) == "key" {
                    continue;
                }
            }
        }
        finder.visit_jsx_attribute_item(attr);
        if finder.found {
            return true;
        }
    }
    for child in &el.children {
        finder.visit_jsx_child(child);
        if finder.found {
            return true;
        }
    }
    false
}

/// Fused isDynamic: contains non-pure call OR accesses props/prop-derived vars.
/// Cached by node identity (address).
fn is_dynamic(expr: &Expression, ctx: &mut Ctx) -> bool {
    // An `await`/`yield` expression is a value evaluated once, never wrapped.
    // Checked before the cache. Mirrors JS `isDynamic`.
    if contains_suspension(expr, ctx) {
        return false;
    }
    let key = expr as *const Expression as usize;
    if let Some(&cached) = ctx.is_dynamic_cache.get(&key) {
        return cached;
    }
    let result = is_dynamic_impl(expr, ctx);
    ctx.is_dynamic_cache.insert(key, result);
    result
}

/// `trail.join('/')` on an array of the file, in an attribute or a child of a DOM
/// element: a plain value. Mirrors jsx.ts `isPlainMethodCall`.
fn is_plain_method_call(call: &CallExpression, ctx: &mut Ctx) -> bool {
    if !built_in_calls::names_built_in_method(call) {
        return false;
    }
    prepare_plain_calls(ctx);
    is_known_plain_call(call, ctx)
}

fn prepare_plain_calls(ctx: &mut Ctx) {
    if ctx.built_ins.is_none() {
        ctx.built_ins = Some(built_in_calls::built_ins(ctx.program));
        taken_values(ctx);
    }
}

fn is_known_plain_call(call: &CallExpression, ctx: &Ctx) -> bool {
    if !ctx.built_ins.as_ref().is_some_and(|b| b.is_plain(call)) {
        return false;
    }
    !ctx.ssr || ctx.taken_values.as_ref().is_some_and(|v| !v.is_changed_elsewhere(call))
}

/// The length of a string or an array that the file made. After `prepare_plain_calls`.
fn is_own_length(m: &StaticMemberExpression, ctx: &Ctx) -> bool {
    ctx.built_ins.as_ref().is_some_and(|b| b.is_own_length(m))
}

/// A call that makes no binding, whatever is around it. Mirrors jsx.ts
/// `isPlainCall`; after `prepare_plain_calls`.
fn is_plain_call(call: &CallExpression, ctx: &Ctx) -> bool {
    is_global_pure_static_call(call, ctx)
        || (is_pure_coercion_call(call) && coercion_global_intact(call, ctx))
        || is_known_plain_call(call, ctx)
}

fn is_dynamic_impl(expr: &Expression, ctx: &mut Ctx) -> bool {
    match expr {
        Expression::CallExpression(call) => {
            if is_global_pure_static_call(call, ctx) {
                // Pure static call (all literal args) — fall through to recurse.
            } else if is_pure_coercion_call(call) && coercion_global_intact(call, ctx) {
                // Pure coercion (String/Number/Boolean as global, never
                // rebound in the file: `coercion_global_intact`, #5217) — the
                // FUNCTION is referentially transparent. Whether the CALL is
                // dynamic depends on its arguments. Fall through to the
                // recurse logic; mirrors JS path's isPureCoercionCall.
            } else if !is_plain_method_call(call, ctx) {
                return true;
            }
        }
        Expression::TaggedTemplateExpression(_) => return true,
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => return false,
        _ => {}
    }
    // Props access: member expression on props name
    if let Expression::StaticMemberExpression(m) = expr {
        if let Expression::Identifier(obj) = &m.object {
            if ctx.props_names.contains(obj.name.as_str()) {
                return true;
            }
        }
    }
    // Props access via optional chaining
    if let Expression::ChainExpression(c) = expr {
        if let ChainElement::StaticMemberExpression(m) = &c.expression {
            if let Expression::Identifier(obj) = &m.object {
                if ctx.props_names.contains(obj.name.as_str()) {
                    return true;
                }
            }
        }
    }
    // Prop-derived variable reference
    if let Expression::Identifier(id) = expr {
        if ctx.prop_derived_vars.contains_key(id.name.as_str()) {
            return true;
        }
        // Signal variable reference — treated as dynamic (will be auto-called)
        if is_signal_read(id, ctx) {
            return true;
        }
    }
    // Recurse into children (but not into functions)
    expr_children_any_dynamic(expr, ctx)
}

fn expr_children_any_dynamic(expr: &Expression, ctx: &mut Ctx) -> bool {
    match expr {
        Expression::BinaryExpression(b) => {
            is_dynamic(&b.left, ctx) || is_dynamic(&b.right, ctx)
        }
        Expression::LogicalExpression(l) => {
            is_dynamic(&l.left, ctx) || is_dynamic(&l.right, ctx)
        }
        Expression::ConditionalExpression(c) => {
            is_dynamic(&c.test, ctx) || is_dynamic(&c.consequent, ctx) || is_dynamic(&c.alternate, ctx)
        }
        Expression::UnaryExpression(u) => is_dynamic(&u.argument, ctx),
        Expression::UpdateExpression(_) => true, // updates are always dynamic
        // A class expression runs user code where it is written (static blocks,
        // static initializers, computed keys): dynamic, as jsx.ts classifies it.
        Expression::ClassExpression(_) => true,
        Expression::SequenceExpression(s) => s.expressions.iter().any(|e| is_dynamic(e, ctx)),
        Expression::ParenthesizedExpression(p) => is_dynamic(&p.expression, ctx),
        Expression::TemplateLiteral(t) => t.expressions.iter().any(|e| is_dynamic(e, ctx)),
        // `sig.set` by reference — a stable function, not a reactive read.
        Expression::StaticMemberExpression(m) if is_signal_method_ref(m, ctx, &[]) => false,
        Expression::StaticMemberExpression(m) => is_dynamic(&m.object, ctx),
        Expression::ComputedMemberExpression(m) => {
            is_dynamic(&m.object, ctx) || is_dynamic(&m.expression, ctx)
        }
        Expression::CallExpression(call) => {
            // Already checked if the call itself is non-pure above.
            // For pure calls, check args.
            is_dynamic(&call.callee, ctx)
                || call.arguments.iter().any(|a| match a {
                    Argument::SpreadElement(s) => is_dynamic(&s.argument, ctx),
                    _ => a.as_expression().map_or(false, |e| is_dynamic(e, ctx)),
                })
        }
        Expression::ArrayExpression(arr) => arr.elements.iter().any(|el| match el {
            ArrayExpressionElement::SpreadElement(s) => is_dynamic(&s.argument, ctx),
            _ => el.as_expression().map_or(false, |e| is_dynamic(e, ctx)),
        }),
        Expression::ObjectExpression(obj) => obj.properties.iter().any(|p| match p {
            ObjectPropertyKind::ObjectProperty(prop) => {
                is_dynamic(&prop.value, ctx)
                    || (prop.computed && is_dynamic_property_key(&prop.key, ctx))
            }
            ObjectPropertyKind::SpreadProperty(s) => is_dynamic(&s.argument, ctx),
        }),
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::CallExpression(call) => {
                if !is_global_pure_static_call(call, ctx) {
                    return true;
                }
                is_dynamic(&call.callee, ctx)
                    || call.arguments.iter().any(|a| match a {
                        Argument::SpreadElement(s) => is_dynamic(&s.argument, ctx),
                        _ => a.as_expression().map_or(false, |e| is_dynamic(e, ctx)),
                    })
            }
            // `sig?.set` by reference — a stable function, not a reactive read,
            // exactly like the non-optional `sig.set` arm below. Mirrors JS
            // `isSignalMethodRef`, which sees through the optional member.
            ChainElement::StaticMemberExpression(m) if is_signal_method_ref(m, ctx, &[]) => false,
            ChainElement::StaticMemberExpression(m) => is_dynamic(&m.object, ctx),
            ChainElement::ComputedMemberExpression(m) => {
                is_dynamic(&m.object, ctx) || is_dynamic(&m.expression, ctx)
            }
            ChainElement::PrivateFieldExpression(p) => is_dynamic(&p.object, ctx),
            ChainElement::TSNonNullExpression(e) => is_dynamic(&e.expression, ctx),
        },
        Expression::AssignmentExpression(a) => is_dynamic(&a.right, ctx),
        Expression::AwaitExpression(a) => is_dynamic(&a.argument, ctx),
        Expression::YieldExpression(y) => {
            y.argument.as_ref().map_or(false, |a| is_dynamic(a, ctx))
        }
        // Like the JS generic recursion: dynamic only when the callee or an
        // argument is. `client={new QueryClient()}` is a fixed value; wrapping
        // it in `_rp` made every props read construct a new instance.
        Expression::NewExpression(n) => {
            is_dynamic(&n.callee, ctx)
                || n.arguments.iter().any(|a| match a {
                    Argument::SpreadElement(s) => is_dynamic(&s.argument, ctx),
                    _ => a.as_expression().map_or(false, |e| is_dynamic(e, ctx)),
                })
        }
        // Don't recurse into function expressions
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => false,
        // TypeScript expression wrappers — recurse through
        Expression::TSAsExpression(e) => is_dynamic(&e.expression, ctx),
        Expression::TSSatisfiesExpression(e) => is_dynamic(&e.expression, ctx),
        Expression::TSNonNullExpression(e) => is_dynamic(&e.expression, ctx),
        Expression::TSTypeAssertion(e) => is_dynamic(&e.expression, ctx),
        // JSX elements: recurse into attributes and children to detect calls
        Expression::JSXElement(el) => {
            // Check attributes for dynamic expressions
            for attr in &el.opening_element.attributes {
                match attr {
                    JSXAttributeItem::Attribute(a) => {
                        if let Some(JSXAttributeValue::ExpressionContainer(c)) = &a.value {
                            if let Some(e) = jsx_expr_as_expression(&c.expression) {
                                if is_dynamic(e, ctx) {
                                    return true;
                                }
                            }
                        }
                    }
                    JSXAttributeItem::SpreadAttribute(s) => {
                        if is_dynamic(&s.argument, ctx) {
                            return true;
                        }
                    }
                }
            }
            // Check children
            for child in &el.children {
                if jsx_child_is_dynamic(child, ctx) {
                    return true;
                }
            }
            false
        }
        Expression::JSXFragment(frag) => {
            for child in &frag.children {
                if jsx_child_is_dynamic(child, ctx) {
                    return true;
                }
            }
            false
        }
        _ => false,
    }
}

/// Is the DEPENDENCY SET of this expression provably the same on every run?
/// (#3782) The combined template `_bind` tracks only on its FIRST run, so a
/// read short-circuited on that run (`a() && b()`, `?:`, `??`, `?.`), made
/// inside a user function that reads conditionally, or through a props getter
/// whose own body does, never subscribes. Only provably-stable expressions may
/// use `_bind`; the rest take `renderEffect`. `cond` = we are inside a branch
/// that may be skipped. Mirrors `hasFixedDeps` in jsx.ts — verdicts must be
/// byte-identical (native-equivalence + fuzz lock it).
fn has_fixed_deps(expr: &Expression, cond: bool, ctx: &mut Ctx) -> bool {
    match expr {
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => true,
        Expression::TaggedTemplateExpression(_)
        | Expression::AwaitExpression(_)
        | Expression::YieldExpression(_)
        | Expression::NewExpression(_) => false,
        Expression::CallExpression(call) => call_has_fixed_deps(call, cond, ctx),
        Expression::Identifier(id) => {
            if !is_dynamic(expr, ctx) {
                return true;
            }
            if is_signal_read(id, ctx) && !ctx.prop_derived_vars.contains_key(id.name.as_str()) {
                return !cond;
            }
            false
        }
        Expression::StaticMemberExpression(m) => {
            if let Expression::Identifier(obj) = &m.object {
                if ctx.props_names.contains(obj.name.as_str()) {
                    return false;
                }
            }
            has_fixed_deps(&m.object, cond, ctx)
        }
        Expression::ComputedMemberExpression(m) => {
            has_fixed_deps(&m.object, cond, ctx)
                && has_fixed_deps(&m.expression, cond || m.optional, ctx)
        }
        Expression::ConditionalExpression(c) => {
            has_fixed_deps(&c.test, cond, ctx)
                && has_fixed_deps(&c.consequent, true, ctx)
                && has_fixed_deps(&c.alternate, true, ctx)
        }
        Expression::LogicalExpression(l) => {
            has_fixed_deps(&l.left, cond, ctx) && has_fixed_deps(&l.right, true, ctx)
        }
        Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BigIntLiteral(_)
        | Expression::RegExpLiteral(_)
        | Expression::StringLiteral(_)
        | Expression::ThisExpression(_) => true,
        Expression::ParenthesizedExpression(p) => has_fixed_deps(&p.expression, cond, ctx),
        Expression::TSAsExpression(e) => has_fixed_deps(&e.expression, cond, ctx),
        Expression::TSSatisfiesExpression(e) => has_fixed_deps(&e.expression, cond, ctx),
        Expression::TSNonNullExpression(e) => has_fixed_deps(&e.expression, cond, ctx),
        Expression::TSTypeAssertion(e) => has_fixed_deps(&e.expression, cond, ctx),
        Expression::UnaryExpression(u) => has_fixed_deps(&u.argument, cond, ctx),
        Expression::BinaryExpression(b) => {
            has_fixed_deps(&b.left, cond, ctx) && has_fixed_deps(&b.right, cond, ctx)
        }
        Expression::SequenceExpression(s) => {
            s.expressions.iter().all(|e| has_fixed_deps(e, cond, ctx))
        }
        Expression::TemplateLiteral(t) => {
            t.expressions.iter().all(|e| has_fixed_deps(e, cond, ctx))
        }
        Expression::ArrayExpression(arr) => arr.elements.iter().all(|el| match el {
            ArrayExpressionElement::SpreadElement(s) => has_fixed_deps(&s.argument, cond, ctx),
            ArrayExpressionElement::Elision(_) => true,
            _ => el.as_expression().map_or(false, |e| has_fixed_deps(e, cond, ctx)),
        }),
        Expression::ObjectExpression(obj) => obj.properties.iter().all(|p| match p {
            ObjectPropertyKind::ObjectProperty(prop) => {
                (!prop.computed
                    || prop
                        .key
                        .as_expression()
                        .map_or(false, |k| has_fixed_deps(k, cond, ctx)))
                    && has_fixed_deps(&prop.value, cond, ctx)
            }
            ObjectPropertyKind::SpreadProperty(s) => has_fixed_deps(&s.argument, cond, ctx),
        }),
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::CallExpression(call) => call_has_fixed_deps(call, cond, ctx),
            ChainElement::StaticMemberExpression(m) => {
                if let Expression::Identifier(obj) = &m.object {
                    if ctx.props_names.contains(obj.name.as_str()) {
                        return false;
                    }
                }
                has_fixed_deps(&m.object, cond, ctx)
            }
            ChainElement::ComputedMemberExpression(m) => {
                has_fixed_deps(&m.object, cond, ctx)
                    && has_fixed_deps(&m.expression, cond || m.optional, ctx)
            }
            ChainElement::TSNonNullExpression(e) => has_fixed_deps(&e.expression, cond, ctx),
            ChainElement::PrivateFieldExpression(_) => false,
        },
        _ => false,
    }
}

fn call_has_fixed_deps(call: &CallExpression, cond: bool, ctx: &mut Ctx) -> bool {
    if let Expression::Identifier(id) = &call.callee {
        if call.arguments.is_empty() && is_active_signal(id.name.as_str(), ctx) {
            return !cond;
        }
    }
    if is_global_pure_static_call(call, ctx) {
        return true;
    }
    if is_pure_coercion_call(call) && coercion_global_intact(call, ctx) {
        return call.arguments.iter().all(|a| match a {
            Argument::SpreadElement(_) => false,
            _ => a.as_expression().map_or(false, |e| has_fixed_deps(e, cond, ctx)),
        });
    }
    false
}

/// Entry point: classify the attr value the way `unwrap_accessor` slices it.
fn attr_has_fixed_deps(expr: &Expression, ctx: &mut Ctx) -> bool {
    match expr {
        Expression::ArrowFunctionExpression(arrow) => match arrow.get_expression() {
            Some(body) => has_fixed_deps(body, false, ctx),
            None => false, // block body is emitted as an IIFE — an opaque call
        },
        Expression::FunctionExpression(_) => false,
        _ => has_fixed_deps(expr, false, ctx),
    }
}

fn jsx_child_is_dynamic(child: &JSXChild, ctx: &mut Ctx) -> bool {
    match child {
        JSXChild::ExpressionContainer(c) => {
            if let Some(e) = jsx_expr_as_expression(&c.expression) {
                is_dynamic(e, ctx)
            } else {
                false
            }
        }
        JSXChild::Element(el) => {
            // Recurse: check if this element's attrs/children have dynamic content
            for attr in &el.opening_element.attributes {
                match attr {
                    JSXAttributeItem::Attribute(a) => {
                        if let Some(JSXAttributeValue::ExpressionContainer(c)) = &a.value {
                            if let Some(e) = jsx_expr_as_expression(&c.expression) {
                                if is_dynamic(e, ctx) {
                                    return true;
                                }
                            }
                        }
                    }
                    JSXAttributeItem::SpreadAttribute(s) => {
                        if is_dynamic(&s.argument, ctx) {
                            return true;
                        }
                    }
                }
            }
            el.children.iter().any(|c| jsx_child_is_dynamic(c, ctx))
        }
        JSXChild::Fragment(frag) => frag.children.iter().any(|c| jsx_child_is_dynamic(c, ctx)),
        // `{...props.kids}`: the spread child's expression is read like any
        // child expression (the JS backend's child walk visits it).
        JSXChild::Spread(sp) => is_dynamic(&sp.expression, ctx),
        _ => false,
    }
}

fn is_dynamic_property_key(key: &PropertyKey, ctx: &mut Ctx) -> bool {
    match key {
        PropertyKey::StaticIdentifier(_) | PropertyKey::StringLiteral(_) | PropertyKey::NumericLiteral(_) => false,
        _ => key.as_expression().map_or(false, |e| is_dynamic(e, ctx)),
    }
}

/// accessesProps — checks if expression reads from props names or prop-derived vars.
/// Used by sliceExpr to decide if resolution is needed.
fn accesses_props(expr: &Expression, ctx: &Ctx) -> bool {
    match expr {
        Expression::StaticMemberExpression(m) => {
            if let Expression::Identifier(obj) = &m.object {
                if ctx.props_names.contains(obj.name.as_str()) {
                    return true;
                }
            }
            accesses_props(&m.object, ctx)
        }
        Expression::ComputedMemberExpression(m) => {
            if let Expression::Identifier(obj) = &m.object {
                if ctx.props_names.contains(obj.name.as_str()) {
                    return true;
                }
            }
            accesses_props(&m.object, ctx) || accesses_props(&m.expression, ctx)
        }
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::StaticMemberExpression(m) => {
                if let Expression::Identifier(obj) = &m.object {
                    if ctx.props_names.contains(obj.name.as_str()) {
                        return true;
                    }
                }
                accesses_props(&m.object, ctx)
            }
            ChainElement::ComputedMemberExpression(m) => {
                if let Expression::Identifier(obj) = &m.object {
                    if ctx.props_names.contains(obj.name.as_str()) {
                        return true;
                    }
                }
                accesses_props(&m.object, ctx) || accesses_props(&m.expression, ctx)
            }
            ChainElement::CallExpression(call) => {
                accesses_props(&call.callee, ctx)
                    || call.arguments.iter().any(|a| {
                        a.as_expression().map_or(false, |e| accesses_props(e, ctx))
                    })
            }
            ChainElement::PrivateFieldExpression(p) => accesses_props(&p.object, ctx),
            ChainElement::TSNonNullExpression(e) => accesses_props(&e.expression, ctx),
        },
        Expression::Identifier(id) => ctx.prop_derived_vars.contains_key(id.name.as_str()),
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => false,
        _ => expr_children_any_accesses_props(expr, ctx),
    }
}

fn jsx_element_accesses_props(el: &JSXElement, ctx: &Ctx) -> bool {
    el.opening_element.attributes.iter().any(|attr| match attr {
        JSXAttributeItem::Attribute(a) => match &a.value {
            Some(JSXAttributeValue::ExpressionContainer(c)) => {
                jsx_expr_as_expression(&c.expression).map_or(false, |e| accesses_props(e, ctx))
            }
            _ => false,
        },
        JSXAttributeItem::SpreadAttribute(s) => accesses_props(&s.argument, ctx),
    }) || el.children.iter().any(|c| jsx_child_accesses_props(c, ctx))
}

fn jsx_child_accesses_props(child: &JSXChild, ctx: &Ctx) -> bool {
    match child {
        JSXChild::ExpressionContainer(c) => {
            jsx_expr_as_expression(&c.expression).map_or(false, |e| accesses_props(e, ctx))
        }
        JSXChild::Element(el) => jsx_element_accesses_props(el, ctx),
        JSXChild::Fragment(frag) => frag.children.iter().any(|c| jsx_child_accesses_props(c, ctx)),
        _ => false,
    }
}

fn expr_children_any_accesses_props(expr: &Expression, ctx: &Ctx) -> bool {
    match expr {
        Expression::BinaryExpression(b) => accesses_props(&b.left, ctx) || accesses_props(&b.right, ctx),
        Expression::LogicalExpression(l) => accesses_props(&l.left, ctx) || accesses_props(&l.right, ctx),
        Expression::ConditionalExpression(c) => {
            accesses_props(&c.test, ctx)
                || accesses_props(&c.consequent, ctx)
                || accesses_props(&c.alternate, ctx)
        }
        Expression::UnaryExpression(u) => accesses_props(&u.argument, ctx),
        Expression::ParenthesizedExpression(p) => accesses_props(&p.expression, ctx),
        Expression::TemplateLiteral(t) => t.expressions.iter().any(|e| accesses_props(e, ctx)),
        // Mirror the shapes `collect_prop_derived_idents` resolves: this gate
        // only decides WHETHER the inliner runs, so it must be a superset of
        // the collector or a prop-derived read in that position is silently
        // left as the stale setup-time binding (JS `accessesProps` is generic
        // over every child kind).
        Expression::TaggedTemplateExpression(t) => {
            accesses_props(&t.tag, ctx) || t.quasi.expressions.iter().any(|e| accesses_props(e, ctx))
        }
        Expression::NewExpression(n) => {
            accesses_props(&n.callee, ctx)
                || n.arguments.iter().any(|a| match a {
                    Argument::SpreadElement(s) => accesses_props(&s.argument, ctx),
                    _ => a.as_expression().map_or(false, |e| accesses_props(e, ctx)),
                })
        }
        Expression::AwaitExpression(a) => accesses_props(&a.argument, ctx),
        Expression::YieldExpression(y) => y.argument.as_ref().map_or(false, |a| accesses_props(a, ctx)),
        Expression::AssignmentExpression(a) => accesses_props(&a.right, ctx),
        Expression::UpdateExpression(u) => match &u.argument {
            SimpleAssignmentTarget::AssignmentTargetIdentifier(id) => {
                ctx.prop_derived_vars.contains_key(id.name.as_str())
            }
            SimpleAssignmentTarget::StaticMemberExpression(m) => accesses_props(&m.object, ctx),
            SimpleAssignmentTarget::ComputedMemberExpression(m) => {
                accesses_props(&m.object, ctx) || accesses_props(&m.expression, ctx)
            }
            SimpleAssignmentTarget::TSAsExpression(e) => accesses_props(&e.expression, ctx),
            SimpleAssignmentTarget::TSSatisfiesExpression(e) => accesses_props(&e.expression, ctx),
            SimpleAssignmentTarget::TSNonNullExpression(e) => accesses_props(&e.expression, ctx),
            SimpleAssignmentTarget::TSTypeAssertion(e) => accesses_props(&e.expression, ctx),
            _ => false,
        },
        // JSX produced inside an expression (`cond && <b>{h.c()}</b>`): the
        // collector walks its attrs + children, so the gate must too.
        Expression::JSXElement(el) => jsx_element_accesses_props(el, ctx),
        Expression::JSXFragment(frag) => frag.children.iter().any(|c| jsx_child_accesses_props(c, ctx)),
        Expression::TSAsExpression(e) => accesses_props(&e.expression, ctx),
        Expression::TSSatisfiesExpression(e) => accesses_props(&e.expression, ctx),
        Expression::TSNonNullExpression(e) => accesses_props(&e.expression, ctx),
        Expression::TSTypeAssertion(e) => accesses_props(&e.expression, ctx),
        Expression::SequenceExpression(s) => s.expressions.iter().any(|e| accesses_props(e, ctx)),
        Expression::CallExpression(call) => {
            accesses_props(&call.callee, ctx)
                || call.arguments.iter().any(|a| match a {
                    Argument::SpreadElement(s) => accesses_props(&s.argument, ctx),
                    _ => a.as_expression().map_or(false, |e| accesses_props(e, ctx)),
                })
        }
        Expression::ObjectExpression(obj) => obj.properties.iter().any(|p| match p {
            ObjectPropertyKind::ObjectProperty(prop) => {
                accesses_props(&prop.value, ctx)
                    || (prop.computed
                        && prop.key.as_expression().is_some_and(|e| accesses_props(e, ctx)))
            }
            ObjectPropertyKind::SpreadProperty(s) => accesses_props(&s.argument, ctx),
        }),
        Expression::ArrayExpression(arr) => arr.elements.iter().any(|el| match el {
            ArrayExpressionElement::SpreadElement(s) => accesses_props(&s.argument, ctx),
            _ => el.as_expression().map_or(false, |e| accesses_props(e, ctx)),
        }),
        _ => false,
    }
}

/// Mirror JS `accessesProps` when the node IS a function passed DIRECTLY as a
/// binding (an event handler / accessor-fn): descend ONE level into the
/// function's own body and report whether it references a prop-derived ident.
///
/// `accesses_props` keeps its `Arrow|Function => false` arm so a function that
/// appears as a CHILD (`foo(() => send(a))`) stays skipped — exactly JS's
/// `forEachChildFast` child-skip. This helper is the other half of that
/// asymmetry: it is called ONLY at the `slice_expr` gate, so when the function
/// is the binding expr itself (`onClick={() => send(a)}`) its body IS
/// descended. Nested functions inside the body stay skipped because the body
/// walk recurses through `accesses_props` (whose arrow/fn arm is `false`), and
/// nested function/class declarations are dropped by `stmt_accesses_props`.
///
/// Over-approximation is intentional and JS-faithful: this only decides WHETHER
/// to run the inliner; `resolve_expr_with_props` → `collect_prop_derived_idents`
/// is the precise pass that applies `pd_minus` shadow filtering (a locally
/// shadowed name resolves to nothing → emit is unchanged → still correct). JS's
/// `accessesProps` ignores local shadowing the same way.
fn fn_body_accesses_props(expr: &Expression, ctx: &Ctx) -> bool {
    let stmts = match expr {
        Expression::ArrowFunctionExpression(a) => match a.get_expression() {
            // Concise `(p) => p.x`. Under oxc 0.126 this arrived as a synthetic
            // ExpressionStatement and flowed through `stmt_accesses_props`; 0.147
            // exposes the expression directly, so check it here or every concise
            // arrow silently stops counting as a props access.
            Some(e) => return accesses_props(e, ctx),
            None => a.get_function_body().map_or(&[][..], |b| &b.statements),
        },
        Expression::FunctionExpression(f) => match &f.body {
            Some(b) => &b.statements[..],
            None => return false,
        },
        _ => return false,
    };
    stmts.iter().any(|s| stmt_accesses_props(s, ctx))
}

/// Statement-level companion to `fn_body_accesses_props` — mirrors the shape of
/// `collect_pd_in_stmt` (the inliner's body walker) but as a boolean check that
/// calls `accesses_props` on contained expressions. Nested function/class
/// declarations fall through to `_ => false` (skipped, matching JS).
fn stmt_accesses_props(stmt: &Statement, ctx: &Ctx) -> bool {
    match stmt {
        Statement::ExpressionStatement(s) => accesses_props(&s.expression, ctx),
        Statement::ReturnStatement(s) => {
            s.argument.as_ref().map_or(false, |a| accesses_props(a, ctx))
        }
        Statement::ThrowStatement(s) => accesses_props(&s.argument, ctx),
        Statement::VariableDeclaration(d) => d
            .declarations
            .iter()
            .any(|decl| decl.init.as_ref().map_or(false, |i| accesses_props(i, ctx))),
        Statement::IfStatement(s) => {
            accesses_props(&s.test, ctx)
                || stmt_accesses_props(&s.consequent, ctx)
                || s.alternate.as_ref().map_or(false, |a| stmt_accesses_props(a, ctx))
        }
        Statement::BlockStatement(b) => b.body.iter().any(|s| stmt_accesses_props(s, ctx)),
        Statement::ForStatement(f) => {
            (match &f.init {
                Some(ForStatementInit::VariableDeclaration(d)) => d
                    .declarations
                    .iter()
                    .any(|decl| decl.init.as_ref().map_or(false, |i| accesses_props(i, ctx))),
                _ => false,
            }) || f.test.as_ref().map_or(false, |t| accesses_props(t, ctx))
                || f.update.as_ref().map_or(false, |u| accesses_props(u, ctx))
                || stmt_accesses_props(&f.body, ctx)
        }
        Statement::ForInStatement(f) => {
            accesses_props(&f.right, ctx) || stmt_accesses_props(&f.body, ctx)
        }
        Statement::ForOfStatement(f) => {
            accesses_props(&f.right, ctx) || stmt_accesses_props(&f.body, ctx)
        }
        Statement::WhileStatement(w) => {
            accesses_props(&w.test, ctx) || stmt_accesses_props(&w.body, ctx)
        }
        Statement::DoWhileStatement(d) => {
            stmt_accesses_props(&d.body, ctx) || accesses_props(&d.test, ctx)
        }
        Statement::SwitchStatement(s) => {
            accesses_props(&s.discriminant, ctx)
                || s.cases.iter().any(|case| {
                    case.test.as_ref().map_or(false, |t| accesses_props(t, ctx))
                        || case.consequent.iter().any(|st| stmt_accesses_props(st, ctx))
                })
        }
        Statement::TryStatement(t) => {
            t.block.body.iter().any(|s| stmt_accesses_props(s, ctx))
                || t
                    .handler
                    .as_ref()
                    .map_or(false, |h| h.body.body.iter().any(|s| stmt_accesses_props(s, ctx)))
                || t
                    .finalizer
                    .as_ref()
                    .map_or(false, |f| f.body.iter().any(|s| stmt_accesses_props(s, ctx)))
        }
        Statement::LabeledStatement(l) => stmt_accesses_props(&l.body, ctx),
        _ => false,
    }
}

fn should_wrap(expr: &Expression, ctx: &mut Ctx) -> bool {
    match expr {
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => return false,
        _ => {}
    }
    if is_static(expr) {
        return false;
    }
    if let Expression::CallExpression(call) = expr {
        if is_global_pure_static_call(call, ctx) {
            return false;
        }
    }
    is_dynamic(expr, ctx)
}

// ─── Static JSX detection (for hoisting) ─────────────────────────────────────

/// Mirror of JS `isStaticJSXNode`: DOM only, at every level. A component's name
/// is bound where the element is written, not at module scope (#5363).
fn is_static_jsx_node(el: &JSXElement) -> bool {
    !is_component_element(el)
        && is_static_attrs(&el.opening_element.attributes)
        && el.children.iter().all(is_static_jsx_child)
}

fn is_static_jsx_fragment(frag: &JSXFragment) -> bool {
    frag.children.iter().all(is_static_jsx_child)
}

fn is_static_attrs(attrs: &[JSXAttributeItem]) -> bool {
    attrs.iter().all(|attr| match attr {
        JSXAttributeItem::SpreadAttribute(_) => false,
        JSXAttributeItem::Attribute(a) => match &a.value {
            None => true,
            Some(JSXAttributeValue::StringLiteral(_)) => true,
            Some(JSXAttributeValue::ExpressionContainer(c)) => match &c.expression {
                JSXExpression::EmptyExpression(_) => true,
                _ => jsx_expr_as_expression(&c.expression).map_or(true, |e| is_static(e)),
            },
            _ => false,
        },
    })
}

fn is_static_jsx_child(child: &JSXChild) -> bool {
    match child {
        JSXChild::Text(_) => true,
        JSXChild::Element(el) => is_static_jsx_node(el),
        JSXChild::Fragment(frag) => is_static_jsx_fragment(frag),
        JSXChild::ExpressionContainer(c) => match &c.expression {
            JSXExpression::EmptyExpression(_) => true,
            _ => jsx_expr_as_expression(&c.expression).map_or(true, |e| is_static(e)),
        },
        _ => false,
    }
}

/// Try to get an &Expression from a JSXExpression (which inherits Expression variants).
fn jsx_expr_as_expression<'a>(jsx_expr: &'a JSXExpression<'a>) -> Option<&'a Expression<'a>> {
    match jsx_expr {
        JSXExpression::EmptyExpression(_) => None,
        _ => jsx_expr.as_expression(),
    }
}

// ─── JSX helpers ─────────────────────────────────────────────────────────────

fn jsx_tag_name<'a>(el: &'a JSXElement<'a>) -> &'a str {
    match &el.opening_element.name {
        JSXElementName::Identifier(id) => id.name.as_str(),
        JSXElementName::IdentifierReference(id) => id.name.as_str(),
        _ => "",
    }
}

fn is_self_closing(el: &JSXElement) -> bool {
    el.closing_element.is_none()
}

/// `<select … value=…>` or `<select {...spread}>` (a plain `select` tag with a
/// `value` attribute, or a spread that may carry one: the compiler cannot see
/// inside it). Mirrors the JS `isSelectWithValue`.
fn is_select_with_value(opening: &JSXOpeningElement) -> bool {
    matches!(&opening.name, JSXElementName::Identifier(name) if name.name.as_str() == "select")
        && opening.attributes.iter().any(|a| match a {
            JSXAttributeItem::SpreadAttribute(_) => true,
            JSXAttributeItem::Attribute(attr) => jsx_attr_name(&attr.name) == "value",
        })
}

fn attr_expression<'b, 'a>(attr: &'b JSXAttribute<'a>) -> Option<&'b Expression<'a>> {
    match &attr.value {
        Some(JSXAttributeValue::ExpressionContainer(c)) => c.expression.as_expression().map(unwrap_value_layers),
        _ => None,
    }
}

/// The text of a string literal, `""` for a number, `None` for anything that can
/// change. Mirrors the JS `literalInputText`.
fn literal_input_text<'a>(attr: &JSXAttribute<'a>) -> Option<std::borrow::Cow<'a, str>> {
    match &attr.value {
        None => return Some("".into()),
        Some(JSXAttributeValue::StringLiteral(s)) => return Some(js_text(s.value)),
        _ => {}
    }
    match attr_expression(attr)? {
        Expression::StringLiteral(s) => Some(js_text(s.value)),
        Expression::NumericLiteral(_) => Some("".into()),
        Expression::TemplateLiteral(t) if t.expressions.is_empty() => {
            Some(t.quasis.first().and_then(|q| q.value.cooked).map_or("".into(), js_text))
        }
        Expression::UnaryExpression(u) if matches!(unwrap_value_layers(&u.argument), Expression::NumericLiteral(_)) => {
            Some("".into())
        }
        _ => None,
    }
}

/// `visible() ? 'text' : 'password'`: both take any text. Mirrors the JS
/// `isPasswordToggle`.
fn is_password_toggle(attr: &JSXAttribute) -> bool {
    let takes_any_text = |side: &Expression| {
        matches!(unwrap_value_layers(side), Expression::StringLiteral(s) if matches!(&*js_text(s.value), "text" | "password"))
    };
    matches!(attr_expression(attr), Some(Expression::ConditionalExpression(c))
        if takes_any_text(&c.consequent) && takes_any_text(&c.alternate))
}

/// An `<input>` whose value the browser may change when another attribute is
/// written: its `type` is an expression, or it is a range with a limit that is an
/// expression or stands behind the value. A spread may carry the value and the
/// limits. It does not count as a `type`: `{...form.register('email')}` is how
/// most fields are written, so every app with a form would pay for a range.
/// Mirrors the JS `isInputWithLimits`.
fn is_input_with_limits(opening: &JSXOpeningElement) -> bool {
    if !matches!(&opening.name, JSXElementName::Identifier(name) if name.name.as_str() == "input") {
        return false;
    }
    let mut has_value = false;
    let mut is_range = false;
    let mut is_type_open = false;
    let mut is_limit_open = false;
    for item in &opening.attributes {
        let JSXAttributeItem::Attribute(attr) = item else {
            has_value = true;
            is_limit_open = true;
            continue;
        };
        let name = jsx_attr_name(&attr.name);
        if name == "value" || name == "defaultValue" {
            has_value = true;
        }
        if !matches!(&*name, "type" | "min" | "max" | "step") {
            continue;
        }
        let text = literal_input_text(attr);
        if text.is_none() || has_value {
            is_limit_open = true;
        }
        if name == "type" {
            is_type_open = text.is_none() && !is_password_toggle(attr);
            is_range = text.is_some_and(|t| t.eq_ignore_ascii_case("range"));
        }
    }
    has_value && (is_type_open || (is_range && is_limit_open))
}

/// The controls of a module that need a handler of the runtime.
#[derive(Default)]
struct Controls {
    has_select_value: bool,
    has_input_limits: bool,
}

impl<'a> Visit<'a> for Controls {
    fn visit_jsx_opening_element(&mut self, it: &JSXOpeningElement<'a>) {
        self.has_select_value |= is_select_with_value(it);
        self.has_input_limits |= is_input_with_limits(it);
        oxc_ast_visit::walk::walk_jsx_opening_element(self, it);
    }
}

/// Mirrors the JS check in `buildMaps`.
fn find_controls(program: &Program) -> Controls {
    let mut controls = Controls::default();
    controls.visit_program(program);
    controls
}

/// Does expr contain JSX (element or fragment)?
/// Does this expression subtree contain a JSX element/fragment anywhere?
///
/// This is the text-vs-vnode CHILD classifier: a JSX child that "contains JSX"
/// mounts as a VNODE (`_mountSlot`); one that doesn't binds as TEXT
/// (`_bind .data` / `textContent`). It MUST mirror the JS oracle
/// (`jsx.ts:containsJSXInExpr`), which is a GENERIC recursive walk over every
/// child node (`forEachChild`). The previous hand-rolled arm-by-arm version
/// drifted from that oracle and mis-classified nested-JSX shapes as TEXT —
/// `obj?.map(x => <jsx/>)` (ChainExpression) and IIFEs `(() => <jsx/>)()`
/// (CallExpression callee) each rendered `[object Object]`. A generic
/// `oxc_ast_visit::Visit` walk produces classification IDENTICAL to the JS
/// backend BY CONSTRUCTION (both visit every node), which kills the entire
/// "RS misses a nested-JSX shape" class instead of patching shapes one at a
/// time. Finding ANY JSX is sufficient, so the visitor short-circuits descent
/// into a matched element's own children.
fn contains_jsx_in_expr(expr: &Expression) -> bool {
    struct JsxFinder {
        found: bool,
    }
    impl<'a> Visit<'a> for JsxFinder {
        fn visit_jsx_element(&mut self, _it: &JSXElement<'a>) {
            self.found = true;
        }
        fn visit_jsx_fragment(&mut self, _it: &JSXFragment<'a>) {
            self.found = true;
        }
    }
    let mut finder = JsxFinder { found: false };
    finder.visit_expression(expr);
    finder.found
}

fn is_children_expression(expr: &Expression, expr_text: &str) -> bool {
    match expr {
        Expression::StaticMemberExpression(m) => {
            m.property.name.as_str() == "children"
        }
        Expression::Identifier(id) => id.name.as_str() == "children",
        _ => expr_text.ends_with(".children") || expr_text == "children",
    }
}

// ─── Prop-derived variable resolution ────────────────────────────────────────

/// Locate the prop-derived declarator whose INITIALIZER has span `target` and
/// return the identifier references to other prop-derived vars inside it.
///
/// A generic `oxc_ast_visit::Visit` walk, not a hand-rolled arm-by-arm match:
/// the initializer can sit in ANY container a component can live in (object
/// literal methods and properties, higher-order wrappers, class fields, array
/// elements, ternary branches, `export default {…}`), and a hand-enumerated
/// walk misses some of them. A miss used to fall through to the raw source and
/// close over a captured const, silently losing reactivity (native emitted
/// `_rp(() => (a + 1))` where JS emitted `_rp(() => ((props.s) + 1))`).
///
/// Subtrees that cannot contain the target are pruned by span. Returning the
/// init expression itself would need a `'a` lifetime the visitor's `&mut self`
/// methods do not carry, so the visitor computes what the caller needs.
fn find_init_prop_derived_idents(
    program: &Program,
    target: Span,
    prop_derived_vars: &FxHashMap<String, Span>,
) -> Option<(Vec<(u32, u32, String, bool)>, FxHashSet<String>)> {
    struct InitFinder<'b> {
        target: Span,
        vars: &'b FxHashMap<String, Span>,
        out: Option<(Vec<(u32, u32, String, bool)>, FxHashSet<String>)>,
    }
    impl<'a, 'b> Visit<'a> for InitFinder<'b> {
        fn visit_variable_declarator(&mut self, it: &VariableDeclarator<'a>) {
            if let Some(init) = &it.init {
                if init.span() == self.target {
                    let mut idents = Vec::new();
                    collect_prop_derived_idents(init, self.vars, &mut idents);
                    self.out = Some((idents, span_bound_names(init)));
                    return;
                }
            }
            oxc_ast_visit::walk::walk_variable_declarator(self, it);
        }
        fn visit_statement(&mut self, it: &Statement<'a>) {
            if self.out.is_none() && it.span().contains_inclusive(self.target) {
                oxc_ast_visit::walk::walk_statement(self, it);
            }
        }
        fn visit_expression(&mut self, it: &Expression<'a>) {
            if self.out.is_none() && it.span().contains_inclusive(self.target) {
                oxc_ast_visit::walk::walk_expression(self, it);
            }
        }
    }
    let mut finder = InitFinder { target, vars: prop_derived_vars, out: None };
    finder.visit_program(program);
    finder.out
}

/// Does this statement END with a closing block (so a following `(` starts a NEW statement)?
fn statement_ends_with_block(st: &Statement) -> bool {
    match st {
        Statement::BlockStatement(_)
        | Statement::FunctionDeclaration(_)
        | Statement::ClassDeclaration(_)
        | Statement::TryStatement(_)
        | Statement::SwitchStatement(_) => true,
        Statement::IfStatement(i) => {
            statement_ends_with_block(i.alternate.as_ref().unwrap_or(&i.consequent))
        }
        Statement::ForStatement(f) => statement_ends_with_block(&f.body),
        Statement::ForInStatement(f) => statement_ends_with_block(&f.body),
        Statement::ForOfStatement(f) => statement_ends_with_block(&f.body),
        Statement::WhileStatement(w) => statement_ends_with_block(&w.body),
        Statement::LabeledStatement(l) => statement_ends_with_block(&l.body),
        Statement::WithStatement(w) => statement_ends_with_block(&w.body),
        _ => false,
    }
}

/// Collects the start of every expression statement, in a statement LIST, that follows a statement which does not
/// already end itself (`;` or a closing block). Mirrors the JS backend's `needsLeadingSemicolon`.
struct AsiHazardFinder<'s> {
    source: &'s str,
    starts: FxHashSet<u32>,
}

impl<'a, 's> Visit<'a> for AsiHazardFinder<'s> {
    fn visit_statements(&mut self, it: &oxc_allocator::Vec<'a, Statement<'a>>) {
        for i in 1..it.len() {
            if let Statement::ExpressionStatement(e) = &it[i] {
                let prev = &it[i - 1];
                let end = prev.span().end as usize;
                if !statement_ends_with_block(prev)
                    && end > 0
                    && self.source.as_bytes().get(end - 1) != Some(&b';')
                {
                    self.starts.insert(e.span.start);
                }
            }
        }
        oxc_ast_visit::walk::walk_statements(self, it);
    }
}

/// ASI hazard — see the JS backend's `needsLeadingSemicolon` for the full reasoning. In a semicolon-free body,
/// a statement whose first token is an inlined name begins with `(` after substitution, and the previous line
/// absorbs it. A `;` is only emitted in a statement LIST (never as the sole body of an `if`, where it would
/// terminate the `if` with an empty statement).
fn needs_leading_semicolon(ctx: &Ctx, start: u32) -> bool {
    ctx.asi_hazards
        .get_or_init(|| {
            let mut finder = AsiHazardFinder { source: ctx.source, starts: FxHashSet::default() };
            finder.visit_program(ctx.program);
            finder.starts
        })
        .contains(&start)
}

/// Resolve prop-derived var to its inlined text (with transitive resolution).
/// Uses AST-based identifier resolution to correctly skip identifiers inside
/// string literals, comments, template literal quasis, and property-name positions.
fn resolve_var_to_string(var_name: &str, ctx: &mut Ctx) -> String {
    // Cache by the entry's init span start, NOT the name: two lexically distinct
    // prop-derived consts can share a name (sibling components / blocks).
    let cache_key = ctx.prop_derived_vars.get(var_name).map(|sp| sp.start).unwrap_or(u32::MAX);
    if let Some(cached) = ctx.resolved_cache.get(&cache_key) {
        return cached.clone();
    }
    if ctx.resolving.contains(var_name) {
        let mut cycle_keys: Vec<&str> = ctx.resolving.iter().map(|s| s.as_str()).collect();
        cycle_keys.push(var_name);
        cycle_keys.sort();
        let cycle_key = cycle_keys.join(",");
        if !ctx.warned_cycles.contains(&cycle_key) {
            ctx.warned_cycles.insert(cycle_key);
            let chain_parts: Vec<&str> = ctx.resolving.iter().map(|s| s.as_str()).collect();
            let chain = format!("{} → {}", chain_parts.join(" → "), var_name);
            let msg = format!(
                "[Pyreon] Circular prop-derived const reference: {}. \
                 The cyclic identifier `{}` will use its captured value \
                 instead of being reactively inlined. Break the cycle by reading \
                 from `props.*` directly or restructuring the derivation chain.",
                chain, var_name
            );
            // Warn at offset 0 since we don't have the source node span here
            ctx.warnings.push(CompilerWarning {
                message: msg,
                line: 1,
                column: 0,
                code: "circular-prop-derived".to_string(),
            });
        }
        return var_name.to_string();
    }
    ctx.resolving.insert(var_name.to_string());
    let span = ctx.prop_derived_vars.get(var_name).copied().unwrap();

    // Copy the shared program reference before mutable operations
    let program = ctx.program;
    let found = find_init_prop_derived_idents(program, span, &ctx.prop_derived_vars);
    let resolved = if let Some((mut idents, bound)) = found {
        // AST-based resolution: `idents` are the prop-derived references
        // inside the initializer (collected by the span-matching visitor).
        // Hygiene (jsx.ts `propDerivedEdits`): not inlined where a name the
        // alias's text mentions is bound inside this initializer.
        if !bound.is_empty() {
            idents.retain(|(_, _, name, _)| {
                let sp = ctx.prop_derived_vars.get(name.as_str()).map(|sp| sp.start).unwrap_or(u32::MAX);
                !alias_captured_by(ctx, sp, bound.iter().map(|n| n.as_str()))
            });
        }
        if idents.is_empty() {
            ctx.source[span.start as usize..span.end as usize].to_string()
        } else {
            // Sort by position, deduplicate overlapping
            idents.sort_by_key(|i| i.0);
            let mut deduped: Vec<(u32, u32, String, bool)> = Vec::new();
            for ident in idents {
                if deduped.last().map_or(true, |last| ident.0 >= last.1) {
                    deduped.push(ident);
                }
            }

            // Build replacement string using absolute source offsets
            let mut result = String::new();
            let mut last = span.start;
            for (start, end, ref ident_name, is_shorthand) in &deduped {
                result.push_str(&ctx.source[last as usize..*start as usize]);
                let resolved_ident = resolve_var_to_string(ident_name, ctx);
                // A shorthand-property ident expands to `name: (value)`; a
                // normal reference substitutes `(value)` in place.
                if *is_shorthand {
                    result.push_str(&format!("{}: ({})", ident_name, resolved_ident));
                } else if needs_leading_semicolon(ctx, *start) {
                    result.push_str(&format!(";({})", resolved_ident));
                } else {
                    result.push_str(&format!("({})", resolved_ident));
                }
                last = *end;
            }
            result.push_str(&ctx.source[last as usize..span.end as usize]);
            result
        }
    } else {
        // Fallback: return raw source text unchanged (shouldn't happen in practice)
        ctx.source[span.start as usize..span.end as usize].to_string()
    };

    ctx.resolving.remove(var_name);
    ctx.resolved_cache.insert(cache_key, resolved.clone());
    resolved
}

/// Compose prop-derived substitutions and signal calls against original AST spans.
/// The inlining edits for every prop-derived reference in `expr`, in ORIGINAL
/// source positions. Mirrors the JS backend's `propDerivedEdits`.
fn prop_derived_edits(expr: &Expression, ctx: &mut Ctx) -> Vec<(u32, u32, String)> {
    // Collect identifier references to prop-derived vars in this expression subtree
    let mut idents: Vec<(u32, u32, String, bool)> = Vec::new(); // (start, end, var_name)
    collect_prop_derived_idents(expr, &ctx.prop_derived_vars, &mut idents);
    // Hygiene (jsx.ts `propDerivedEdits`): an alias whose inlined text mentions
    // a name bound anywhere inside this span is not inlined here.
    if !idents.is_empty() {
        let bound = span_bound_names(expr);
        if !bound.is_empty() {
            idents.retain(|(_, _, name, _)| {
                let sp = ctx.prop_derived_vars.get(name.as_str()).map(|sp| sp.start).unwrap_or(u32::MAX);
                !alias_captured_by(ctx, sp, bound.iter().map(|n| n.as_str()))
            });
        }
    }


    // Sort by position, deduplicate overlapping
    idents.sort_by_key(|i| i.0);
    let mut deduped: Vec<(u32, u32, String, bool)> = Vec::new();
    for ident in idents {
        if deduped.last().map_or(true, |last| ident.0 >= last.1) {
            deduped.push(ident);
        }
    }

    // Apply prop expansion and signal auto-calls against the same source span.
    let mut edits: Vec<(u32, u32, String)> = Vec::new();
    for (start, end, var_name, is_shorthand) in deduped {
        let resolved = resolve_var_to_string(&var_name, ctx);
        let text = if is_shorthand {
            format!("{}: ({})", var_name, resolved)
        } else if needs_leading_semicolon(ctx, start) {
            format!(";({})", resolved)
        } else {
            format!("({})", resolved)
        };
        edits.push((start, end, text));
    }
    edits
}

fn resolve_expr_with_props(expr: &Expression, ctx: &mut Ctx) -> String {
    let span = expr.span();
    let mut edits = prop_derived_edits(expr, ctx);
    if !ctx.signal_vars.is_empty() && ctx.signal_vars.len() > ctx.shadowed_signals.len() {
        let mut signals = Vec::new();
        collect_signal_idents(expr, ctx, &mut signals, span.start, span.end, &mut Vec::new());
        for (start, end) in signals {
            let suffix = signal_edit_suffix(&ctx.source, start, end);
            edits.push((start, end, format!("{}{}", &ctx.source[start as usize..end as usize], suffix)));
        }
    }
    if edits.is_empty() {
        return ctx.source[span.start as usize..span.end as usize].to_string();
    }
    edits.sort_by_key(|edit| edit.0);
    let mut result = String::new();
    let mut last = span.start;
    for (start, end, text) in edits {
        result.push_str(&ctx.source[last as usize..start as usize]);
        result.push_str(&text);
        last = end;
    }
    result.push_str(&ctx.source[last as usize..span.end as usize]);
    result
}

/// Names a binding pattern introduces, defaults and rest included.
fn collect_bind_pattern_names(p: &BindingPattern, out: &mut FxHashSet<String>) {
    let mut names = Vec::new();
    collect_pattern_names(p, &mut names);
    out.extend(names);
}

/// The names a function binds: its own (an expression), its parameters and every `var` in its body.
fn function_bound_names(id: Option<&BindingIdentifier>, params: &FormalParameters, body: &[Statement]) -> FxHashSet<String> {
    let mut names = collect_hoisted_var_names(body);
    fn_param_names(params, &mut names);
    names.extend(id.map(|id| id.name.to_string()));
    names.into_iter().collect()
}

/// The names that the head of a `for…in` or `for…of` declares.
fn loop_bound_names(left: &ForStatementLeft) -> FxHashSet<String> {
    let mut bound = FxHashSet::default();
    if let ForStatementLeft::VariableDeclaration(d) = left {
        for decl in &d.declarations {
            collect_bind_pattern_names(&decl.id, &mut bound);
        }
    }
    bound
}

/// prop-derived map minus a set of scope-bound names. R2 parity: a name a
/// nested scope binds shadows the top-level prop-derived const within that
/// subtree, so it must not be substituted there. Byte-equivalent to the JS
/// pass's enter/leave `shadowed` set. Map is tiny (component-body consts) so
/// the clone is cheap; identity is irrelevant (values are Spans).
fn pd_minus(
    pd: &FxHashMap<String, Span>,
    bound: &FxHashSet<String>,
) -> FxHashMap<String, Span> {
    if bound.is_empty() {
        return pd.clone();
    }
    pd.iter()
        .filter(|(k, _)| !bound.contains(k.as_str()))
        .map(|(k, v)| (k.clone(), *v))
        .collect()
}

/// Recurse a JSX element's attributes + children collecting prop-derived
/// idents. JSX introduces no bindings, so `pd` passes through unchanged.
fn collect_pd_in_jsx_element(el: &JSXElement, pd: &FxHashMap<String, Span>, out: &mut Vec<(u32, u32, String, bool)>) {
    for attr in &el.opening_element.attributes {
        match attr {
            JSXAttributeItem::Attribute(a) => {
                if let Some(JSXAttributeValue::ExpressionContainer(c)) = &a.value {
                    if let Some(e) = jsx_expr_as_expression(&c.expression) {
                        collect_prop_derived_idents(e, pd, out);
                    }
                }
            }
            JSXAttributeItem::SpreadAttribute(s) => {
                collect_prop_derived_idents(&s.argument, pd, out);
            }
        }
    }
    for c in &el.children {
        collect_pd_in_jsx_child(c, pd, out);
    }
}

fn collect_pd_in_jsx_child(child: &JSXChild, pd: &FxHashMap<String, Span>, out: &mut Vec<(u32, u32, String, bool)>) {
    match child {
        JSXChild::ExpressionContainer(c) => {
            if let Some(e) = jsx_expr_as_expression(&c.expression) {
                collect_prop_derived_idents(e, pd, out);
            }
        }
        JSXChild::Element(el) => collect_pd_in_jsx_element(el, pd, out),
        JSXChild::Fragment(frag) => {
            for c in &frag.children {
                collect_pd_in_jsx_child(c, pd, out);
            }
        }
        _ => {}
    }
}

/// Walk a block body's statements collecting prop-derived idents. First
/// computes the block's own bound names (declarations) and filters `pd` for
/// the whole block — byte-equivalent to the JS `bindingsIntroducedBy`
/// (BlockStatement) + enter/leave discipline.
fn collect_pd_in_body(stmts: &[Statement], pd: &FxHashMap<String, Span>, out: &mut Vec<(u32, u32, String, bool)>) {
    let mut bound = FxHashSet::default();
    for s in stmts {
        match s {
            Statement::VariableDeclaration(d) => {
                for decl in &d.declarations {
                    collect_bind_pattern_names(&decl.id, &mut bound);
                }
            }
            Statement::FunctionDeclaration(f) => {
                if let Some(id) = &f.id {
                    bound.insert(id.name.to_string());
                }
            }
            Statement::ClassDeclaration(c) => {
                if let Some(id) = &c.id {
                    bound.insert(id.name.to_string());
                }
            }
            _ => {}
        }
    }
    let filtered = pd_minus(pd, &bound);
    for s in stmts {
        collect_pd_in_stmt(s, &filtered, out);
    }
}

fn collect_pd_in_stmt(stmt: &Statement, pd: &FxHashMap<String, Span>, out: &mut Vec<(u32, u32, String, bool)>) {
    match stmt {
        Statement::ExpressionStatement(s) => collect_prop_derived_idents(&s.expression, pd, out),
        Statement::ReturnStatement(s) => {
            if let Some(a) = &s.argument {
                collect_prop_derived_idents(a, pd, out);
            }
        }
        Statement::VariableDeclaration(d) => {
            for decl in &d.declarations {
                if let Some(init) = &decl.init {
                    collect_prop_derived_idents(init, pd, out);
                }
            }
        }
        Statement::IfStatement(s) => {
            collect_prop_derived_idents(&s.test, pd, out);
            collect_pd_in_stmt(&s.consequent, pd, out);
            if let Some(a) = &s.alternate {
                collect_pd_in_stmt(a, pd, out);
            }
        }
        Statement::BlockStatement(b) => collect_pd_in_body(&b.body, pd, out),
        // R13: #687's walker skipped these — a prop-derived const used inside
        // a callback whose body is a while/switch/try/labeled/for shape lost
        // reactivity in the native backend (JS inlined, Rust did not). Same
        // pd_minus/collect_bind_pattern_names shadow-filter discipline as the
        // Block/If arms — byte-equivalent to the JS pass; loop/catch-param
        // bindings shadow correctly (no R2 over-substitution regression).
        Statement::ForStatement(f) => {
            let mut bound = FxHashSet::default();
            if let Some(ForStatementInit::VariableDeclaration(d)) = &f.init {
                for decl in &d.declarations {
                    collect_bind_pattern_names(&decl.id, &mut bound);
                }
            }
            let inner = pd_minus(pd, &bound);
            if let Some(ForStatementInit::VariableDeclaration(d)) = &f.init {
                for decl in &d.declarations {
                    if let Some(i) = &decl.init {
                        collect_prop_derived_idents(i, &inner, out);
                    }
                }
            }
            if let Some(t) = &f.test {
                collect_prop_derived_idents(t, &inner, out);
            }
            if let Some(u) = &f.update {
                collect_prop_derived_idents(u, &inner, out);
            }
            collect_pd_in_stmt(&f.body, &inner, out);
        }
        Statement::ForInStatement(f) => {
            let inner = pd_minus(pd, &loop_bound_names(&f.left));
            collect_prop_derived_idents(&f.right, &inner, out);
            collect_pd_in_stmt(&f.body, &inner, out);
        }
        Statement::ForOfStatement(f) => {
            let inner = pd_minus(pd, &loop_bound_names(&f.left));
            collect_prop_derived_idents(&f.right, &inner, out);
            collect_pd_in_stmt(&f.body, &inner, out);
        }
        Statement::WhileStatement(w) => {
            collect_prop_derived_idents(&w.test, pd, out);
            collect_pd_in_stmt(&w.body, pd, out);
        }
        Statement::DoWhileStatement(d) => {
            collect_pd_in_stmt(&d.body, pd, out);
            collect_prop_derived_idents(&d.test, pd, out);
        }
        Statement::SwitchStatement(s) => {
            collect_prop_derived_idents(&s.discriminant, pd, out);
            // All cases are one scope; the value above is read outside of it.
            let mut names = Vec::new();
            for case in &s.cases {
                block_decl_names(&case.consequent, &mut names);
            }
            let inner = pd_minus(pd, &names.into_iter().collect());
            for case in &s.cases {
                if let Some(t) = &case.test {
                    collect_prop_derived_idents(t, &inner, out);
                }
                for st in &case.consequent {
                    collect_pd_in_stmt(st, &inner, out);
                }
            }
        }
        Statement::TryStatement(t) => {
            collect_pd_in_body(&t.block.body, pd, out);
            if let Some(h) = &t.handler {
                let mut bound = FxHashSet::default();
                if let Some(p) = &h.param {
                    collect_bind_pattern_names(&p.pattern, &mut bound);
                }
                let inner = pd_minus(pd, &bound);
                collect_pd_in_body(&h.body.body, &inner, out);
            }
            if let Some(f) = &t.finalizer {
                collect_pd_in_body(&f.body, pd, out);
            }
        }
        Statement::LabeledStatement(l) => collect_pd_in_stmt(&l.body, pd, out),
        _ => {}
    }
}

/// Walk an expression AST subtree, collecting IdentifierReference nodes whose
/// name matches a prop-derived var. Skips property-name positions (static member
/// `.property`) and shorthand object property keys. Recurses into nested
/// function/JSX scopes with R2-parity shadow filtering (1:1 with the JS pass).
fn collect_prop_derived_idents(
    expr: &Expression,
    prop_derived_vars: &FxHashMap<String, Span>,
    out: &mut Vec<(u32, u32, String, bool)>,
) {
    match expr {
        Expression::Identifier(id) => {
            if prop_derived_vars.contains_key(id.name.as_str()) {
                out.push((id.span.start, id.span.end, id.name.to_string(), false));
            }
        }
        // Static member: only recurse into .object, NOT .property
        Expression::StaticMemberExpression(m) => {
            collect_prop_derived_idents(&m.object, prop_derived_vars, out);
        }
        // Computed member: both object and expression
        Expression::ComputedMemberExpression(m) => {
            collect_prop_derived_idents(&m.object, prop_derived_vars, out);
            collect_prop_derived_idents(&m.expression, prop_derived_vars, out);
        }
        // Binary / logical
        Expression::BinaryExpression(b) => {
            collect_prop_derived_idents(&b.left, prop_derived_vars, out);
            collect_prop_derived_idents(&b.right, prop_derived_vars, out);
        }
        Expression::LogicalExpression(l) => {
            collect_prop_derived_idents(&l.left, prop_derived_vars, out);
            collect_prop_derived_idents(&l.right, prop_derived_vars, out);
        }
        // Conditional (ternary)
        Expression::ConditionalExpression(c) => {
            collect_prop_derived_idents(&c.test, prop_derived_vars, out);
            collect_prop_derived_idents(&c.consequent, prop_derived_vars, out);
            collect_prop_derived_idents(&c.alternate, prop_derived_vars, out);
        }
        // Unary / update
        Expression::UnaryExpression(u) => {
            collect_prop_derived_idents(&u.argument, prop_derived_vars, out);
        }
        Expression::UpdateExpression(u) => {
            collect_prop_derived_idents_in_assignment_target(&u.argument, prop_derived_vars, out);
        }
        // Call expression: callee + args
        Expression::CallExpression(call) => {
            collect_prop_derived_idents(&call.callee, prop_derived_vars, out);
            for arg in &call.arguments {
                match arg {
                    Argument::SpreadElement(s) => {
                        collect_prop_derived_idents(&s.argument, prop_derived_vars, out);
                    }
                    _ => {
                        if let Some(e) = arg.as_expression() {
                            collect_prop_derived_idents(e, prop_derived_vars, out);
                        }
                    }
                }
            }
        }
        // New expression: callee + args
        Expression::NewExpression(n) => {
            collect_prop_derived_idents(&n.callee, prop_derived_vars, out);
            for arg in &n.arguments {
                match arg {
                    Argument::SpreadElement(s) => {
                        collect_prop_derived_idents(&s.argument, prop_derived_vars, out);
                    }
                    _ => {
                        if let Some(e) = arg.as_expression() {
                            collect_prop_derived_idents(e, prop_derived_vars, out);
                        }
                    }
                }
            }
        }
        // Array expression
        Expression::ArrayExpression(arr) => {
            for el in &arr.elements {
                match el {
                    ArrayExpressionElement::SpreadElement(s) => {
                        collect_prop_derived_idents(&s.argument, prop_derived_vars, out);
                    }
                    _ => {
                        if let Some(e) = el.as_expression() {
                            collect_prop_derived_idents(e, prop_derived_vars, out);
                        }
                    }
                }
            }
        }
        // Object expression: recurse into values and computed keys only
        Expression::ObjectExpression(obj) => {
            for prop in &obj.properties {
                match prop {
                    ObjectPropertyKind::ObjectProperty(p) => {
                        // Only recurse into key if computed
                        if p.computed {
                            collect_prop_derived_idents_in_prop_key(&p.key, prop_derived_vars, out);
                        }
                        if p.shorthand {
                            // Shorthand `{ color }`: the value IS the key ident.
                            // A bare substitution would emit a keyless
                            // `{ (pick(props.v)) }` (a syntax error). Record it
                            // with the shorthand marker so substitution expands it
                            // to `{ color: (pick(props.v)) }` — byte-identical to
                            // the JS backend + the explicit `{ color: color }` form.
                            if let Expression::Identifier(id) = &p.value {
                                if prop_derived_vars.contains_key(id.name.as_str()) {
                                    out.push((
                                        id.span.start,
                                        id.span.end,
                                        id.name.to_string(),
                                        true,
                                    ));
                                }
                            }
                        } else {
                            collect_prop_derived_idents(&p.value, prop_derived_vars, out);
                        }
                    }
                    ObjectPropertyKind::SpreadProperty(s) => {
                        collect_prop_derived_idents(&s.argument, prop_derived_vars, out);
                    }
                }
            }
        }
        // Template literal: only expressions (quasis are static text)
        Expression::TemplateLiteral(t) => {
            for e in &t.expressions {
                collect_prop_derived_idents(e, prop_derived_vars, out);
            }
        }
        // Tagged template
        Expression::TaggedTemplateExpression(t) => {
            collect_prop_derived_idents(&t.tag, prop_derived_vars, out);
            for e in &t.quasi.expressions {
                collect_prop_derived_idents(e, prop_derived_vars, out);
            }
        }
        // Sequence expression
        Expression::SequenceExpression(s) => {
            for e in &s.expressions {
                collect_prop_derived_idents(e, prop_derived_vars, out);
            }
        }
        // Parenthesized
        Expression::ParenthesizedExpression(p) => {
            collect_prop_derived_idents(&p.expression, prop_derived_vars, out);
        }
        // Assignment: only right side (left is a target, not a reference)
        Expression::AssignmentExpression(a) => {
            collect_prop_derived_idents(&a.right, prop_derived_vars, out);
        }
        // TypeScript expression wrappers
        Expression::TSAsExpression(e) => {
            collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
        }
        Expression::TSSatisfiesExpression(e) => {
            collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
        }
        Expression::TSNonNullExpression(e) => {
            collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
        }
        Expression::TSTypeAssertion(e) => {
            collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
        }
        // Optional chaining
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::StaticMemberExpression(m) => {
                collect_prop_derived_idents(&m.object, prop_derived_vars, out);
            }
            ChainElement::ComputedMemberExpression(m) => {
                collect_prop_derived_idents(&m.object, prop_derived_vars, out);
                collect_prop_derived_idents(&m.expression, prop_derived_vars, out);
            }
            ChainElement::CallExpression(call) => {
                collect_prop_derived_idents(&call.callee, prop_derived_vars, out);
                for arg in &call.arguments {
                    match arg {
                        Argument::SpreadElement(s) => {
                            collect_prop_derived_idents(&s.argument, prop_derived_vars, out);
                        }
                        _ => {
                            if let Some(e) = arg.as_expression() {
                                collect_prop_derived_idents(e, prop_derived_vars, out);
                            }
                        }
                    }
                }
            }
            ChainElement::PrivateFieldExpression(p) => {
                collect_prop_derived_idents(&p.object, prop_derived_vars, out);
            }
            ChainElement::TSNonNullExpression(e) => {
                collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
            }
        },
        // Yield (generator expression)
        Expression::YieldExpression(y) => {
            if let Some(arg) = &y.argument {
                collect_prop_derived_idents(arg, prop_derived_vars, out);
            }
        }
        // Await
        Expression::AwaitExpression(a) => {
            collect_prop_derived_idents(&a.argument, prop_derived_vars, out);
        }
        // Recurse into nested function scopes with R2-parity shadow filtering
        // (1:1 with the JS pass, which walks the whole program AST). A param /
        // body binding that reuses a prop-derived name is removed from `pd`
        // for that subtree so it is NOT substituted there (no clobber); a
        // non-shadowed prop-derived ident used inside a callback IS collected
        // (closes the R7 native divergence — `items.map(i => <li class={cls}/>)`
        // now inlines `cls` like JS).
        Expression::ArrowFunctionExpression(arrow) => {
            let body = arrow.get_function_body().map_or(&[][..], |b| &b.statements);
            let filtered = pd_minus(prop_derived_vars, &function_bound_names(None, &arrow.params, body));
            if let Some(e) = arrow.get_expression() {
                collect_prop_derived_idents(e, &filtered, out);
            } else {
                collect_pd_in_body(body, &filtered, out);
            }
        }
        Expression::FunctionExpression(func) => {
            let statements = func.body.as_ref().map_or(&[][..], |b| &b.statements);
            let filtered = pd_minus(prop_derived_vars, &function_bound_names(func.id.as_ref(), &func.params, statements));
            if let Some(body) = &func.body {
                collect_pd_in_body(&body.statements, &filtered, out);
            }
        }
        // JSX produced by an expression (e.g. a concise arrow body
        // `i => <li class={cls}>`): recurse attrs + children. No bindings.
        Expression::JSXElement(el) => collect_pd_in_jsx_element(el, prop_derived_vars, out),
        Expression::JSXFragment(frag) => {
            for c in &frag.children {
                collect_pd_in_jsx_child(c, prop_derived_vars, out);
            }
        }
        // Literals, ThisExpression, etc. — no identifiers to find
        _ => {}
    }
}

/// Helper to recurse into a computed property key expression.
fn collect_prop_derived_idents_in_prop_key(
    key: &PropertyKey,
    prop_derived_vars: &FxHashMap<String, Span>,
    out: &mut Vec<(u32, u32, String, bool)>,
) {
    if let Some(expr) = key.as_expression() {
        collect_prop_derived_idents(expr, prop_derived_vars, out);
    }
}

/// Helper to collect prop-derived idents from a SimpleAssignmentTarget
/// (used by UpdateExpression.argument).
fn collect_prop_derived_idents_in_assignment_target(
    target: &SimpleAssignmentTarget,
    prop_derived_vars: &FxHashMap<String, Span>,
    out: &mut Vec<(u32, u32, String, bool)>,
) {
    match target {
        SimpleAssignmentTarget::AssignmentTargetIdentifier(id) => {
            if prop_derived_vars.contains_key(id.name.as_str()) {
                out.push((id.span.start, id.span.end, id.name.to_string(), false));
            }
        }
        SimpleAssignmentTarget::StaticMemberExpression(m) => {
            collect_prop_derived_idents(&m.object, prop_derived_vars, out);
        }
        SimpleAssignmentTarget::ComputedMemberExpression(m) => {
            collect_prop_derived_idents(&m.object, prop_derived_vars, out);
            collect_prop_derived_idents(&m.expression, prop_derived_vars, out);
        }
        SimpleAssignmentTarget::TSAsExpression(e) => {
            collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
        }
        SimpleAssignmentTarget::TSSatisfiesExpression(e) => {
            collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
        }
        SimpleAssignmentTarget::TSNonNullExpression(e) => {
            collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
        }
        SimpleAssignmentTarget::TSTypeAssertion(e) => {
            collect_prop_derived_idents(&e.expression, prop_derived_vars, out);
        }
        _ => {}
    }
}

/// Slice source text for an expression, resolving prop-derived vars if needed.
/// Uses AST-based resolution to correctly skip identifiers inside string
/// literals, comments, template literal quasis, and property-name positions.
/// The source text of `expr` as an emitted expression. A sequence expression
/// is re-wrapped in parentheses: the parser gives `attr={(a, b)}` as a bare
/// SequenceExpression, and every sink puts the text in an argument list
/// (`_setAttr(el, "x", a, b)` passed `a` and dropped `b`) or an arrow body
/// (#5215). Mirrors `sliceExpr` in jsx.ts.
fn slice_expr(expr: &Expression, ctx: &mut Ctx) -> String {
    let text = slice_expr_text(expr, ctx);
    if matches!(expr, Expression::SequenceExpression(_)) {
        format!("({text})")
    } else {
        text
    }
}

fn slice_expr_text(expr: &Expression, ctx: &mut Ctx) -> String {
    let span = expr.span();
    // A function passed DIRECTLY as a binding (an event handler / accessor-fn)
    // has its OWN body descended one level (`fn_body_accesses_props`) so a
    // prop-derived ref inside reads the LIVE prop, matching JS. `accesses_props`
    // keeps `Arrow|Function => false`, so a function appearing as a CHILD stays
    // skipped — JS's `forEachChildFast` child-skip asymmetry, faithfully.
    let mut result = if !ctx.prop_derived_vars.is_empty()
        && (accesses_props(expr, ctx) || fn_body_accesses_props(expr, ctx))
    {
        return resolve_expr_with_props(expr, ctx);
    } else {
        ctx.source[span.start as usize..span.end as usize].to_string()
    };

    // Auto-call signal variables: insert () after bare signal identifiers.
    //
    // No `references_signal_var` pre-gate (mirrors the JS backend): that gate
    // refused to descend into Arrow/FunctionExpression children, so an
    // expression whose ONLY signal reads sat inside a callback
    // (`{[1,2].map(i => s1 ? "a" : "b")}` — or the canonical counter handler
    // `onClick={() => s1.set(s1 + 1)}`) was never rewritten: the bare signal
    // FUNCTION is always truthy / string-concats its own source. The
    // collector below walks the exact reachability itself (shadow-aware,
    // JSX-aware) and returns the text unchanged when nothing needs calling.
    if !ctx.signal_vars.is_empty() && ctx.signal_vars.len() > ctx.shadowed_signals.len() {
        result = auto_call_signals(&result, expr, ctx);
    }

    result
}

/// Check if an expression references any active signal variable.
///
/// Used ONLY by the component-child stable-reference carve-out (the shapes
/// it gates are bare Identifiers / non-computed member chains — see
/// `is_stable_reference`). The auto-call pass no longer uses this as a
/// pre-gate; `collect_signal_idents` computes its own (wider) reachability.
fn references_signal_var(expr: &Expression, ctx: &Ctx) -> bool {
    if let Expression::Identifier(id) = expr {
        if is_signal_read(id, ctx) {
            return true;
        }
    }
    match expr {
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => false,
        Expression::BinaryExpression(b) => {
            references_signal_var(&b.left, ctx) || references_signal_var(&b.right, ctx)
        }
        Expression::LogicalExpression(l) => {
            references_signal_var(&l.left, ctx) || references_signal_var(&l.right, ctx)
        }
        Expression::ConditionalExpression(c) => {
            references_signal_var(&c.test, ctx)
                || references_signal_var(&c.consequent, ctx)
                || references_signal_var(&c.alternate, ctx)
        }
        Expression::UnaryExpression(u) => references_signal_var(&u.argument, ctx),
        Expression::ParenthesizedExpression(p) => references_signal_var(&p.expression, ctx),
        Expression::TemplateLiteral(t) => t.expressions.iter().any(|e| references_signal_var(e, ctx)),
        Expression::CallExpression(call) => {
            references_signal_var(&call.callee, ctx)
                || call.arguments.iter().any(|a| {
                    a.as_expression().map_or(false, |e| references_signal_var(e, ctx))
                })
        }
        Expression::ObjectExpression(obj) => obj.properties.iter().any(|p| {
            match p {
                ObjectPropertyKind::ObjectProperty(prop) => {
                    references_signal_var(&prop.value, ctx)
                        || (prop.computed && prop.key.as_expression().map_or(false, |e| references_signal_var(e, ctx)))
                }
                ObjectPropertyKind::SpreadProperty(s) => references_signal_var(&s.argument, ctx),
            }
        }),
        Expression::ArrayExpression(arr) => arr.elements.iter().any(|el| {
            el.as_expression().map_or(false, |e| references_signal_var(e, ctx))
        }),
        Expression::StaticMemberExpression(m) if is_signal_method_ref(m, ctx, &[]) => false,
        Expression::StaticMemberExpression(m) => references_signal_var(&m.object, ctx),
        Expression::ComputedMemberExpression(m) => {
            references_signal_var(&m.object, ctx) || references_signal_var(&m.expression, ctx)
        }
        Expression::SequenceExpression(s) => s.expressions.iter().any(|e| references_signal_var(e, ctx)),
        Expression::AssignmentExpression(a) => references_signal_var(&a.right, ctx),
        Expression::TSAsExpression(e) => references_signal_var(&e.expression, ctx),
        Expression::TSNonNullExpression(e) => references_signal_var(&e.expression, ctx),
        _ => false,
    }
}

/// Auto-call signals in an unexpanded source slice; prop slices use the joint edit pass.
fn auto_call_signals(text: &str, expr: &Expression, ctx: &Ctx) -> String {
    let base = expr.span().start;
    let end_offset = base + text.len() as u32;
    let mut idents: Vec<(u32, u32)> = Vec::new();
    let mut shadows: Vec<String> = Vec::new();
    collect_signal_idents(expr, ctx, &mut idents, base, end_offset, &mut shadows);

    if idents.is_empty() {
        return text.to_string();
    }

    idents.sort_by_key(|&(start, _)| start);
    let mut result = String::new();
    let mut last = base;
    for &(start, end) in &idents {
        result.push_str(&ctx.source[last as usize..end as usize]);
        result.push_str(&signal_edit_suffix(&ctx.source, start, end));
        last = end;
    }
    result.push_str(&ctx.source[last as usize..end_offset as usize]);
    result
}

/// Function names and parameters shadow defaults and bodies. Hoisted `var`s
/// shadow only the body; block, loop and catch bindings stay within their scope.
fn slice_signal_function_shadows(
    params: &FormalParameters,
    id: Option<&BindingIdentifier>,
    ctx: &Ctx,
) -> Vec<String> {
    let mut names = Vec::new();
    if let Some(id) = id {
        names.push(id.name.to_string());
    }
    for p in &params.items {
        collect_pattern_names(&p.pattern, &mut names);
    }
    if let Some(rest) = &params.rest {
        collect_pattern_names(&rest.rest.argument, &mut names);
    }
    names.retain(|n| ctx.signal_vars.contains(n));
    names
}

fn collect_hoisted_var_names(body: &[Statement]) -> Vec<String> {
    struct Vars {
        names: Vec<String>,
    }
    impl<'a> Visit<'a> for Vars {
        fn visit_variable_declaration(&mut self, decl: &VariableDeclaration<'a>) {
            if decl.kind == VariableDeclarationKind::Var {
                for d in &decl.declarations {
                    collect_pattern_names(&d.id, &mut self.names);
                }
            }
        }
        fn visit_function(&mut self, _: &Function<'a>, _: oxc_syntax::scope::ScopeFlags) {}
        fn visit_arrow_function_expression(&mut self, _: &ArrowFunctionExpression<'a>) {}
        fn visit_class(&mut self, _: &Class<'a>) {}
    }
    let mut vars = Vars { names: Vec::new() };
    for stmt in body {
        vars.visit_statement(stmt);
    }
    vars.names
}

fn push_signal_pattern_shadows(pattern: &BindingPattern, ctx: &Ctx, shadows: &mut Vec<String>) {
    let mut names = Vec::new();
    collect_pattern_names(pattern, &mut names);
    for name in names {
        if ctx.signal_vars.contains(&name) && !shadows.contains(&name) {
            shadows.push(name);
        }
    }
}

/// Binding names stay untouched; defaults and computed pattern keys are reads.
fn collect_signal_pattern_reads(
    pattern: &BindingPattern,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    start: u32,
    end: u32,
    shadows: &mut Vec<String>,
) {
    match pattern {
        BindingPattern::AssignmentPattern(p) => {
            collect_signal_pattern_reads(&p.left, ctx, out, start, end, shadows);
            collect_signal_idents(&p.right, ctx, out, start, end, shadows);
        }
        BindingPattern::ObjectPattern(p) => {
            for prop in &p.properties {
                if prop.computed {
                    if let Some(key) = prop.key.as_expression() {
                        collect_signal_idents(key, ctx, out, start, end, shadows);
                    }
                }
                collect_signal_pattern_reads(&prop.value, ctx, out, start, end, shadows);
            }
            if let Some(rest) = &p.rest {
                collect_signal_pattern_reads(&rest.argument, ctx, out, start, end, shadows);
            }
        }
        BindingPattern::ArrayPattern(p) => {
            for el in p.elements.iter().flatten() {
                collect_signal_pattern_reads(el, ctx, out, start, end, shadows);
            }
            if let Some(rest) = &p.rest {
                collect_signal_pattern_reads(&rest.argument, ctx, out, start, end, shadows);
            }
        }
        BindingPattern::BindingIdentifier(_) => {}
    }
}

fn collect_signal_body_idents(
    body: &[Statement],
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    start: u32,
    end: u32,
    shadows: &mut Vec<String>,
    hoisted: bool,
) {
    let mark = shadows.len();
    if hoisted {
        for name in collect_hoisted_var_names(body) {
            if ctx.signal_vars.contains(&name) && !shadows.contains(&name) {
                shadows.push(name);
            }
        }
    }
    push_signal_body_shadows(body, ctx, shadows);
    for stmt in body {
        collect_signal_idents_stmt(stmt, ctx, out, start, end, shadows);
    }
    shadows.truncate(mark);
}

fn push_signal_body_shadows(body: &[Statement], ctx: &Ctx, shadows: &mut Vec<String>) {
    let mut bindings = Vec::new();
    for stmt in body {
        match stmt {
            Statement::VariableDeclaration(decl) => {
                collect_variable_declaration(decl, &mut bindings)
            }
            Statement::FunctionDeclaration(_) | Statement::ClassDeclaration(_) => {
                collect_statement_binding(stmt, &mut bindings)
            }
            _ => {}
        }
    }
    for name in shadowing_signal_names(bindings, ctx) {
        if !shadows.contains(&name) {
            shadows.push(name);
        }
    }
}

fn collect_signal_function_idents(
    func: &Function,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    start: u32,
    end: u32,
    shadows: &mut Vec<String>,
) {
    let mark = shadows.len();
    for name in slice_signal_function_shadows(&func.params, func.id.as_ref(), ctx) {
        if !shadows.contains(&name) {
            shadows.push(name);
        }
    }
    for p in &func.params.items {
        collect_signal_pattern_reads(&p.pattern, ctx, out, start, end, shadows);
        if let Some(init) = &p.initializer {
            collect_signal_idents(init, ctx, out, start, end, shadows);
        }
    }
    if let Some(body) = &func.body {
        collect_signal_body_idents(&body.statements, ctx, out, start, end, shadows, true);
    }
    shadows.truncate(mark);
}

fn collect_signal_class_idents(
    class: &Class,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    start: u32,
    end: u32,
    shadows: &mut Vec<String>,
) {
    let mark = shadows.len();
    if let Some(id) = &class.id {
        if ctx.signal_vars.contains(id.name.as_str())
            && !shadows.iter().any(|n| n == id.name.as_str())
        {
            shadows.push(id.name.to_string());
        }
    }
    if let Some(heritage) = &class.heritage {
        collect_signal_idents(&heritage.expression, ctx, out, start, end, shadows);
    }
    for d in &class.decorators {
        collect_signal_idents(&d.expression, ctx, out, start, end, shadows);
    }
    for element in &class.body.body {
        match element {
            ClassElement::MethodDefinition(m) => {
                if m.computed {
                    if let Some(e) = m.key.as_expression() {
                        collect_signal_idents(e, ctx, out, start, end, shadows);
                    }
                }
                for d in &m.decorators {
                    collect_signal_idents(&d.expression, ctx, out, start, end, shadows);
                }
                collect_signal_function_idents(&m.value, ctx, out, start, end, shadows);
            }
            ClassElement::PropertyDefinition(p) => {
                if p.computed {
                    if let Some(e) = p.key.as_expression() {
                        collect_signal_idents(e, ctx, out, start, end, shadows);
                    }
                }
                for d in &p.decorators {
                    collect_signal_idents(&d.expression, ctx, out, start, end, shadows);
                }
                if let Some(e) = &p.value {
                    collect_signal_idents(e, ctx, out, start, end, shadows);
                }
            }
            ClassElement::AccessorProperty(p) => {
                if p.computed {
                    if let Some(e) = p.key.as_expression() {
                        collect_signal_idents(e, ctx, out, start, end, shadows);
                    }
                }
                for d in &p.decorators {
                    collect_signal_idents(&d.expression, ctx, out, start, end, shadows);
                }
                if let Some(e) = &p.value {
                    collect_signal_idents(e, ctx, out, start, end, shadows);
                }
            }
            ClassElement::StaticBlock(b) => {
                collect_signal_body_idents(&b.body, ctx, out, start, end, shadows, true)
            }
            _ => {}
        }
    }
    shadows.truncate(mark);
}

/// Walk an assignment / update / destructuring TARGET for signal reads.
///
/// The identifier that IS the target is a write, never an auto-called read
/// (`i = 2` must not become `i() = 2`, and `i++` must not become `i()++`), so
/// it is skipped. Everything else in the target is a read and IS walked: a
/// member target's object and computed key (`a[i] = 1` reads `i`), default
/// initializers, and computed destructuring keys. Mirrors the JS backend's
/// `findSignalIdents` target handling exactly.
fn collect_signal_assign_target_idents(
    target: &AssignmentTarget,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    if let Some(simple) = target.as_simple_assignment_target() {
        collect_signal_simple_target_idents(simple, ctx, out, range_start, range_end, shadows);
        return;
    }
    match target {
        AssignmentTarget::ArrayAssignmentTarget(arr) => {
            for el in arr.elements.iter().flatten() {
                collect_signal_maybe_default_target_idents(el, ctx, out, range_start, range_end, shadows);
            }
            if let Some(rest) = &arr.rest {
                collect_signal_assign_target_idents(&rest.target, ctx, out, range_start, range_end, shadows);
            }
        }
        AssignmentTarget::ObjectAssignmentTarget(obj) => {
            for prop in &obj.properties {
                match prop {
                    AssignmentTargetProperty::AssignmentTargetPropertyIdentifier(p) => {
                        // `{ i }` binds `i` (a write); `{ i = x }` reads `x`.
                        if let Some(init) = &p.init {
                            collect_signal_idents(init, ctx, out, range_start, range_end, shadows);
                        }
                    }
                    AssignmentTargetProperty::AssignmentTargetPropertyProperty(p) => {
                        if p.computed {
                            if let Some(e) = p.name.as_expression() {
                                collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
                            }
                        }
                        collect_signal_maybe_default_target_idents(&p.binding, ctx, out, range_start, range_end, shadows);
                    }
                }
            }
            if let Some(rest) = &obj.rest {
                collect_signal_assign_target_idents(&rest.target, ctx, out, range_start, range_end, shadows);
            }
        }
        _ => {}
    }
}

/// A simple (non-pattern) assignment target: `x`, `o.p`, `o[k]`, `o.#p`, or a
/// TS-wrapped form of one, in any number of layers (`((x as any)!) = 1`). The
/// identifier is the write and is skipped; anything else is an ordinary read.
fn collect_signal_simple_target_idents(
    target: &SimpleAssignmentTarget,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    if plain::simple_target_identifier(target).is_some() {
        return;
    }
    match target {
        SimpleAssignmentTarget::AssignmentTargetIdentifier(_) => {}
        SimpleAssignmentTarget::StaticMemberExpression(m) => {
            collect_signal_idents(&m.object, ctx, out, range_start, range_end, shadows);
        }
        SimpleAssignmentTarget::ComputedMemberExpression(m) => {
            collect_signal_idents(&m.object, ctx, out, range_start, range_end, shadows);
            collect_signal_idents(&m.expression, ctx, out, range_start, range_end, shadows);
        }
        SimpleAssignmentTarget::PrivateFieldExpression(p) => {
            collect_signal_idents(&p.object, ctx, out, range_start, range_end, shadows);
        }
        SimpleAssignmentTarget::TSAsExpression(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
        SimpleAssignmentTarget::TSSatisfiesExpression(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
        SimpleAssignmentTarget::TSNonNullExpression(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
        SimpleAssignmentTarget::TSTypeAssertion(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
    }
}

/// An element of an array / object destructuring target: `t`, `t = default`.
fn collect_signal_maybe_default_target_idents(
    el: &AssignmentTargetMaybeDefault,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    if let AssignmentTargetMaybeDefault::AssignmentTargetWithDefault(d) = el {
        collect_signal_assign_target_idents(&d.binding, ctx, out, range_start, range_end, shadows);
        collect_signal_idents(&d.init, ctx, out, range_start, range_end, shadows);
        return;
    }
    if let Some(t) = el.as_assignment_target() {
        collect_signal_assign_target_idents(t, ctx, out, range_start, range_end, shadows);
    }
}

/// Collect Identifier positions that need auto-calling.
///
/// Reachability mirrors the JS backend's `findSignalIdents` exactly:
/// nested function bodies ARE walked (with slice-local shadow tracking for
/// params + body-level declarations), and nested JSX is walked (attribute
/// values, spread attrs, expression-container children). An EXACTLY-BARE
/// signal (parens / TS type layers transparent) that is the entire attr
/// value or direct child of a lowercase DOM element inside the slice stays
/// bare — both runtimes treat a callable attr/child as a reactive accessor
/// (runtime-dom `applyProp` wraps functions in `renderEffect`;
/// `renderProp` unwraps on the server; `mountChild` → `mountReactive`), so
/// the bare form is the FINE-GRAINED binding. Class field/method values and
/// computed keys are walked with the class name and method parameter shadows.
fn collect_signal_idents(
    expr: &Expression,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    let span = expr.span();
    if span.start >= range_end || span.end <= range_start {
        return;
    }

    if let Expression::Identifier(id) = expr {
        if is_signal_read(id, ctx) && !shadows.iter().any(|n| n == id.name.as_str()) {
            out.push((id.span.start, id.span.end));
        }
        return;
    }

    // Nested functions: walk the body with the function's own bindings
    // (params + body-level decls, `const x = signal(...)` re-decl carve-out)
    // shadowing for the subtree. Mirrors the JS walk + `scopeBoundSignals`.
    if let Expression::ArrowFunctionExpression(arrow) = expr {
        let mark = shadows.len();
        for name in slice_signal_function_shadows(&arrow.params, None, ctx) {
            if !shadows.contains(&name) {
                shadows.push(name);
            }
        }
        // Param default values evaluate inside the function scope.
        for param in &arrow.params.items {
            collect_signal_pattern_reads(&param.pattern, ctx, out, range_start, range_end, shadows);
            if let Some(init) = &param.initializer {
                collect_signal_idents(init, ctx, out, range_start, range_end, shadows);
            }
        }
        if let Some(e) = arrow.get_expression() {
            // Concise body — 0.126's synthetic ExpressionStatement recursed here.
            collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
        }
        collect_signal_body_idents(
            arrow.get_function_body().map_or(&[][..], |b| &b.statements),
            ctx,
            out,
            range_start,
            range_end,
            shadows,
            true,
        );
        shadows.truncate(mark);
        return;
    }
    if let Expression::FunctionExpression(func) = expr {
        collect_signal_function_idents(func, ctx, out, range_start, range_end, shadows);
        return;
    }

    if let Expression::ClassExpression(class) = expr {
        collect_signal_class_idents(class, ctx, out, range_start, range_end, shadows);
        return;
    }

    // Nested JSX — re-emitted (h-composed) elements/fragments.
    if let Expression::JSXElement(el) = expr {
        collect_jsx_element_idents(el, ctx, out, range_start, range_end, shadows);
        return;
    }
    if let Expression::JSXFragment(frag) = expr {
        for child in &frag.children {
            collect_jsx_child_idents(child, false, ctx, out, range_start, range_end, shadows);
        }
        return;
    }

    if let Expression::CallExpression(call) = expr {
        collect_signal_call_idents(call, ctx, out, range_start, range_end, shadows);
        return;
    }

    // Skip property name positions on member expressions
    if let Expression::StaticMemberExpression(m) = expr {
        // `sig.set` passed by reference — the signal's own method, not a value
        // read. Recorded over the whole member so the edit BINDS it (#4356).
        if is_signal_method_ref(m, ctx, shadows) {
            push_signal_method_ref(m, out, range_start, range_end);
            return;
        }
        collect_signal_idents(&m.object, ctx, out, range_start, range_end, shadows);
        return; // don't collect .property
    }

    // Skip shorthand object properties
    if let Expression::ObjectExpression(obj) = expr {
        let dom = obj.span.start == ctx.dom_spread_obj;
        collect_object_idents(obj, dom, ctx, out, range_start, range_end, shadows);
        return;
    }
    collect_signal_idents_rest(expr, ctx, out, range_start, range_end, shadows);
}

/// The properties of an object literal. `dom_spread`: the object is a DOM
/// element's spread argument, whose exactly-bare signal property values stay
/// bare (a DOM prop treats a function as a live accessor). Mirrors JS
/// `isBareDomSpreadValue`.
fn collect_object_idents(
    obj: &ObjectExpression,
    dom_spread: bool,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
        for prop in &obj.properties {
            match prop {
                ObjectPropertyKind::ObjectProperty(p) => {
                    if p.shorthand {
                        continue; // { name } — can't auto-call
                    }
                    if !(dom_spread && is_dom_spread_value_key(p) && is_bare_active_signal(&p.value, ctx, shadows)) {
                        collect_signal_idents(&p.value, ctx, out, range_start, range_end, shadows);
                    }
                    if p.computed {
                        if let Some(e) = p.key.as_expression() {
                            collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
                        }
                    }
                }
                ObjectPropertyKind::SpreadProperty(sp) => {
                    collect_signal_idents(&sp.argument, ctx, out, range_start, range_end, shadows);
                }
            }
        }
}

/// A DOM spread property whose exactly-bare signal value stays bare: a NAMED
/// key that is not `ref` or an `on*` handler (that value is the listener or the
/// ref itself, so a computed there must be read). Mirrors the key check in JS
/// `isBareDomSpreadValue`.
fn is_dom_spread_value_key(p: &ObjectProperty) -> bool {
    if p.computed {
        return false;
    }
    let name: &str = match &p.key {
        PropertyKey::StaticIdentifier(id) => id.name.as_str(),
        PropertyKey::StringLiteral(l) => l.value.as_str().unwrap_or(""),
        _ => "",
    };
    !name.is_empty() && name != "ref" && !is_event_handler(name)
}

/// The generic recursion of `collect_signal_idents` (everything but the
/// identifier and object-literal arms).
fn collect_signal_idents_rest(
    expr: &Expression,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    // Generic recursion for other expression types
    match expr {
        Expression::BinaryExpression(b) => {
            collect_signal_idents(&b.left, ctx, out, range_start, range_end, shadows);
            collect_signal_idents(&b.right, ctx, out, range_start, range_end, shadows);
        }
        Expression::LogicalExpression(l) => {
            collect_signal_idents(&l.left, ctx, out, range_start, range_end, shadows);
            collect_signal_idents(&l.right, ctx, out, range_start, range_end, shadows);
        }
        Expression::ConditionalExpression(c) => {
            collect_signal_idents(&c.test, ctx, out, range_start, range_end, shadows);
            collect_signal_idents(&c.consequent, ctx, out, range_start, range_end, shadows);
            collect_signal_idents(&c.alternate, ctx, out, range_start, range_end, shadows);
        }
        Expression::UnaryExpression(u) => {
            collect_signal_idents(&u.argument, ctx, out, range_start, range_end, shadows);
        }
        Expression::ParenthesizedExpression(p) => {
            collect_signal_idents(&p.expression, ctx, out, range_start, range_end, shadows);
        }
        Expression::TemplateLiteral(t) => {
            for e in &t.expressions {
                collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
            }
        }
        Expression::TaggedTemplateExpression(t) => {
            collect_signal_idents(&t.tag, ctx, out, range_start, range_end, shadows);
            for e in &t.quasi.expressions {
                collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
            }
        }
        Expression::SequenceExpression(s) => {
            for e in &s.expressions {
                collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
            }
        }
        Expression::ArrayExpression(a) => {
            for el in &a.elements {
                if let Some(e) = el.as_expression() {
                    collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
                } else if let ArrayExpressionElement::SpreadElement(sp) = el {
                    collect_signal_idents(&sp.argument, ctx, out, range_start, range_end, shadows);
                }
            }
        }
        Expression::ComputedMemberExpression(m) => {
            collect_signal_idents(&m.object, ctx, out, range_start, range_end, shadows);
            collect_signal_idents(&m.expression, ctx, out, range_start, range_end, shadows);
        }
        Expression::AssignmentExpression(a) => {
            collect_signal_assign_target_idents(&a.left, ctx, out, range_start, range_end, shadows);
            collect_signal_idents(&a.right, ctx, out, range_start, range_end, shadows);
        }
        Expression::UpdateExpression(u) => {
            collect_signal_simple_target_idents(&u.argument, ctx, out, range_start, range_end, shadows);
        }
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::CallExpression(call) => {
                collect_signal_call_idents(call, ctx, out, range_start, range_end, shadows);
            }
            // `sig?.set` — the same method reference as `sig.set`.
            ChainElement::StaticMemberExpression(m) if is_signal_method_ref(m, ctx, shadows) => {
                push_signal_method_ref(m, out, range_start, range_end);
            }
            ChainElement::StaticMemberExpression(m) => {
                collect_signal_idents(&m.object, ctx, out, range_start, range_end, shadows);
            }
            ChainElement::ComputedMemberExpression(m) => {
                collect_signal_idents(&m.object, ctx, out, range_start, range_end, shadows);
                collect_signal_idents(&m.expression, ctx, out, range_start, range_end, shadows);
            }
            _ => {}
        },
        Expression::NewExpression(n) => {
            collect_signal_idents(&n.callee, ctx, out, range_start, range_end, shadows);
            for arg in &n.arguments {
                if let Some(e) = arg.as_expression() {
                    collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
                } else if let Argument::SpreadElement(sp) = arg {
                    collect_signal_idents(&sp.argument, ctx, out, range_start, range_end, shadows);
                }
            }
        }
        Expression::AwaitExpression(a) => {
            collect_signal_idents(&a.argument, ctx, out, range_start, range_end, shadows);
        }
        Expression::YieldExpression(y) => {
            if let Some(arg) = &y.argument {
                collect_signal_idents(arg, ctx, out, range_start, range_end, shadows);
            }
        }
        Expression::TSAsExpression(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
        Expression::TSSatisfiesExpression(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
        Expression::TSNonNullExpression(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
        Expression::TSTypeAssertion(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
        _ => {}
    }
}

/// Preserve a call's signal/function reference; rewrite its keys and arguments.
/// Shared by ordinary and optional calls so neither can double-call a signal.
fn collect_signal_call_idents(
    call: &CallExpression,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    for arg in &call.arguments {
        if let Some(e) = arg.as_expression() {
            collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
        } else if let Argument::SpreadElement(sp) = arg {
            collect_signal_idents(&sp.argument, ctx, out, range_start, range_end, shadows);
        }
    }
    collect_signal_callee_idents(&call.callee, ctx, out, range_start, range_end, shadows);
}

fn collect_signal_callee_idents(
    callee: &Expression,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    match unwrap_type_layers(callee) {
        Expression::Identifier(id) if is_active_signal(id.name.as_str(), ctx) => {}
        Expression::StaticMemberExpression(m) if is_bare_active_signal(&m.object, ctx, shadows) => {}
        Expression::ComputedMemberExpression(m) if is_bare_active_signal(&m.object, ctx, shadows) => {
            collect_signal_idents(&m.expression, ctx, out, range_start, range_end, shadows);
        }
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::StaticMemberExpression(m) if is_bare_active_signal(&m.object, ctx, shadows) => {}
            ChainElement::ComputedMemberExpression(m) if is_bare_active_signal(&m.object, ctx, shadows) => {
                collect_signal_idents(&m.expression, ctx, out, range_start, range_end, shadows);
            }
            _ => collect_signal_idents(callee, ctx, out, range_start, range_end, shadows),
        },
        _ => collect_signal_idents(callee, ctx, out, range_start, range_end, shadows),
    }
}

/// Statement walker for function bodies reached inside a sliced expression.
/// Mirrors the JS generic child walk over statements; block-level shadow
/// names are installed by the enclosing function via `find_shadowing_names*`.
fn collect_signal_idents_stmt(
    stmt: &Statement,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    match stmt {
        Statement::ExpressionStatement(e) => {
            collect_signal_idents(&e.expression, ctx, out, range_start, range_end, shadows);
        }
        Statement::VariableDeclaration(d) => {
            for decl in &d.declarations {
                collect_signal_pattern_reads(&decl.id, ctx, out, range_start, range_end, shadows);
                if let Some(init) = &decl.init {
                    collect_signal_idents(init, ctx, out, range_start, range_end, shadows);
                }
            }
        }
        Statement::ReturnStatement(r) => {
            if let Some(arg) = &r.argument {
                collect_signal_idents(arg, ctx, out, range_start, range_end, shadows);
            }
        }
        Statement::IfStatement(i) => {
            collect_signal_idents(&i.test, ctx, out, range_start, range_end, shadows);
            collect_signal_idents_stmt(&i.consequent, ctx, out, range_start, range_end, shadows);
            if let Some(alt) = &i.alternate {
                collect_signal_idents_stmt(alt, ctx, out, range_start, range_end, shadows);
            }
        }
        Statement::BlockStatement(b) => {
            collect_signal_body_idents(&b.body, ctx, out, range_start, range_end, shadows, false);
        }
        Statement::ForStatement(f) => {
            let mark = shadows.len();
            if let Some(init) = &f.init {
                match init {
                    ForStatementInit::VariableDeclaration(d) => {
                        for decl in &d.declarations {
                            push_signal_pattern_shadows(&decl.id, ctx, shadows);
                            collect_signal_pattern_reads(
                                &decl.id,
                                ctx,
                                out,
                                range_start,
                                range_end,
                                shadows,
                            );
                            if let Some(ie) = &decl.init {
                                collect_signal_idents(
                                    ie,
                                    ctx,
                                    out,
                                    range_start,
                                    range_end,
                                    shadows,
                                );
                            }
                        }
                    }
                    _ => {
                        if let Some(e) = init.as_expression() {
                            collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
                        }
                    }
                }
            }
            if let Some(test) = &f.test {
                collect_signal_idents(test, ctx, out, range_start, range_end, shadows);
            }
            if let Some(update) = &f.update {
                collect_signal_idents(update, ctx, out, range_start, range_end, shadows);
            }
            collect_signal_idents_stmt(&f.body, ctx, out, range_start, range_end, shadows);
            shadows.truncate(mark);
        }
        Statement::ForInStatement(f) => {
            let mark = shadows.len();
            if let ForStatementLeft::VariableDeclaration(d) = &f.left {
                for decl in &d.declarations {
                    push_signal_pattern_shadows(&decl.id, ctx, shadows);
                    collect_signal_pattern_reads(
                        &decl.id,
                        ctx,
                        out,
                        range_start,
                        range_end,
                        shadows,
                    );
                }
            }
            if let Some(t) = f.left.as_assignment_target() {
                collect_signal_assign_target_idents(t, ctx, out, range_start, range_end, shadows);
            }
            collect_signal_idents(&f.right, ctx, out, range_start, range_end, shadows);
            collect_signal_idents_stmt(&f.body, ctx, out, range_start, range_end, shadows);
            shadows.truncate(mark);
        }
        Statement::ForOfStatement(f) => {
            let mark = shadows.len();
            if let ForStatementLeft::VariableDeclaration(d) = &f.left {
                for decl in &d.declarations {
                    push_signal_pattern_shadows(&decl.id, ctx, shadows);
                    collect_signal_pattern_reads(
                        &decl.id,
                        ctx,
                        out,
                        range_start,
                        range_end,
                        shadows,
                    );
                }
            }
            if let Some(t) = f.left.as_assignment_target() {
                collect_signal_assign_target_idents(t, ctx, out, range_start, range_end, shadows);
            }
            collect_signal_idents(&f.right, ctx, out, range_start, range_end, shadows);
            collect_signal_idents_stmt(&f.body, ctx, out, range_start, range_end, shadows);
            shadows.truncate(mark);
        }
        Statement::WhileStatement(w) => {
            collect_signal_idents(&w.test, ctx, out, range_start, range_end, shadows);
            collect_signal_idents_stmt(&w.body, ctx, out, range_start, range_end, shadows);
        }
        Statement::DoWhileStatement(d) => {
            collect_signal_idents_stmt(&d.body, ctx, out, range_start, range_end, shadows);
            collect_signal_idents(&d.test, ctx, out, range_start, range_end, shadows);
        }
        Statement::SwitchStatement(sw) => {
            collect_signal_idents(&sw.discriminant, ctx, out, range_start, range_end, shadows);
            let mark = shadows.len();
            for case in &sw.cases {
                push_signal_body_shadows(&case.consequent, ctx, shadows);
            }
            for case in &sw.cases {
                if let Some(test) = &case.test {
                    collect_signal_idents(test, ctx, out, range_start, range_end, shadows);
                }
                for st in &case.consequent {
                    collect_signal_idents_stmt(st, ctx, out, range_start, range_end, shadows);
                }
            }
            shadows.truncate(mark);
        }
        Statement::TryStatement(t) => {
            collect_signal_body_idents(
                &t.block.body,
                ctx,
                out,
                range_start,
                range_end,
                shadows,
                false,
            );
            if let Some(handler) = &t.handler {
                let mark = shadows.len();
                if let Some(param) = &handler.param {
                    push_signal_pattern_shadows(&param.pattern, ctx, shadows);
                    collect_signal_pattern_reads(
                        &param.pattern,
                        ctx,
                        out,
                        range_start,
                        range_end,
                        shadows,
                    );
                }
                collect_signal_body_idents(
                    &handler.body.body,
                    ctx,
                    out,
                    range_start,
                    range_end,
                    shadows,
                    false,
                );
                shadows.truncate(mark);
            }
            if let Some(finalizer) = &t.finalizer {
                collect_signal_body_idents(
                    &finalizer.body,
                    ctx,
                    out,
                    range_start,
                    range_end,
                    shadows,
                    false,
                );
            }
        }
        Statement::ClassDeclaration(class) => {
            collect_signal_class_idents(class, ctx, out, range_start, range_end, shadows);
        }
        Statement::ThrowStatement(t) => {
            collect_signal_idents(&t.argument, ctx, out, range_start, range_end, shadows);
        }
        Statement::LabeledStatement(l) => {
            collect_signal_idents_stmt(&l.body, ctx, out, range_start, range_end, shadows);
        }
        Statement::FunctionDeclaration(func) => {
            collect_signal_function_idents(func, ctx, out, range_start, range_end, shadows);
        }
        _ => {}
    }
}

/// EXACTLY-BARE check: parens / TS type layers unwrap to an active,
/// non-shadowed signal Identifier.
/// The Signal / Computed API members a `sig.<name>` reference means the
/// signal's OWN method by. Mirrors `SIGNAL_METHOD_NAMES` in `src/jsx.ts`.
const SIGNAL_METHOD_NAMES: [&str; 8] =
    ["set", "update", "peek", "trigger", "subscribe", "direct", "debug", "dispose"];

/// `sig.set` / `sig.update` / … written WITHOUT a call: a reference to the
/// signal's own method (`ref={panel.set}`), not a read of a field on its value.
/// Auto-calling it emitted `panel().set`. Mirrors `isSignalMethodRef` in jsx.ts.
fn is_signal_method_ref(m: &StaticMemberExpression, ctx: &Ctx, shadows: &[String]) -> bool {
    SIGNAL_METHOD_NAMES.contains(&m.property.name.as_str())
        && is_bare_active_signal(&m.object, ctx, shadows)
}

/// Record a `sig.<method>` reference over the WHOLE member — from the signal
/// identifier to the end of the property — so `signal_edit_suffix` binds it.
fn push_signal_method_ref(m: &StaticMemberExpression, out: &mut Vec<(u32, u32)>, range_start: u32, range_end: u32) {
    let mut cur = &m.object;
    loop {
        match cur {
            Expression::ParenthesizedExpression(p) => cur = &p.expression,
            Expression::TSAsExpression(e) => cur = &e.expression,
            Expression::TSSatisfiesExpression(e) => cur = &e.expression,
            Expression::TSNonNullExpression(e) => cur = &e.expression,
            Expression::TSTypeAssertion(e) => cur = &e.expression,
            _ => break,
        }
    }
    if let Expression::Identifier(id) = cur {
        if id.span.start >= range_start && m.span.end <= range_end {
            out.push((id.span.start, m.span.end));
        }
    }
}

/// The text an auto-call edit appends at the end of its range: `()` for a
/// signal read, `.bind(sig)` for a signal-method reference (recorded over the
/// whole member, so its range is longer than the identifier it starts with).
/// Signal methods read `this`; a bound reference survives being called
/// detached (`ref`, `on*`, a callback prop). Mirrors `signalEditSuffix` in
/// src/jsx.ts (#4356).
fn signal_edit_suffix(source: &str, start: u32, end: u32) -> String {
    let text = &source[start as usize..end as usize];
    let name_len = text
        .char_indices()
        // The identifier ends at the first character no identifier contains:
        // `.` / `?.` / `)` / `!` / a comment or whitespace before `as`.
        .find(|&(_, c)| matches!(c, '.' | '?' | ')' | '!' | '/') || c.is_whitespace())
        .map_or(text.len(), |(i, _)| i);
    if name_len == text.len() {
        "()".to_string()
    } else {
        format!(".bind({})", &text[..name_len])
    }
}

fn is_bare_active_signal(expr: &Expression, ctx: &Ctx, shadows: &[String]) -> bool {
    let mut cur = expr;
    loop {
        match cur {
            Expression::ParenthesizedExpression(p) => cur = &p.expression,
            Expression::TSAsExpression(e) => cur = &e.expression,
            Expression::TSSatisfiesExpression(e) => cur = &e.expression,
            Expression::TSNonNullExpression(e) => cur = &e.expression,
            Expression::TSTypeAssertion(e) => cur = &e.expression,
            _ => break,
        }
    }
    if let Expression::Identifier(id) = cur {
        return is_active_signal(id.name.as_str(), ctx)
            && !shadows.iter().any(|n| n == id.name.as_str());
    }
    false
}

/// Walk a re-emitted JSXElement: attributes + children, applying the
/// exactly-bare-DOM skip on lowercase (DOM) elements.
fn collect_jsx_element_idents(
    el: &JSXElement,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    let tag = jsx_tag_name(el);
    let is_dom = !tag.is_empty() && is_lower_case(tag);
    for attr in &el.opening_element.attributes {
        match attr {
            JSXAttributeItem::Attribute(a) => {
                if let Some(value) = &a.value {
                    match value {
                        JSXAttributeValue::ExpressionContainer(c) => {
                            if let Some(e) = c.expression.as_expression() {
                                if !((is_dom || ctx.in_handler_slice) && is_bare_active_signal(e, ctx, shadows)) {
                                    collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
                                }
                            }
                        }
                        JSXAttributeValue::Element(el2) => {
                            collect_jsx_element_idents(el2, ctx, out, range_start, range_end, shadows);
                        }
                        JSXAttributeValue::Fragment(frag) => {
                            for child in &frag.children {
                                collect_jsx_child_idents(child, false, ctx, out, range_start, range_end, shadows);
                            }
                        }
                        JSXAttributeValue::StringLiteral(_) => {}
                    }
                }
            }
            JSXAttributeItem::SpreadAttribute(sp) => {
                match unwrap_value_layers(&sp.argument) {
                    Expression::ObjectExpression(obj) if is_dom => {
                        collect_object_idents(obj, true, ctx, out, range_start, range_end, shadows);
                    }
                    _ => collect_signal_idents(&sp.argument, ctx, out, range_start, range_end, shadows),
                }
            }
        }
    }
    for child in &el.children {
        collect_jsx_child_idents(child, is_dom || ctx.in_handler_slice, ctx, out, range_start, range_end, shadows);
    }
}

/// Walk one JSX child; `parent_is_dom` enables the exactly-bare skip for
/// expression-container children of DOM elements (fragment/component
/// children are NOT skipped — mirrors the JS `owner.type === 'JSXElement'`
/// lowercase-only rule).
fn collect_jsx_child_idents(
    child: &JSXChild,
    parent_is_dom: bool,
    ctx: &Ctx,
    out: &mut Vec<(u32, u32)>,
    range_start: u32,
    range_end: u32,
    shadows: &mut Vec<String>,
) {
    match child {
        JSXChild::ExpressionContainer(c) => {
            if let Some(e) = c.expression.as_expression() {
                if !(parent_is_dom && is_bare_active_signal(e, ctx, shadows)) {
                    collect_signal_idents(e, ctx, out, range_start, range_end, shadows);
                }
            }
        }
        JSXChild::Element(el) => {
            collect_jsx_element_idents(el, ctx, out, range_start, range_end, shadows);
        }
        JSXChild::Fragment(frag) => {
            for c in &frag.children {
                collect_jsx_child_idents(c, false, ctx, out, range_start, range_end, shadows);
            }
        }
        JSXChild::Spread(sp) => {
            collect_signal_idents(&sp.expression, ctx, out, range_start, range_end, shadows);
        }
        JSXChild::Text(_) => {}
    }
}

/// Slice raw source text for a span.
fn slice_span(span: Span, ctx: &Ctx) -> String {
    ctx.source[span.start as usize..span.end as usize].to_string()
}

// ─── Main entry ──────────────────────────────────────────────────────────────

/// Compose two source-map `mappings` strings (`outer` C → B over `inner`
/// B → A). The native twin of `composeMappings` in
/// `src/source-map-compose.ts`; `None` on malformed input, and the JS side
/// then falls back to its own implementation.
#[napi(catch_unwind)]
pub fn compose_mappings(outer: String, inner: String) -> Option<String> {
    sourcemap::compose(&outer, &inner)
}

// `catch_unwind`: the JS side documents that a native PANIC falls back to
// the JS backend instead of crashing the dev server — without this attribute
// napi-rs does NOT catch unwinds, so a panic aborted the Vite process. (A
// stack OVERFLOW is not an unwind and stays uncatchable; the JS backend is
// the guard for pathological nesting.)
#[napi(catch_unwind)]
pub fn transform_jsx(
    code: String,
    filename: String,
    ssr: bool,
    known_signals: Option<Vec<String>>,
    reactivity_lens: Option<bool>,
    collapse: Option<CollapseConfig>,
    ssr_template: Option<bool>,
    templatize_component_children: Option<bool>,
) -> TransformResult {
    // Mirror the JS backend's `getLang` EXACTLY: `.jsx` parses as JSX, every
    // other filename as TSX. Deriving the dialect from the path
    // (`SourceType::from_path`) fell back to plain JavaScript for any name
    // oxc did not recognise — a Vite id carrying a `?v=` query, `.pyreon`, an
    // uppercase extension — so TypeScript syntax failed to parse, `panicked`
    // hit, and the source was returned UNCHANGED as a success: raw JSX shipped
    // to the browser with no error and no JS fallback. The JS backend never
    // consulted the path, so the two disagreed on the same input.
    let source_type = if filename.ends_with(".jsx") {
        SourceType::jsx()
    } else {
        SourceType::tsx()
    };

    let allocator = Allocator::default();
    let ret = Parser::new(&allocator, &code, source_type).parse();

    // Only bail on panicked parser — recoverable errors (like empty JSX
    // expressions `{/* comment */}`) still produce a valid AST.
    if ret.fatal_error {
        return TransformResult {
            code,
            uses_templates: None,
            warnings: vec![],
            reactivity_lens: None,
            map_mappings: None,
        };
    }

    let collect_lens = reactivity_lens == Some(true);
    // `ssrTemplate` only takes effect under SSR (mutually exclusive with the
    // client `_tpl` DOM path). Mirrors the JS gate `ssr && options.ssrTemplate === true`.
    let ssr_template = ssr && ssr_template == Some(true);
    // Client emit only — the SSR paths render components through `renderNode`
    // already, so there is nothing to absorb there (and `_ssr`'s preserved-hole
    // machinery has its own component-child bail). Mirrors the JS gate
    // `!ssr && options.templatizeComponentChildren === true`.
    let client_tpl_components = templatize_component_children == Some(true);
    let templatize_component_children = !ssr && client_tpl_components;
    let mut ctx = Ctx::new(
        &code,
        &ret.program,
        ssr,
        ssr_template,
        templatize_component_children,
        collect_lens,
        collapse,
    );
    ctx.client_tpl_components = client_tpl_components;
    (ctx.foreign_holes, ctx.foreign_elements) = collect_foreign_content(&ret.program);
    ctx.controls = find_controls(&ret.program);

    // Seed signal_vars from known_signals (cross-module imports resolved by Vite plugin)
    if let Some(signals) = known_signals {
        ctx.known_signals = signals.clone();
        for name in signals {
            ctx.signal_vars.insert(name);
        }
    }

    walk_program(&ret.program, &mut ctx);
    // After the walk: it asks what is live, and before the walk no props or signals are
    // known. `is_dynamic` would keep that wrong answer for the walk.
    read_once::warn_read_once(&ret.program, &mut ctx);
    ctx.build_result()
}

// ─── Walk functions ──────────────────────────────────────────────────────────

fn walk_program(program: &Program, ctx: &mut Ctx) {
    for stmt in &program.body {
        walk_statement(stmt, ctx);
    }
}

/// Walk a statement list as ONE lexical block scope for the prop-derived
/// registry (issue #3815): every prop-derived `const` registered while walking
/// it is un-registered on exit, restoring any same-named entry it displaced.
/// Mirrors the JS backend's `walkNode` frame (`propDerivedLog`).
fn walk_block_stmts(stmts: &[Statement], ctx: &mut Ctx) {
    let mark = ctx.prop_derived_log.len();
    // Every name the block declares (let/const/class/function) shadows a
    // same-named alias for the WHOLE block (TDZ included) — the alias is
    // re-registered at its own declaration if it is itself prop-derived.
    let mut names = Vec::new();
    block_decl_names(stmts, &mut names);
    pd_hide(ctx, &names);
    for stmt in stmts {
        walk_statement(stmt, ctx);
    }
    pop_prop_derived_scope(ctx, mark);
}

/// A function or class expression knows itself by its own name.
fn pd_hide_own_name(ctx: &mut Ctx, id: Option<&BindingIdentifier>) {
    if let Some(id) = id {
        pd_hide(ctx, &[id.name.to_string()]);
    }
}

/// Hide each named alias for the current lexical scope (un-done by
/// `pop_prop_derived_scope`). Mirrors JS `enterPropDerivedScope`.
fn pd_hide(ctx: &mut Ctx, names: &[String]) {
    for name in names {
        if let Some(prev) = ctx.prop_derived_vars.remove(name.as_str()) {
            ctx.prop_derived_log.push(ScopeLog::Alias(name.clone(), Some(prev)));
        }
    }
    // Hygiene: an alias whose inlined text mentions a name this scope re-binds
    // would be captured by that binding here — hide it for the scope too.
    // Mirrors jsx.ts `enterPropDerivedScope`.
    if !names.is_empty() && !ctx.prop_derived_vars.is_empty() {
        let captured: Vec<(String, Span)> = ctx
            .prop_derived_vars
            .iter()
            .filter(|(_, sp)| alias_captured_by(ctx, sp.start, names.iter().map(|n| n.as_str())))
            .map(|(k, v)| (k.clone(), *v))
            .collect();
        for (name, prev) in captured {
            ctx.prop_derived_vars.remove(name.as_str());
            ctx.prop_derived_log.push(ScopeLog::Alias(name, Some(prev)));
        }
    }
}

/// Does a binding of any of `names` capture a name the alias whose initializer
/// starts at `init_start` mentions in its inlined text? Mirrors jsx.ts
/// `aliasCapturedBy`.
fn alias_captured_by<'n>(ctx: &Ctx, init_start: u32, mut names: impl Iterator<Item = &'n str>) -> bool {
    match ctx.alias_free_names.get(&init_start) {
        Some(free) => names.any(|n| free.contains(n)),
        None => false,
    }
}

/// Every identifier name an alias's INLINED text mentions: the initializer's
/// identifiers (all but a non-computed member property, JSX names and types —
/// the JS walk's `Identifier` nodes) plus, transitively, those of the aliases it
/// references. Mirrors jsx.ts `collectAliasFreeNames`.
fn collect_alias_free_names(init: &Expression, ctx: &Ctx) -> FxHashSet<String> {
    struct FreeNames<'c, 'p> {
        ctx: &'c Ctx<'p>,
        out: FxHashSet<String>,
    }
    impl<'c, 'p> FreeNames<'c, 'p> {
        fn add(&mut self, name: &str) {
            self.out.insert(name.to_string());
            if let Some(sp) = self.ctx.prop_derived_vars.get(name) {
                if let Some(t) = self.ctx.alias_free_names.get(&sp.start) {
                    self.out.extend(t.iter().cloned());
                }
            }
        }
    }
    impl<'a, 'c, 'p> Visit<'a> for FreeNames<'c, 'p> {
        fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
            self.add(it.name.as_str());
        }
        fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
            self.add(it.name.as_str());
        }
        fn visit_identifier_name(&mut self, it: &IdentifierName<'a>) {
            self.add(it.name.as_str());
        }
        fn visit_label_identifier(&mut self, it: &LabelIdentifier<'a>) {
            self.add(it.name.as_str());
        }
        fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
            self.visit_expression(&it.object);
        }
        fn visit_jsx_element_name(&mut self, _: &JSXElementName<'a>) {}
        fn visit_jsx_member_expression(&mut self, _: &JSXMemberExpression<'a>) {}
        fn visit_ts_type(&mut self, _: &TSType<'a>) {}
        fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    }
    let mut f = FreeNames { ctx, out: FxHashSet::default() };
    f.visit_expression(init);
    f.out
}

/// Every name bound anywhere inside `expr` (params, declarators, catch,
/// function and class names) — the inliner's hygiene check. Mirrors the
/// `spanBound` set of jsx.ts `propDerivedEdits`.
fn span_bound_names(expr: &Expression) -> FxHashSet<String> {
    struct Bound {
        out: FxHashSet<String>,
    }
    impl<'a> Visit<'a> for Bound {
        fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
            self.out.insert(it.name.to_string());
        }
        // Type-level bindings are not in the JS walk.
        fn visit_ts_type(&mut self, _: &TSType<'a>) {}
        fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
        fn visit_ts_type_alias_declaration(&mut self, _: &TSTypeAliasDeclaration<'a>) {}
        fn visit_ts_interface_declaration(&mut self, _: &TSInterfaceDeclaration<'a>) {}
        fn visit_ts_enum_declaration(&mut self, _: &TSEnumDeclaration<'a>) {}
    }
    let mut b = Bound { out: FxHashSet::default() };
    b.visit_expression(expr);
    b.out
}

/// Undo-log entry for the lexical scoping of the prop-derived registry AND
/// `props_names` (both name-keyed; both must stop at the declaring scope).
enum ScopeLog {
    /// An alias registration/hide; undo restores the displaced entry.
    Alias(String, Option<Span>),
    /// A newly-registered props name; undo removes it.
    Props(String),
    /// A newly-registered fold-eligible props name; undo removes it.
    Fold(String),
    /// A newly-registered signal / selector variable; undo removes it.
    Signal(String),
    Selector(String),
    /// A change to `prop_derived_fn_inits` membership; carries the PREVIOUS
    /// membership so undo restores it (a nested shadow must not leak outward).
    FnInit(String, bool),
}

fn register_props_name(ctx: &mut Ctx, name: &str) {
    if ctx.props_names.insert(name.to_string()) {
        ctx.prop_derived_log.push(ScopeLog::Props(name.to_string()));
    }
}

fn block_decl_names(stmts: &[Statement], out: &mut Vec<String>) {
    for st in stmts {
        match st {
            Statement::VariableDeclaration(d) => {
                for decl in &d.declarations {
                    collect_pattern_names(&decl.id, out);
                }
            }
            Statement::FunctionDeclaration(f) => {
                if let Some(id) = &f.id {
                    out.push(id.name.to_string());
                }
            }
            Statement::ClassDeclaration(c) => {
                if let Some(id) = &c.id {
                    out.push(id.name.to_string());
                }
            }
            _ => {}
        }
    }
}

fn fn_param_names(params: &oxc_ast::ast::FormalParameters, out: &mut Vec<String>) {
    for param in &params.items {
        collect_pattern_names(&param.pattern, out);
    }
    if let Some(rest) = &params.rest {
        collect_pattern_names(&rest.rest.argument, out);
    }
}

/// A function body: parameters shadow for the whole function (their own
/// defaults included), the parameters are walked, then the body is its own
/// block scope.
fn walk_fn_body(params: &oxc_ast::ast::FormalParameters, stmts: &[Statement], ctx: &mut Ctx) {
    let mark = ctx.prop_derived_log.len();
    let mut names = Vec::new();
    fn_param_names(params, &mut names);
    pd_hide(ctx, &names);
    walk_params(params, ctx);
    pd_hide_hoisted_vars(ctx, stmts);
    walk_block_stmts(stmts, ctx);
    pop_prop_derived_scope(ctx, mark);
}

/// A `var` belongs to the whole body of its function or static block.
fn pd_hide_hoisted_vars(ctx: &mut Ctx, body: &[Statement]) {
    if !ctx.prop_derived_vars.is_empty() {
        pd_hide(ctx, &collect_hoisted_var_names(body));
    }
}

fn pop_prop_derived_scope(ctx: &mut Ctx, mark: usize) {
    while ctx.prop_derived_log.len() > mark {
        match ctx.prop_derived_log.pop().unwrap() {
            ScopeLog::Props(name) => {
                ctx.props_names.remove(name.as_str());
            }
            ScopeLog::Fold(name) => {
                ctx.fold_props.remove(name.as_str());
            }
            ScopeLog::Signal(name) => {
                ctx.signal_vars.remove(name.as_str());
            }
            ScopeLog::Selector(name) => {
                ctx.selector_vars.remove(name.as_str());
            }
            ScopeLog::FnInit(name, was) => {
                if was {
                    ctx.prop_derived_fn_inits.insert(name);
                } else {
                    ctx.prop_derived_fn_inits.remove(name.as_str());
                }
            }
            ScopeLog::Alias(name, Some(span)) => {
                ctx.prop_derived_vars.insert(name, span);
            }
            ScopeLog::Alias(name, None) => {
                ctx.prop_derived_vars.remove(&name);
            }
        }
    }
}

// ── The JSX walk: generic descent with semantic overrides ──────────────────
//
// The JS backend descends into EVERY child of every node (`walkNode` →
// `forEachChildFast`, type-only keys excepted). The Rust walk used to list
// the container kinds it entered, so a container it did not list (parameter
// and binding-pattern defaults, TS namespace bodies, class decorators,
// `extends` expressions, `accessor` fields, …) shipped its JSX untransformed.
// Now every node is walked through `GenericWalk`, oxc's own exhaustive
// traversal, and only the node kinds whose SEMANTICS the walk tracks are
// overridden: scopes (blocks, functions, catch clauses, for-heads, switch
// bodies), component / callback classification (functions, calls) and the JSX
// itself. A node kind added upstream is descended into by default.

/// oxc's exhaustive visitor, with every node kind the JSX walk gives meaning
/// to routed back into the walk below. Type positions are skipped, as in the
/// JS backend (`TYPE_ONLY_CHILD_KEYS`): a type is not a value read.
struct GenericWalk<'c, 'p> {
    ctx: &'c mut Ctx<'p>,
}

impl<'a, 'c, 'p> Visit<'a> for GenericWalk<'c, 'p> {
    fn visit_expression(&mut self, it: &Expression<'a>) {
        walk_expression(it, self.ctx);
    }
    fn visit_statement(&mut self, it: &Statement<'a>) {
        walk_statement(it, self.ctx);
    }
    fn visit_function(&mut self, it: &Function<'a>, _flags: oxc_syntax::scope::ScopeFlags) {
        walk_function(it, self.ctx);
    }
    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        walk_arrow(it, self.ctx);
    }
    fn visit_class(&mut self, it: &Class<'a>) {
        walk_class(it, self.ctx);
    }
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        walk_call(it, self.ctx);
    }
    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        walk_var_decl(it, self.ctx);
    }
    fn visit_block_statement(&mut self, it: &BlockStatement<'a>) {
        walk_block_stmts(&it.body, self.ctx);
    }
    fn visit_static_block(&mut self, it: &StaticBlock<'a>) {
        let mark = self.ctx.prop_derived_log.len();
        pd_hide_hoisted_vars(self.ctx, &it.body);
        walk_block_stmts(&it.body, self.ctx);
        pop_prop_derived_scope(self.ctx, mark);
    }
    // A `namespace` / `module` body is a lexical scope (JS: `TSModuleBlock`
    // in `scopeBindingNames`).
    fn visit_ts_module_block(&mut self, it: &TSModuleBlock<'a>) {
        walk_block_stmts(&it.body, self.ctx);
    }
    fn visit_catch_clause(&mut self, it: &CatchClause<'a>) {
        walk_catch_clause(it, self.ctx);
    }
    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        handle_jsx_element(it, self.ctx);
    }
    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        walk_fragment_expr(it, self.ctx);
    }
    // Type positions (the JS walk's `TYPE_ONLY_CHILD_KEYS`).
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_annotation(&mut self, _: &TSTypeAnnotation<'a>) {}
    fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    fn visit_ts_type_parameter_instantiation(&mut self, _: &TSTypeParameterInstantiation<'a>) {}
    fn visit_ts_class_implements(&mut self, _: &TSClassImplements<'a>) {}
}

/// Walk every child of `stmt` generically (the overrides above still apply).
fn walk_statement_children(stmt: &Statement, ctx: &mut Ctx) {
    oxc_ast_visit::walk::walk_statement(&mut GenericWalk { ctx }, stmt);
}

/// A function's parameters: decorators, binding-pattern defaults and
/// initializers (`({ icon = <b/> }) => …`, `(a = <b/>) => …`, TS parameter
/// properties). Walked inside the function's scope, before its body — the JS
/// walk's `params` key.
fn walk_params(params: &FormalParameters, ctx: &mut Ctx) {
    GenericWalk { ctx }.visit_formal_parameters(params);
}

/// A binding pattern's defaults and computed keys (`const { a = <b/> } = o`,
/// `for (const [x = <b/>] of xs)`, `catch ({ e = <b/> })`).
fn walk_binding_pattern(pattern: &BindingPattern, ctx: &mut Ctx) {
    GenericWalk { ctx }.visit_binding_pattern(pattern);
}

/// A class, every part of it: decorators, the `extends` expression, and each
/// element's decorators, key and value (methods, fields, `accessor` fields,
/// static blocks). Methods reach `walk_function` through the visitor.
fn walk_class(class: &Class, ctx: &mut Ctx) {
    let mark = ctx.prop_derived_log.len();
    if class.r#type == ClassType::ClassExpression {
        pd_hide_own_name(ctx, class.id.as_ref());
    }
    oxc_ast_visit::walk::walk_class(&mut GenericWalk { ctx }, class);
    pop_prop_derived_scope(ctx, mark);
}

/// A variable declaration: register what it declares (signals, prop-derived
/// consts, element-valued bindings), then walk each declarator's pattern
/// (defaults) and initializer, in source order.
fn walk_var_decl(decl: &VariableDeclaration, ctx: &mut Ctx) {
    collect_prop_derived(decl, ctx);
    for declarator in &decl.declarations {
        walk_binding_pattern(&declarator.id, ctx);
        if let Some(init) = &declarator.init {
            set_fold_decl_name(declarator, init, ctx);
            walk_expression(init, ctx);
            ctx.fold_decl_name = None;
        }
    }
}

/// A catch clause: its parameter's names shadow for the clause, the pattern's
/// defaults are walked in that scope, then the body block.
fn walk_catch_clause(handler: &CatchClause, ctx: &mut Ctx) {
    let mark = ctx.prop_derived_log.len();
    if let Some(param) = &handler.param {
        let mut names = Vec::new();
        collect_pattern_names(&param.pattern, &mut names);
        pd_hide(ctx, &names);
        walk_binding_pattern(&param.pattern, ctx);
    }
    walk_block_stmts(&handler.body.body, ctx);
    pop_prop_derived_scope(ctx, mark);
}

/// Statement walker. Block-scoping frame: a bare `VariableDeclaration`
/// registers into its ENCLOSING scope; every other statement (block, for-head,
/// switch body, …) is itself a scope boundary for the registry.
fn walk_statement(stmt: &Statement, ctx: &mut Ctx) {
    let scoped = match stmt {
        Statement::VariableDeclaration(_) => false,
        // `export const x = …` registers into the enclosing (module) scope;
        // `export function F(props) {…}` is itself a scope (its props name).
        Statement::ExportDeclaration(exp) => {
            !matches!(&exp.declaration, Declaration::VariableDeclaration(_))
        }
        _ => true,
    };
    let mark = ctx.prop_derived_log.len();
    walk_statement_inner(stmt, ctx);
    if scoped {
        pop_prop_derived_scope(ctx, mark);
    }
}

fn walk_statement_inner(stmt: &Statement, ctx: &mut Ctx) {
    match stmt {
        // A for-head's declarations shadow for the whole loop (head included).
        Statement::ForStatement(for_stmt) => {
            if let Some(ForStatementInit::VariableDeclaration(d)) = &for_stmt.init {
                let mut names = Vec::new();
                for decl in &d.declarations {
                    collect_pattern_names(&decl.id, &mut names);
                }
                pd_hide(ctx, &names);
            }
            walk_statement_children(stmt, ctx);
        }
        Statement::ForInStatement(f) => {
            if let ForStatementLeft::VariableDeclaration(d) = &f.left {
                let mut names = Vec::new();
                for decl in &d.declarations {
                    collect_pattern_names(&decl.id, &mut names);
                }
                pd_hide(ctx, &names);
            }
            walk_statement_children(stmt, ctx);
        }
        Statement::ForOfStatement(f) => {
            if let ForStatementLeft::VariableDeclaration(d) = &f.left {
                let mut names = Vec::new();
                for decl in &d.declarations {
                    collect_pattern_names(&decl.id, &mut names);
                }
                pd_hide(ctx, &names);
            }
            walk_statement_children(stmt, ctx);
        }
        // The case bodies' declarations shadow for the whole switch body.
        Statement::SwitchStatement(s) => {
            walk_expression(&s.discriminant, ctx);
            let mut names = Vec::new();
            for case in &s.cases {
                block_decl_names(&case.consequent, &mut names);
            }
            pd_hide(ctx, &names);
            for case in &s.cases {
                if let Some(test) = &case.test {
                    walk_expression(test, ctx);
                }
                for stmt in &case.consequent {
                    walk_statement(stmt, ctx);
                }
            }
        }
        // Everything else — blocks, declarations (`export` forms included),
        // classes, functions, `try`, TS namespaces and modules, `export =`, … —
        // through the generic visitor and its overrides.
        _ => walk_statement_children(stmt, ctx),
    }
}

/// Expression walker. A function expression is a scope boundary for the
/// `props_names` / alias registries (its component-props registration must not
/// outlive it — see `ScopeLog`).
fn walk_expression(expr: &Expression, ctx: &mut Ctx) {
    let mark = ctx.prop_derived_log.len();
    walk_expression_inner(expr, ctx);
    pop_prop_derived_scope(ctx, mark);
}

fn walk_expression_inner(expr: &Expression, ctx: &mut Ctx) {
    match expr {
        Expression::JSXElement(el) => handle_jsx_element(el, ctx),
        Expression::JSXFragment(frag) => walk_fragment_expr(frag, ctx),
        Expression::ArrowFunctionExpression(arrow) => walk_arrow(arrow, ctx),
        Expression::FunctionExpression(func) => walk_function(func, ctx),
        Expression::ClassExpression(class) => walk_class(class, ctx),
        Expression::CallExpression(call) => walk_call(call, ctx),
        // Every other expression, through the generic visitor: its children
        // that need meaning (calls inside `?.` chains, functions, classes,
        // JSX) come back through the overrides.
        _ => oxc_ast_visit::walk::walk_expression(&mut GenericWalk { ctx }, expr),
    }
}

/// An expression-position fragment.
fn walk_fragment_expr(frag: &JSXFragment, ctx: &mut Ctx) {
    let old = ctx.parent_is_jsx;
    // A fragment breaks the "direct parent is a component" relationship,
    // as the JSX-child fragment arm of `walk_jsx_child` already says. An
    // expression-position fragment (`{(r) => (<><dt/><dd/></>)}` under a
    // `<For>` that is a component's sole child) must not inherit the outer
    // component's flags.
    let old_component = ctx.parent_is_component_jsx_element;
    ctx.parent_is_jsx = true;
    ctx.parent_is_component_jsx_element = false;
    for child in &frag.children {
        walk_jsx_child(child, ctx);
    }
    ctx.parent_is_jsx = old;
    ctx.parent_is_component_jsx_element = old_component;
}

/// A call: its callee, then its arguments as callbacks (see
/// `walk_call_arguments`). Optional calls (`a?.(…)`) arrive here too.
fn walk_call(call: &CallExpression, ctx: &mut Ctx) {
    walk_expression(&call.callee, ctx);
    walk_call_arguments(&call.arguments, ctx);
}

fn walk_arrow(arrow: &ArrowFunctionExpression, ctx: &mut Ctx) {
    let mark = ctx.prop_derived_log.len();
    // Consume the JSX-child-callback flag: a `<For>{(row) => …}</For>`
    // render callback's parameter is a runtime item, NOT reactive
    // props. Also consume the call-argument flag: a `.map`/`.filter`/
    // any-callback argument arrow's param is likewise a runtime item.
    // Clear both immediately so nested arrows inside the body still
    // register their own props (mirrors JS `maybeRegisterComponentProps`
    // skips for JSX-child render callbacks AND CallExpression args).
    let is_jsx_child_cb = ctx.in_jsx_child_callback;
    let is_callback_arg = ctx.in_callback_argument;
    ctx.in_jsx_child_callback = false;
    ctx.in_callback_argument = false;
    // A capitalized `const X = () => …` (read before the props arm takes it).
    let is_component = !is_callback_arg && ctx.fold_decl_name.is_some();
    if !is_jsx_child_cb && !is_callback_arg {
        maybe_register_component_props_arrow(arrow, ctx);
    }
    let old = ctx.parent_is_jsx;
    ctx.parent_is_jsx = false;
    // Track signal name shadowing for scope awareness
    let shadows = if !ctx.signal_vars.is_empty() {
        let s = find_shadowing_names_arrow(arrow, ctx);
        for name in &s { ctx.shadowed_signals.insert(name.clone()); }
        s
    } else { vec![] };
    let jsx_fn_shadows = if !ctx.jsx_fn_vars.is_empty() {
        let s = find_shadowing_jsx_fn_names_arrow(arrow, ctx);
        for name in &s { ctx.shadowed_jsx_fns.insert(name.clone()); }
        s
    } else { vec![] };
    let outer_depth = enter_component_body(is_component, ctx);
    walk_arrow_body(arrow, ctx);
    ctx.callback_depth = outer_depth;
    for name in &shadows { ctx.shadowed_signals.remove(name); }
    for name in &jsx_fn_shadows { ctx.shadowed_jsx_fns.remove(name); }
    ctx.parent_is_jsx = old;
    pop_prop_derived_scope(ctx, mark);
}

/// Any `Function` node the walk reaches: a declaration (statement, `export`,
/// `export default`, `declare function`) or an expression (a function
/// expression, an object or class method's value).
///
/// The props name it registers ends with it. A statement ends its scope too, but the
/// members of a class are one statement: `m(y) { return <b/> }` left `y` a props name
/// for every member below it.
fn walk_function(func: &Function, ctx: &mut Ctx) {
    let mark = ctx.prop_derived_log.len();
    match func.r#type {
        FunctionType::FunctionDeclaration | FunctionType::TSDeclareFunction => {
            walk_function_decl(func, ctx)
        }
        FunctionType::FunctionExpression | FunctionType::TSEmptyBodyFunctionExpression => {
            walk_function_expr(func, ctx)
        }
    }
    pop_prop_derived_scope(ctx, mark);
}

fn walk_function_decl(func: &Function, ctx: &mut Ctx) {
    maybe_register_component_props_fn(func, ctx);
    maybe_register_jsx_fn_decl(func, ctx);
    let shadows = if !ctx.signal_vars.is_empty() {
        let s = find_shadowing_names(func, ctx);
        for name in &s { ctx.shadowed_signals.insert(name.clone()); }
        s
    } else { vec![] };
    let jsx_fn_shadows = if !ctx.jsx_fn_vars.is_empty() {
        let s = find_shadowing_jsx_fn_names(func, ctx);
        for name in &s { ctx.shadowed_jsx_fns.insert(name.clone()); }
        s
    } else { vec![] };
    let outer_depth = enter_component_body(is_capitalized_fn_decl(func), ctx);
    walk_fn_body(&func.params, func.body.as_ref().map_or(&[][..], |b| &b.statements), ctx);
    ctx.callback_depth = outer_depth;
    for name in &shadows { ctx.shadowed_signals.remove(name); }
    for name in &jsx_fn_shadows { ctx.shadowed_jsx_fns.remove(name); }
}

fn walk_function_expr(func: &Function, ctx: &mut Ctx) {
    // Function-EXPRESSION components (`const C = function (props) { … }`)
    // register reactive props exactly like the arrow arm — the JS backend
    // treats them as components, so Rust must too (parity; pre-fix their
    // props were baked STATIC). Honour the JSX-child-callback guard so a
    // `<For>{function (row) { … }}</For>` render callback's param is NOT
    // mistaken for reactive props. Also honour the call-argument guard
    // (`arr.map(function (item) { … })`) for the same reason.
    let is_jsx_child_cb = ctx.in_jsx_child_callback;
    let is_callback_arg = ctx.in_callback_argument;
    ctx.in_jsx_child_callback = false;
    ctx.in_callback_argument = false;
    // A capitalized `const X = function (…) {…}` (read before the props arm takes it).
    let is_component = !is_callback_arg && ctx.fold_decl_name.is_some();
    if !is_jsx_child_cb && !is_callback_arg {
        maybe_register_component_props_fn(func, ctx);
    }
    let old = ctx.parent_is_jsx;
    ctx.parent_is_jsx = false;
    let shadows = if !ctx.signal_vars.is_empty() {
        let s = find_shadowing_names(func, ctx);
        for name in &s { ctx.shadowed_signals.insert(name.clone()); }
        s
    } else { vec![] };
    let jsx_fn_shadows = if !ctx.jsx_fn_vars.is_empty() {
        let s = find_shadowing_jsx_fn_names(func, ctx);
        for name in &s { ctx.shadowed_jsx_fns.insert(name.clone()); }
        s
    } else { vec![] };
    let outer_depth = enter_component_body(is_component, ctx);
    pd_hide_own_name(ctx, func.id.as_ref());
    walk_fn_body(&func.params, func.body.as_ref().map_or(&[][..], |b| &b.statements), ctx);
    ctx.callback_depth = outer_depth;
    for name in &shadows { ctx.shadowed_signals.remove(name); }
    for name in &jsx_fn_shadows { ctx.shadowed_jsx_fns.remove(name); }
    ctx.parent_is_jsx = old;
}

/// Walk a call's arguments, flagging each DIRECT function argument as a
/// callback: its param is a runtime value, NOT reactive props
/// (`.map`/`.filter`/any callback). The arrow/function arm consumes and clears
/// the flag, so nested arrows inside the body still register their own props.
/// Mirrors the JS `isCallbackArg` parent check in `walkNode`.
fn walk_call_arguments(arguments: &[Argument], ctx: &mut Ctx) {
    for arg in arguments {
        match arg {
            Argument::SpreadElement(spread) => walk_expression(&spread.argument, ctx),
            _ => {
                if let Some(e) = arg.as_expression() {
                    let is_fn = matches!(
                        e,
                        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
                    );
                    let old_cb_arg = ctx.in_callback_argument;
                    if is_fn {
                        ctx.callback_depth += 1;
                        ctx.in_callback_argument = true;
                    }
                    walk_expression(e, ctx);
                    if is_fn {
                        ctx.callback_depth -= 1;
                    }
                    ctx.in_callback_argument = old_cb_arg;
                }
            }
        }
    }
}

/// Run `f` with a callback's parameters in scope, as the walk has them on
/// entering the arrow: a parameter shadows a signal of its name (no auto-call)
/// and hides a prop-derived alias it re-binds (no inlining). For the `_ssr`
/// item builders, which slice the callback body's holes without walking the
/// callback itself. Mirrors jsx.ts `inCallbackScope`.
fn in_callback_scope<T>(
    cb: &ArrowFunctionExpression,
    ctx: &mut Ctx,
    f: impl FnOnce(&mut Ctx) -> T,
) -> T {
    let mark = ctx.prop_derived_log.len();
    let mut names = Vec::new();
    fn_param_names(&cb.params, &mut names);
    pd_hide(ctx, &names);
    let shadows =
        if !ctx.signal_vars.is_empty() { find_shadowing_names_arrow(cb, ctx) } else { vec![] };
    for name in &shadows {
        ctx.shadowed_signals.insert(name.clone());
    }
    let r = f(ctx);
    for name in &shadows {
        ctx.shadowed_signals.remove(name);
    }
    pop_prop_derived_scope(ctx, mark);
    r
}

fn walk_arrow_body(arrow: &ArrowFunctionExpression, ctx: &mut Ctx) {
    // A concise `() => expr` has no statements under oxc 0.147. Under 0.126 it
    // carried a synthetic ExpressionStatement that `walk_statement` forwarded to
    // `walk_expression`, so forward it here or the body goes unwalked entirely.
    if let Some(e) = arrow.get_expression() {
        let mark = ctx.prop_derived_log.len();
        let mut names = Vec::new();
        fn_param_names(&arrow.params, &mut names);
        pd_hide(ctx, &names);
        walk_params(&arrow.params, ctx);
        walk_expression(e, ctx);
        pop_prop_derived_scope(ctx, mark);
        return;
    }
    walk_fn_body(
        &arrow.params,
        arrow.get_function_body().map_or(&[][..], |b| &b.statements),
        ctx,
    );
}

fn walk_jsx_child(child: &JSXChild, ctx: &mut Ctx) {
    match child {
        JSXChild::Element(el) => handle_jsx_element(el, ctx),
        JSXChild::Fragment(frag) => {
            let old = ctx.parent_is_jsx;
            // Mirror the JS backend: fragments are transparent in JSX
            // semantics but they DO break the "direct parent is a
            // component" relationship. The JS walker passes `parentJsx`
            // to `handleJsxExpression` only from the immediate JSXElement
            // iteration — fragment-nested expression children fall through
            // generic descent and lose the parent context. Clear here so
            // a `{x}` inside `<Comp><>{x}</></Comp>` still goes through
            // the wrap path (matches JS-backend equivalence).
            let old_component = ctx.parent_is_component_jsx_element;
            ctx.parent_is_jsx = true;
            ctx.parent_is_component_jsx_element = false;
            for child in &frag.children {
                walk_jsx_child(child, ctx);
            }
            ctx.parent_is_jsx = old;
            ctx.parent_is_component_jsx_element = old_component;
        }
        JSXChild::ExpressionContainer(container) => {
            handle_jsx_expression_child(container, ctx);
        }
        JSXChild::Text(_text) => {}
        JSXChild::Spread(spread) => {
            walk_expression(&spread.expression, ctx);
        }
    }
}

// ─── JSX element handling ────────────────────────────────────────────────────

fn handle_jsx_element(el: &JSXElement, ctx: &mut Ctx) {
    if !ctx.ssr {
        handle_jsx_element_body(el, ctx);
        return;
    }
    let prev_client = ctx.ssr_client;
    let prev_owner = ctx.ssr_owner;
    ssr_enter_element(el, ctx);
    handle_jsx_element_body(el, ctx);
    ctx.ssr_client = prev_client;
    ctx.ssr_owner = prev_owner;
}

fn handle_jsx_element_body(el: &JSXElement, ctx: &mut Ctx) {
    // Rocketstyle-collapse: a candidate component with a resolved site collapses
    // to a single `__rsCollapse` cloneNode — children are baked into the SSR-
    // resolved template, so do NOT recurse into the subtree. Mirrors the JS
    // walk's `if (tryRocketstyleCollapse(node)) return` at the JSXElement head.
    if try_rocketstyle_collapse(el, ctx) {
        return;
    }

    // Compile-to-string SSR fast path (opt-in via `options.ssrTemplate`).
    // Emits `_ssr(...)` for eligible static-skeleton subtrees; falls through
    // to the h() path on any non-eligible shape. Byte-identical to the JS
    // backend's `trySsrTemplateEmit` (native-equivalence oracle). Placed at
    // the SAME walk position as the JS `if (ssrTemplate && … trySsrTemplateEmit)`.
    if ctx.ssr_template && try_ssr_template_emit(el, ctx) {
        return;
    }

    // Try template emit (non-self-closing only)
    if !is_self_closing(el) && try_template_emit(el, ctx) {
        return;
    }

    // Check warnings (<For> without by)
    check_for_warnings(el, ctx);

    let is_component = is_component_element(el);
    // An element with a live spread is handed to `_liveSpread`; its spreads keep
    // their places as `_spreadN` and of a name written twice only the last is
    // kept. Not one that holds an `await` or `yield`: the spreads are read when
    // the element is made, which is after it. Mirrors JS `walkJsxElement`.
    let live = !ctx.ssr && !is_component && has_live_spread(el, ctx) && !element_contains_suspension(el, false);
    let takes = late_node_takes(el, ctx);
    if live || takes.is_some() {
        let mut open = String::from(if ctx.parent_is_jsx { "{" } else { "" });
        let mut close = String::new();
        if let Some(names) = &takes {
            ctx.needs_late_node_import = true;
            let names = names.join(", ");
            if names.is_empty() {
                open.push_str("_lateNode(() => ");
                close = String::from(")");
            } else {
                open.push_str(&format!("(({names}) => _lateNode(() => "));
                close = format!("))({names})");
            }
        }
        if live {
            if jsx_tag_name(el).contains('-') {
                ctx.needs_custom_spread_import = true;
                open.push_str("_customSpread(");
            } else {
                ctx.needs_live_spread_import = true;
                open.push_str("_liveSpread(");
            }
            close.insert(0, ')');
        }
        if ctx.parent_is_jsx {
            close.push('}');
        }
        ctx.add_replacement(el.span.start, el.span.start, open);
        ctx.add_replacement(el.span.end, el.span.end, close);
    }
    let tag = jsx_tag_name(el);
    // A templated element's attributes are sliced into the client bind as raw
    // source: nothing inside them is a client template. Mirrors JS.
    let attr_client = ctx.ssr_client;
    if ctx.ssr_client == SSR_CLIENT_IN {
        ctx.ssr_client = SSR_CLIENT_RAW;
    }
    // Process attributes
    let attrs = &el.opening_element.attributes;
    for (i, attr) in attrs.iter().enumerate() {
        match attr {
            JSXAttributeItem::Attribute(a) => {
                let name = jsx_attr_name(&a.name);
                let repeated = live
                    && attrs[i + 1..].iter().any(|later| {
                        matches!(later, JSXAttributeItem::Attribute(l) if jsx_attr_name(&l.name) == name)
                    });
                if repeated {
                    ctx.add_replacement(a.span.start, a.span.end, String::new());
                } else {
                    handle_jsx_attribute(a, el, is_component, ctx);
                }
            }
            JSXAttributeItem::SpreadAttribute(spread) => {
                handle_jsx_spread_attribute(spread, is_component, live.then_some(i), ctx);
            }
        }
    }
    ctx.ssr_client = attr_client;

    // Text fusion on the h() path (see `fuse_text_children`): the whole child
    // span becomes ONE accessor child. DOM elements only. Mirrors JS.
    if !is_component && !tag.is_empty() && !is_self_closing(el) {
        // In the browser, plain parts can be taken where the JSX stands. The server reads
        // all of them when it renders the element.
        let mut args: Vec<String> = Vec::new();
        let root = el.span.start;
        let is_keyed = template_root_key_text(el, ctx).is_some();
        let fused = fuse_text_children(el, ctx, false, &mut |text, expr, ctx| {
            if ctx.ssr || is_mounted_at_once(root, ctx) {
                return text;
            }
            let how = take_late(Part::Expr(expr), root, is_keyed, ctx);
            if how.is_none() {
                return text;
            }
            let (arg, used) = handed(&text, &how, args.len());
            args.push(arg);
            used
        });
        if let Some(fused) = fused {
            let start = el.opening_element.span.end;
            let end = el.closing_element.as_ref().map(|c| c.span.start).unwrap_or(start);
            let inner = format!("() => {}", fused);
            let text = format!("{{{}}}", if args.is_empty() { inner } else { hand_over(&inner, &args) });
            ctx.add_replacement(start, end, text);
            return;
        }
    }

    // Process children
    let old_parent_is_jsx = ctx.parent_is_jsx;
    let old_parent_is_component = ctx.parent_is_component_jsx_element;
    ctx.parent_is_jsx = true;
    ctx.parent_is_component_jsx_element = is_component;
    for child in &el.children {
        walk_jsx_child(child, ctx);
    }
    ctx.parent_is_jsx = old_parent_is_jsx;
    ctx.parent_is_component_jsx_element = old_parent_is_component;
}

fn check_for_warnings(el: &JSXElement, ctx: &mut Ctx) {
    let tag = jsx_tag_name(el);
    if tag != "For" {
        return;
    }
    let has_by = el.opening_element.attributes.iter().any(|attr| {
        if let JSXAttributeItem::Attribute(a) = attr {
            return jsx_attr_name(&a.name) == "by";
        }
        false
    });
    if !has_by {
        ctx.warn(
            el.opening_element.name.span(),
            "<For> without a \"by\" prop throws when it mounts: \"by\" is required to key the rows. Add by={(item) => item.id} (or by={(item) => item} for unique strings or numbers).".to_string(),
            "missing-key-on-for",
        );
    }
}

fn handle_jsx_attribute(
    attr: &JSXAttribute,
    _parent_el: &JSXElement,
    is_component: bool,
    ctx: &mut Ctx,
) {
    let name_owned = jsx_attr_name(&attr.name);
    let name: &str = &name_owned;
    if name == "key" {
        return;
    }
    let value = match &attr.value {
        Some(v) => v,
        None => return,
    };
    let container = match value {
        JSXAttributeValue::ExpressionContainer(c) => c,
        _ => return,
    };
    let expr = match &container.expression {
        JSXExpression::EmptyExpression(_) => return,
        _ => match jsx_expr_as_expression(&container.expression) {
            Some(e) => e,
            None => return,
        },
    };
    // `ref` / `on*`: sliced like the template path's `emit_ref` /
    // `emit_event_listener` (see `slice_unwrapped_attr_value`).
    if name == "ref" || is_event_handler(name) {
        let sp = expr.span();
        let sliced = slice_handler_value(expr, ctx);
        if sliced != ctx.source[sp.start as usize..sp.end as usize] {
            ctx.add_replacement(sp.start, sp.end, sliced);
        }
        return;
    }

    if is_component {
        // For component props: single JSX children are just recursed into
        let is_single_jsx = matches!(expr, Expression::JSXElement(_) | Expression::JSXFragment(_));
        if is_single_jsx {
            // Reset parent_is_jsx — we're inside an attribute value `prop={<Elem/>}`,
            // not a JSX child, so templates shouldn't get brace-wrapped.
            let old = ctx.parent_is_jsx;
            ctx.parent_is_jsx = false;
            walk_expression(expr, ctx);
            ctx.parent_is_jsx = old;
            return;
        }

        // Try hoisting
        if let Some(hoist_name) = maybe_hoist_expr(expr, ctx) {
            ctx.add_replacement(expr.span().start, expr.span().end, hoist_name);
            return;
        }

        // A prop value that builds JSX: walked, not sliced (see `wrap_walked`).
        if should_wrap(expr, ctx) && contains_jsx_in_expr(expr) {
            ctx.needs_rp_import = true;
            wrap_walked(expr, "_rp(() => (", "))", ctx);
            let sp = expr.span();
            ctx.lens(
                sp.start,
                sp.end,
                "reactive-prop",
                "live prop — signal reads here are tracked into the component".to_string(),
            );
            return;
        }
        // Wrap with _rp() if dynamic
        if should_wrap(expr, ctx) {
            let sliced = slice_expr(expr, ctx);
            // Parenthesize an expression that STARTS with `{` (see jsx.ts wrap).
            let inner = if sliced.starts_with('{') {
                format!("({})", sliced)
            } else {
                sliced
            };
            let sp = expr.span();
            // Mirrors jsx.ts: a bare signal call wraps with `_rpd` (direct tier).
            if let Some(name) = bare_signal_callee(expr, ctx) {
                ctx.add_replacement(sp.start, sp.end, format!("_rpd({})", name));
                ctx.needs_rpd_import = true;
            } else if let Some(folded) = fold_prop_emit(expr, &inner, ctx) {
                ctx.add_replacement(sp.start, sp.end, folded);
            } else {
                ctx.add_replacement(sp.start, sp.end, format!("_rp(() => {})", inner));
                ctx.needs_rp_import = true;
            }
            ctx.lens(
                sp.start,
                sp.end,
                "reactive-prop",
                "live prop — signal reads here are tracked into the component".to_string(),
            );
        } else {
            slice_unwrapped_attr_value(expr, ctx);
        }
    } else {
        // DOM prop: hoist, wrap with () =>, or slice an unwrapped value.
        if let Some(hoist_name) = maybe_hoist_expr(expr, ctx) {
            ctx.add_replacement(expr.span().start, expr.span().end, hoist_name);
        } else if should_wrap(expr, ctx) {
            wrap_expr(expr, ctx);
        } else {
            slice_unwrapped_attr_value(expr, ctx);
        }
    }
}

/// Slice an h()-path attribute value the walk does NOT wrap or hoist — an
/// `on*` handler, a `ref`, a function-valued prop (`render={() => …}`), or a
/// static value holding one — through `slice_expr`, exactly as the template
/// path slices the identical attribute (`emit_event_listener` / `emit_ref`):
/// bare signals are auto-called and prop-derived consts inlined, so a handler
/// reads the live prop on every element path, not the setup value on the h()
/// path only. A non-handler value that BUILDS JSX (a render prop) is walked
/// instead (`walk_h_path`), so the nested JSX gets the JSX rules: in a slice a
/// component prop lost its `_rp` and `each={items}` became a one-time
/// `items()` read (#4797). Handlers and refs stay sliced
/// (`slice_handler_value`). Pushes nothing when the slice is the source text.
/// Mirrors `sliceUnwrappedAttrValue` in jsx.ts.
fn slice_unwrapped_attr_value(expr: &Expression, ctx: &mut Ctx) {
    if contains_jsx_in_expr(expr) {
        walk_h_path_value(expr, ctx);
        return;
    }
    let sp = expr.span();
    let sliced = slice_expr(expr, ctx);
    if sliced != ctx.source[sp.start as usize..sp.end as usize] {
        ctx.add_replacement(sp.start, sp.end, sliced);
    }
}

/// The identifier edits `slice_expr` would make, applied to a WALKED
/// expression (a function child — `<Comp>{() => count + label}</Comp>`,
/// `<For>{(r) => …}</For>` — or any other unwrapped value) before the walk
/// descends into it: bare signals get a zero-width `()`, and — under the same
/// gate `slice_expr` uses — prop-derived consts are inlined, so a component's
/// function child reads the live prop exactly as a template element's does.
/// Edits inside nested JSX are left to that JSX's own emit, which the walk
/// reaches next; the rest cover identifiers only, disjoint from the walk's own
/// edits (those cover JSX only). Mirrors `sliceUnsliced` in jsx.ts.
fn slice_unsliced(expr: &Expression, ctx: &mut Ctx) {
    if matches!(expr, Expression::JSXElement(_) | Expression::JSXFragment(_)) {
        return;
    }
    let call_signals =
        !ctx.signal_vars.is_empty() && ctx.signal_vars.len() > ctx.shadowed_signals.len();
    let inline = !ctx.prop_derived_vars.is_empty()
        && (accesses_props(expr, ctx) || fn_body_accesses_props(expr, ctx));
    if !call_signals && !inline {
        return;
    }
    let sp = expr.span();
    let mut idents: Vec<(u32, u32)> = Vec::new();
    if call_signals {
        let mut shadows: Vec<String> = Vec::new();
        collect_signal_idents(expr, ctx, &mut idents, sp.start, sp.end, &mut shadows);
    }
    let pd_edits = if inline { prop_derived_edits(expr, ctx) } else { Vec::new() };
    if idents.is_empty() && pd_edits.is_empty() {
        return;
    }
    struct JsxSpans {
        spans: Vec<(u32, u32)>,
    }
    impl<'a> Visit<'a> for JsxSpans {
        fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
            self.spans.push((it.span.start, it.span.end));
        }
        fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
            self.spans.push((it.span.start, it.span.end));
        }
    }
    let mut finder = JsxSpans { spans: Vec::new() };
    finder.visit_expression(expr);
    let in_jsx = |start: u32, end: u32| finder.spans.iter().any(|&(s, e)| start >= s && end <= e);
    for (start, end) in idents {
        if in_jsx(start, end) {
            continue;
        }
        let suffix = signal_edit_suffix(&ctx.source, start, end);
        ctx.add_replacement(end, end, suffix);
    }
    for (start, end, text) in pd_edits {
        if in_jsx(start, end) {
            continue;
        }
        ctx.add_replacement(start, end, text);
    }
}

/// Handle `{...spreadExpr}` attributes on COMPONENT JSX (DOM elements use
/// the template path's `_applyProps` instead).
///
/// Bug class this closes: esbuild's automatic JSX runtime compiles
/// `<Comp {...a} foo={x}>` to `jsx(Comp, { ...a, foo: x })`. The JS-level
/// object spread fires every getter on `a` and stores the resolved value
/// — so any reactive prop on `a` (e.g. `splitProps` result carrying
/// compiler-emitted `_rp` getters from a parent component) is collapsed
/// to its initial value before `Comp` sees it.
///
/// Fix: wrap each spread source with `_wrapSpread(...)` so its getters
/// are re-branded as `_rp` thunks pointing back at the original. JS
/// spread copies the brands as plain data property values; later in the
/// mount pipeline, `makeReactiveProps` converts the brands back into
/// getters that lazily read from the live source — preserving the
/// reactive subscription end-to-end.
///
/// Idempotent: skip when the argument is already a `_wrapSpread(...)`
/// call so multi-pass / re-run compilation doesn't double-wrap.
/// Parens and TS type layers, value-transparent.
fn unwrap_value_layers<'b, 'a>(expr: &'b Expression<'a>) -> &'b Expression<'a> {
    let mut cur = expr;
    loop {
        match cur {
            Expression::ParenthesizedExpression(p) => cur = &p.expression,
            Expression::TSAsExpression(e) => cur = &e.expression,
            Expression::TSSatisfiesExpression(e) => cur = &e.expression,
            Expression::TSNonNullExpression(e) => cur = &e.expression,
            Expression::TSTypeAssertion(e) => cur = &e.expression,
            _ => return cur,
        }
    }
}

/// `slice_expr` of a DOM element's spread argument, on both element paths (the
/// template's `_applyProps`, the h() path's `{...arg}`): an
/// exactly-bare signal property of an object-literal argument stays bare.
/// Mirrors the JS `sliceExpr` + `isBareDomSpreadValue` pair.
fn slice_dom_spread_arg(arg: &Expression, ctx: &mut Ctx) -> String {
    let prev = ctx.dom_spread_obj;
    if let Expression::ObjectExpression(obj) = unwrap_value_layers(arg) {
        ctx.dom_spread_obj = obj.span.start;
    }
    let out = slice_expr(arg, ctx);
    ctx.dom_spread_obj = prev;
    out
}

/// A spread whose ARGUMENT reads something live (`{...getInputProps()}`): the
/// object it yields can change its names, not only its values. Such a root never
/// becomes a template. Mirrors JS `isLiveSpread` (asked in `hasBailAttr`, which
/// has no context here, so the callers of `template_element_count` ask).
fn has_live_spread(el: &JSXElement, ctx: &mut Ctx) -> bool {
    el.opening_element.attributes.iter().any(|attr| {
        matches!(attr, JSXAttributeItem::SpreadAttribute(sp)
            if !is_wrapped_spread(&sp.argument) && is_dynamic(&sp.argument, ctx))
    })
}

/// Is a spread argument the output of an earlier compile already? Mirrors JS `isWrapped`.
fn is_wrapped_spread(arg: &Expression) -> bool {
    matches!(arg, Expression::CallExpression(c)
        if matches!(&c.callee, Expression::Identifier(id) if id.name.as_str() == "_wrapSpread"))
}

/// Wrap a spread argument with `_wrapSpread(...)`, on a component and on an
/// element that keeps the h() path alike; an element passes `1`. Mirrors JS
/// `handleJsxSpreadAttribute`.
fn handle_jsx_spread_attribute(
    spread: &JSXSpreadAttribute,
    is_component: bool,
    live: Option<usize>,
    ctx: &mut Ctx,
) {
    let arg = &spread.argument;
    let sp = if live.is_some() { spread.span } else { arg.span() };
    let (open, close) = match live {
        Some(i) => (format!("_spread{i}={{() => ("), ")}"),
        None => ("_wrapSpread(".to_string(), if is_component { ")" } else { ", 1)" }),
    };
    // Idempotent guard: don't double-wrap on re-compilation.
    let wrap = !is_wrapped_spread(arg);
    if wrap && live.is_none() {
        ctx.needs_wrap_spread_import = true;
    }
    if contains_jsx_in_expr(arg) {
        // A spread argument that BUILDS JSX gets the attribute rules per
        // property (`walk_spread_arg`), on a component and a DOM element alike
        // (#4797). The walk replaces no range around the JSX, so nested edits
        // cannot overlap.
        if wrap {
            ctx.add_replacement(sp.start, arg.span().start, open);
        }
        walk_spread_arg(arg, ctx);
        if wrap {
            ctx.add_replacement(arg.span().end, sp.end, close.to_string());
        }
        return;
    }
    if is_component {
        // Walk the spread argument FIRST so any nested signal accesses get
        // their own transformations applied.
        walk_expression(arg, ctx);
    }
    if wrap {
        let sliced = if is_component {
            slice_expr(arg, ctx)
        } else {
            slice_dom_spread_arg(arg, ctx)
        };
        ctx.add_replacement(sp.start, sp.end, format!("{open}{sliced}{close}"));
    }
}

fn handle_jsx_expression_child(container: &JSXExpressionContainer, ctx: &mut Ctx) {
    if ctx.ssr && ctx.ssr_client == SSR_CLIENT_IN {
        let marks = match jsx_expr_as_expression(&container.expression) {
            Some(e) => ssr_slot_needs_markers(container, e, ctx),
            None => false,
        };
        // The client slices a template's expression children into the bind as
        // raw source, so nothing inside one is a template — except a child that
        // builds JSX, which the client preserves and walks (`client_walks_hole`).
        // Mirror that: walk it, under no template. Mirrors JS.
        let walked = client_walks_hole(container, ctx);
        ctx.ssr_client = if walked { SSR_CLIENT_NONE } else { SSR_CLIENT_RAW };
        handle_jsx_expression_child_inner(container, marks, walked, ctx);
        ctx.ssr_client = SSR_CLIENT_IN;
        return;
    }
    handle_jsx_expression_child_inner(container, false, false, ctx);
}

/// The raw-expression span starts of every JSX child expression whose holding
/// element sits in SVG or MathML content by its JSX ancestry: the chain runs
/// through elements (components included) and fragments up to the first
/// non-JSX parent; `svg`, `math`, an SVG-only or a MathML-only tag enter foreign content and
/// `foreignObject` returns to HTML. A hole there is never walked WITH templates
/// (`client_walks_hole`), because each element it builds would be a template
/// root namespaced by its own tag alone; it is walked with its JSX kept on the
/// h() path instead (`h_path_holes`). A pre-pass because the walk has no
/// parent pointers. The second set holds the span starts of the elements in
/// such content, for `template_element_count`. Mirrors jsx.ts
/// `inForeignContent`.
fn collect_foreign_content(program: &Program) -> (FxHashSet<u32>, FxHashSet<u32>) {
    struct F {
        inherited: bool,
        holes: FxHashSet<u32>,
        elements: FxHashSet<u32>,
    }
    fn children<'a>(f: &mut F, kids: &[JSXChild<'a>], state: bool) {
        for child in kids {
            match child {
                JSXChild::Element(c) => {
                    f.inherited = state;
                    f.visit_jsx_element(c);
                }
                JSXChild::Fragment(frag) => children(f, &frag.children, state),
                JSXChild::ExpressionContainer(c) => {
                    if state {
                        if let Some(e) = jsx_expr_as_expression(&c.expression) {
                            f.holes.insert(e.span().start);
                        }
                    }
                    f.inherited = false;
                    f.visit_jsx_expression_container(c);
                }
                other => {
                    f.inherited = false;
                    f.visit_jsx_child(other);
                }
            }
        }
    }
    impl<'a> Visit<'a> for F {
        fn visit_jsx_element(&mut self, el: &JSXElement<'a>) {
            let inherited = std::mem::replace(&mut self.inherited, false);
            let tag = jsx_tag_name(el);
            let state = if tag == "foreignObject" {
                false
            } else if tag == "svg" || tag == "math" || is_svg_root_tag(tag) || is_mathml_root_tag(tag) {
                true
            } else {
                inherited
            };
            if state {
                self.elements.insert(el.span().start);
            }
            self.visit_jsx_opening_element(&el.opening_element);
            self.inherited = false;
            children(self, &el.children, state);
        }
        fn visit_jsx_fragment(&mut self, frag: &JSXFragment<'a>) {
            let inherited = std::mem::replace(&mut self.inherited, false);
            children(self, &frag.children, inherited);
        }
    }
    let mut f = F { inherited: false, holes: FxHashSet::default(), elements: FxHashSet::default() };
    f.visit_program(program);
    (f.holes, f.elements)
}

/// Does the client PRESERVE this expression child of a templated element as a
/// hole and walk it (`process_one_child`), rather than slice it into the bind?
/// True exactly when the expression builds JSX. The caller guarantees the
/// child's element is client-templated. The one predicate the client emit, the
/// SSR h()-path emit and the `_ssr` emit share. Mirrors jsx.ts `clientWalksHole`.
fn client_walks_hole(container: &JSXExpressionContainer, ctx: &Ctx) -> bool {
    match jsx_expr_as_expression(&container.expression) {
        Some(e) => {
            contains_jsx_in_expr(unwrap_type_layers(e)) && !ctx.foreign_holes.contains(&e.span().start)
        }
        None => false,
    }
}

fn handle_jsx_expression_child_inner(
    container: &JSXExpressionContainer,
    marks: bool,
    walked: bool,
    ctx: &mut Ctx,
) {
    let expr = match &container.expression {
        JSXExpression::EmptyExpression(_) => return,
        _ => match jsx_expr_as_expression(&container.expression) {
            Some(e) => e,
            None => return,
        },
    };

    // Try hoisting
    if let Some(hoist_name) = maybe_hoist_expr(expr, ctx) {
        let text = if marks {
            ctx.needs_slot_import = true;
            format!("_slot({})", hoist_name)
        } else {
            hoist_name
        };
        ctx.add_replacement(expr.span().start, expr.span().end, text);
        return;
    }

    // Wrap if dynamic
    if should_wrap(expr, ctx) {
        // Carve-out: stable references passed as JSX children of a
        // COMPONENT parent are emitted bare (no accessor wrap). Mirrors
        // the JS backend's `handleJsxExpression(node, parentJsx)` —
        // see `packages/core/compiler/src/jsx.ts` + the bisect tests at
        // `packages/core/compiler/src/tests/component-child-no-wrap.test.ts`.
        // Background: the kinetic Stagger + bokisch.com Intro reproducer
        // (PR #731 shipped the library-side workaround). The compiler
        // wrapping `{children}` as `() => h.children` in component child
        // position breaks libraries that iterate / cloneVNode children
        // directly.
        // #2348: a stable reference whose root is the component's PROPS param
        // (`{props.title}`) — or a prop-derived const the inlining pass
        // rewrites into one — is GETTER-BACKED: reading it once at jsx() time
        // fires the `_rp` getter eagerly and FREEZES the value, while the
        // identical expression as a component attr gets `_rp(() => …)` (live).
        // `accesses_props` covers both halves (props-member reads + prop-
        // derived identifier refs) — mirrors the JS backend's
        // `!readsFromProps(expr) && !referencesPropDerived(expr)`. Such reads
        // fall through to `wrap_expr` (the `() => expr` accessor). Plain
        // stable refs keep the bare carve-out (the kinetic children class).
        if ctx.parent_is_component_jsx_element
            && is_stable_reference(expr)
            && !references_signal_var(expr, ctx)
        {
            // #2348: props-backed stable refs (props-member reads or
            // prop-derived consts — `accesses_props` covers both) are
            // GETTER-BACKED: bare emission freezes them. They get the
            // `() => expr` accessor instead of the bare carve-out. Both
            // branches operate on the type-UNWRAPPED expression (casts are
            // runtime-erased; keeps both backends' slicers byte-identical
            // under `as`/`!`). Mirrors the JS backend exactly.
            if accesses_props(unwrap_type_layers(expr), ctx) {
                let sp = expr.span();
                let unwrapped = unwrap_type_layers(expr);
                let sliced = slice_expr(unwrapped, ctx);
                ctx.add_replacement(sp.start, sp.end, format!("() => {}", sliced));
                ctx.lens(
                    sp.start,
                    sp.end,
                    "reactive",
                    "live — re-evaluates whenever its signals change".to_string(),
                );
                return;
            }
            // Skip the carve-out for signal references — `<Comp>{count}</Comp>`
            // (bare signal identifier) is the user's deliberate "make this
            // reactive at the call site" pattern. Auto-call + wrap converts
            // to `() => count()` so the receiving component re-evaluates
            // inside its mountReactive/mountChild scope. Prop-derived
            // stable refs (the kinetic / bokisch fix shape) take the bare
            // path.
            //
            // Slice the UNWRAPPED expression (TS type-only layers stripped)
            // so cross-backend equivalence holds — the JS backend does
            // the same. Esbuild strips TS casts at the next stage anyway.
            let sp = expr.span();
            let unwrapped = unwrap_type_layers(expr);
            let sliced = slice_expr(unwrapped, ctx);
            ctx.add_replacement(sp.start, sp.end, sliced);
            return;
        }
        if walked {
            // `wrap_expr` would slice the JSX away from the walk. Bracket the
            // untouched range instead (the `() => (…)` the client's `_mountSlot`
            // takes) and walk it; the closer goes after the walk so an edit the
            // walk inserts at the end lands inside. Mirrors JS.
            let sp = expr.span();
            ctx.add_replacement(sp.start, sp.start, "() => (".to_string());
            walk_expr_child_unsliced(expr, ctx);
            ctx.add_replacement(sp.end, sp.end, ")".to_string());
            ctx.lens(
                sp.start,
                sp.end,
                "reactive",
                "live — re-evaluates whenever its signals change".to_string(),
            );
            return;
        }
        wrap_expr(expr, ctx);
        return;
    }

    // A client placeholder whose value is not an accessor: zero-width edits
    // around the untouched range, so the walk below still transforms the
    // inside. The closer goes AFTER the walk, so an edit the walk inserts at the
    // same offset (a signal auto-call's `()`) lands inside it. Mirrors JS.
    if marks {
        ctx.needs_slot_import = true;
        ctx.add_replacement(expr.span().start, expr.span().start, "_slot(".to_string());
    }
    walk_expr_child_unsliced(expr, ctx);
    if marks {
        ctx.add_replacement(expr.span().end, expr.span().end, ")".to_string());
    }
}

/// Walk an expression child the emit does NOT slice, with the flags its
/// container position implies. Mirrors jsx.ts `walkUnslicedExpr`.
fn walk_expr_child_unsliced(expr: &Expression, ctx: &mut Ctx) {
    // Reset parent_is_jsx since we're already inside a JSX expression
    // container `{...}`.
    let old = ctx.parent_is_jsx;
    ctx.parent_is_jsx = false;
    // Flag a DIRECT arrow/function child as a render callback so its first
    // parameter is not registered as reactive component props — see the
    // `in_jsx_child_callback` field doc.
    let is_render_cb = matches!(
        expr,
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
    );
    let old_cb = ctx.in_jsx_child_callback;
    ctx.in_jsx_child_callback = is_render_cb;
    slice_unsliced(expr, ctx);
    walk_expression(expr, ctx);
    ctx.in_jsx_child_callback = old_cb;
    ctx.parent_is_jsx = old;
}

// ── SSR range markers for client placeholders (#4385 case D) ────────────────
//
// Every child the CLIENT template lowers to a `<!>` placeholder must be a
// `<!--$-->…<!--/$-->` range in the server HTML, or its element's SOLE child
// (markers elided on both sides): hydration finds a placeholder's content by
// its range. A reactive child is an accessor and gets one; a FIXED child did
// not. So the SSR emit tracks which elements the client templates and brackets
// the fixed children that become placeholders there (`_slot(x)` on the h()
// path, `<!--$-->` + `_escSole(x)` + `<!--/$-->` on the `_ssr` path). The state
// errs only toward NONE/RAW, which keeps today's bytes. See the JS backend's
// `ssrEnterElement` for the full contract; every function here mirrors it.

const SSR_CLIENT_NONE: u8 = 0;
const SSR_CLIENT_IN: u8 = 1;
const SSR_CLIENT_RAW: u8 = 2;

/// Would the client's `try_template_emit` lower this element to a template root?
fn client_templates_root(el: &JSXElement, ctx: &mut Ctx) -> bool {
    if is_self_closing(el) || ctx.wrapped_jsx_depth > 0 || has_live_spread(el, ctx) || holds_seen_component(el, ctx) {
        return false;
    }
    template_element_count(el, true, ctx.client_tpl_components, in_foreign_content(el, ctx), Some(ctx)) >= 1
}

/// Enter a JSX element on the SSR walk (the caller saves and restores
/// `ssr_client` / `ssr_owner`).
fn ssr_enter_element(el: &JSXElement, ctx: &mut Ctx) {
    if ctx.ssr_client == SSR_CLIENT_RAW {
        ctx.ssr_owner = None;
        return;
    }
    let tag = jsx_tag_name(el);
    if tag.is_empty() || !is_lower_case(tag) {
        ctx.ssr_client = SSR_CLIENT_NONE;
        ctx.ssr_owner = None;
        return;
    }
    if ctx.ssr_client != SSR_CLIENT_IN && client_templates_root(el, ctx) {
        ctx.ssr_client = SSR_CLIENT_IN;
    }
    ctx.ssr_owner = if ctx.ssr_client == SSR_CLIENT_IN
        && !is_self_closing(el)
        && !fuse_text_children_probe(el, ctx)
    {
        Some(ssr_sole_child(el).map(|i| el.children[i].span().start))
    } else {
        None
    };
}

/// Does this expression child of the current owner take a client `<!>`
/// placeholder its server output does not already bracket? `wrap_node` is the
/// node the caller's own wrap decision reads.
fn ssr_slot_needs_markers(
    container: &JSXExpressionContainer,
    wrap_node: &Expression,
    ctx: &mut Ctx,
) -> bool {
    if ctx.ssr_client != SSR_CLIENT_IN {
        return false;
    }
    let Some(sole) = ctx.ssr_owner else {
        return false;
    };
    if sole == Some(container.span.start) {
        return false;
    }
    let Some(expr) = jsx_expr_as_expression(&container.expression) else {
        return false;
    };
    let u = unwrap_type_layers(expr);
    if literal_child_text(u).is_some() {
        return false;
    }
    if matches!(
        u,
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
    ) {
        return false;
    }
    !should_wrap(wrap_node, ctx)
}

fn maybe_hoist_expr(expr: &Expression, ctx: &mut Ctx) -> Option<String> {
    match expr {
        Expression::JSXElement(el) => {
            if is_static_jsx_node(el) {
                let name = ctx.next_hoist_name();
                let sp = expr.span();
                let text = slice_span(sp, ctx);
                ctx.hoists.push(Hoist {
                    name: name.clone(),
                    text,
                });
                ctx.lens(
                    sp.start,
                    sp.end,
                    "hoisted-static",
                    "static — hoisted once to module scope, never re-evaluated".to_string(),
                );
                Some(name)
            } else {
                None
            }
        }
        Expression::JSXFragment(frag) => {
            if is_static_jsx_fragment(frag) {
                let name = ctx.next_hoist_name();
                let sp = expr.span();
                let text = slice_span(sp, ctx);
                ctx.hoists.push(Hoist {
                    name: name.clone(),
                    text,
                });
                ctx.lens(
                    sp.start,
                    sp.end,
                    "hoisted-static",
                    "static — hoisted once to module scope, never re-evaluated".to_string(),
                );
                Some(name)
            } else {
                None
            }
        }
        _ => None,
    }
}

/// Stable reference — bare Identifier or non-computed MemberExpression chain
/// terminating in an Identifier or `this`. Reading once captures the same
/// value as reading repeatedly inside an effect (the underlying getter
/// resolves identically either way), so the no-wrap path doesn't lose
/// reactivity. Mirrors `isStableReference` in `src/jsx.ts`.
///
/// TS type-only layers (`as T` / `satisfies T` / non-null `!` /
/// `<T>expr`) and parentheses are transparent — they don't change runtime
/// semantics so we unwrap to look at the underlying expression. Real-app
/// reproducer: `<Comp>{children as VNode[]}</Comp>` in kinetic's
/// `createKineticComponent.tsx` — without unwrap the carve-out misses
/// the very pattern it was written for.
fn is_stable_reference(expr: &Expression) -> bool {
    let u = unwrap_type_layers(expr);
    match u {
        Expression::Identifier(_) => true,
        Expression::StaticMemberExpression(member) => {
            // StaticMemberExpression is the non-computed form `obj.prop`.
            // Walk down the object chain — must terminate in Identifier or
            // `this`. Computed accesses (`obj[key]`) come through
            // `ComputedMemberExpression` and are NOT stable references
            // (the index might be dynamic).
            walk_member_chain(&member.object)
        }
        _ => false,
    }
}

fn walk_member_chain(expr: &Expression) -> bool {
    let u = unwrap_type_layers(expr);
    match u {
        Expression::Identifier(_) => true,
        Expression::ThisExpression(_) => true,
        Expression::StaticMemberExpression(member) => walk_member_chain(&member.object),
        _ => false,
    }
}

/// Strip TS type-only layers + parens that don't affect runtime value.
/// A primitive literal — a value that can never be a function. Mirrors the JS
/// backend's `isPrimitiveLiteralNode` (#4086).
fn is_primitive_literal_expr(expr: &Expression) -> bool {
    match unwrap_type_layers(expr) {
        Expression::StringLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::BigIntLiteral(_)
        | Expression::RegExpLiteral(_) => true,
        Expression::TemplateLiteral(t) => t.expressions.is_empty(),
        Expression::UnaryExpression(u) => {
            matches!(u.operator, UnaryOperator::UnaryNegation | UnaryOperator::UnaryPlus)
                && matches!(u.argument, Expression::NumericLiteral(_))
        }
        _ => false,
    }
}

/// An expression whose value can never be a FUNCTION: a literal, a template,
/// `undefined`, an object or array literal, a unary or binary operation, a pure coercion or
/// allow-listed pure call, or a conditional whose branches are all of these.
/// Anything else may hold an accessor, which a static-position attribute sink
/// must bind live (#5182). Mirrors the JS backend's `isNeverFunctionNode`.
fn is_never_function_expr(expr: &Expression) -> bool {
    match unwrap_type_layers(expr) {
        Expression::TemplateLiteral(_)
        | Expression::ObjectExpression(_)
        | Expression::ArrayExpression(_)
        | Expression::BinaryExpression(_)
        | Expression::UnaryExpression(_) => true,
        Expression::ConditionalExpression(c) => {
            is_never_function_expr(&c.consequent) && is_never_function_expr(&c.alternate)
        }
        // `cond ? 'true' : undefined` — the attribute-removal idiom.
        Expression::Identifier(id) => id.name == "undefined",
        // `String(x)` / `Number(x)` / `Boolean(x)` and the allow-listed pure
        // calls over literal arguments (`Math.max(1, 2)`) return data.
        Expression::CallExpression(call) => is_pure_coercion_call(call) || is_pure_static_call(call),
        other => is_primitive_literal_expr(other),
    }
}

/// A static CHILD value that can never be a function OR mount anything:
/// `is_never_function_expr` minus object and array literals, through
/// conditionals. Mirrors the JS backend's `isPlainChildNode`.
fn is_plain_child_expr(expr: &Expression) -> bool {
    match unwrap_type_layers(expr) {
        Expression::ObjectExpression(_) | Expression::ArrayExpression(_) => false,
        Expression::ConditionalExpression(c) => {
            is_plain_child_expr(&c.consequent) && is_plain_child_expr(&c.alternate)
        }
        other => is_never_function_expr(other),
    }
}

fn unwrap_type_layers<'a>(expr: &'a Expression<'a>) -> &'a Expression<'a> {
    let mut cur = expr;
    loop {
        cur = match cur {
            Expression::TSAsExpression(e) => &e.expression,
            Expression::TSSatisfiesExpression(e) => &e.expression,
            Expression::TSNonNullExpression(e) => &e.expression,
            Expression::TSTypeAssertion(e) => &e.expression,
            Expression::ParenthesizedExpression(e) => &e.expression,
            _ => return cur,
        };
    }
}

fn wrap_expr(expr: &Expression, ctx: &mut Ctx) {
    if contains_jsx_in_expr(expr) {
        wrap_walked(expr, "() => (", ")", ctx);
        let sp = expr.span();
        ctx.lens(
            sp.start,
            sp.end,
            "reactive",
            "live — re-evaluates whenever its signals change".to_string(),
        );
        return;
    }
    let sliced = slice_expr(expr, ctx);
    // Parenthesize an expression that STARTS with `{` (see jsx.ts wrap).
    let text = if sliced.starts_with('{') {
        format!("() => ({})", sliced)
    } else {
        format!("() => {}", sliced)
    };
    let sp = expr.span();
    ctx.add_replacement(sp.start, sp.end, text);
    ctx.lens(
        sp.start,
        sp.end,
        "reactive",
        "live — re-evaluates whenever its signals change".to_string(),
    );
}

/// Wrap an accessor around an expression that BUILDS JSX, walking it in place
/// instead of slicing it, so the JSX inside gets the reactivity rules every
/// other JSX element gets (a keyed `.map` row's `{row.label()}` becomes the
/// row's own binding). The JSX stays on the h() path. Mirrors JS `wrapWalked`
/// — see its doc comment.
fn wrap_walked(expr: &Expression, open: &str, close: &str, ctx: &mut Ctx) {
    let sp = expr.span();
    ctx.add_replacement(sp.start, sp.start, open.to_string());
    walk_h_path(expr, ctx);
    ctx.add_replacement(sp.end, sp.end, close.to_string());
}

/// `slice_expr` for an `on*` handler or a `ref` value, on every path. Handlers
/// are imperative: JSX they build is built at event time, so an explicit read
/// there stays a one-time read as written; an EXACTLY-BARE signal that is a
/// prop value or child of any element in that JSX stays bare (#4797). Mirrors
/// `sliceHandlerValue` in jsx.ts.
fn slice_handler_value(expr: &Expression, ctx: &mut Ctx) -> String {
    let prev = ctx.in_handler_slice;
    ctx.in_handler_slice = true;
    let out = slice_expr(expr, ctx);
    ctx.in_handler_slice = prev;
    out
}

/// A spread argument that builds JSX, property by property: an `on*` / `ref`
/// property's value is a handler (`slice_handler_value`), every other part is
/// walked like a render prop (`walk_h_path`). A non-object argument is walked
/// whole. Mirrors `walkSpreadArg` in jsx.ts.
fn walk_spread_arg(arg: &Expression, ctx: &mut Ctx) {
    let Expression::ObjectExpression(obj) = arg else {
        walk_h_path(arg, ctx);
        return;
    };
    for prop in &obj.properties {
        match prop {
            ObjectPropertyKind::SpreadProperty(sp) => walk_h_path(&sp.argument, ctx),
            ObjectPropertyKind::ObjectProperty(p) => {
                // `{ items }` keeps the binding: a shorthand value is never
                // auto-called. Mirrors JS `walkSpreadArg`.
                if p.shorthand {
                    continue;
                }
                if p.computed {
                    if let Some(k) = p.key.as_expression() {
                        walk_h_path(k, ctx);
                    }
                }
                let key_name: &str = if p.computed {
                    ""
                } else {
                    match &p.key {
                        PropertyKey::StaticIdentifier(id) => id.name.as_str(),
                        PropertyKey::StringLiteral(l) => l.value.as_str().unwrap_or(""),
                        _ => "",
                    }
                };
                if key_name == "ref" || is_event_handler(key_name) {
                    let sp = p.value.span();
                    let sliced = slice_handler_value(&p.value, ctx);
                    if sliced != ctx.source[sp.start as usize..sp.end as usize] {
                        ctx.add_replacement(sp.start, sp.end, sliced);
                    }
                } else {
                    walk_h_path_value(&p.value, ctx);
                }
            }
        }
    }
}

/// Walk an expression in place with its JSX kept on the h() path — the walk
/// `wrap_walked` runs, with no accessor around it (a render prop, a handler or
/// ref that builds JSX). Mirrors `walkHPath` in jsx.ts.
fn walk_h_path(expr: &Expression, ctx: &mut Ctx) {
    walk_h_path_as(expr, ctx, false);
}

/// `walk_h_path`, flagging a DIRECT function value as a render callback
/// (`children={(item) => …}`, a spread-object property `render: (row) => …`)
/// so its parameter is not registered as reactive component props — the
/// attribute spelling compiles like the child spelling (#4797). Mirrors the
/// JSXAttribute / spread-property skip in JS `maybeRegisterComponentProps`.
fn walk_h_path_value(expr: &Expression, ctx: &mut Ctx) {
    let is_fn = matches!(expr, Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_));
    walk_h_path_as(expr, ctx, is_fn);
}

fn walk_h_path_as(expr: &Expression, ctx: &mut Ctx, render_cb: bool) {
    ctx.wrapped_jsx_depth += 1;
    let old = ctx.parent_is_jsx;
    let old_cb = ctx.in_jsx_child_callback;
    ctx.parent_is_jsx = false;
    ctx.in_jsx_child_callback = render_cb;
    slice_unsliced(expr, ctx);
    walk_expression(expr, ctx);
    ctx.in_jsx_child_callback = old_cb;
    ctx.parent_is_jsx = old;
    ctx.wrapped_jsx_depth -= 1;
}

// ─── Compile-to-string SSR fast path (`options.ssrTemplate`) ─────────────────
//
// Byte-for-byte port of the JS backend's `ssrTemplate` emit (jsx.ts). Lowers an
// eligible static-skeleton element tree to a single `_ssr(["<li>…","</li>"],
// hole0, …)` string template — the SSR analog of the DOM `_tpl()` cloneNode
// path. Correctness rests on the runtime resolving each hole through the SAME
// `renderNode` the h() path uses; eligibility is CONSERVATIVE (bail to h() on
// any shape not provably byte-identical). The parity oracle is
// `native-equivalence.test.ts` (JS↔Rust byte-identity) + the seeded
// `fuzz-equivalence.test.ts`.

#[derive(Clone, Copy, PartialEq)]
enum SsrMode {
    Recursed,
    MapItem,
    /// Recursed CHILD semantics (wrap markers) but a plain-string `_ssrItem`
    /// return — the `_ssrForKeyed` item callback (no per-row RawHtml alloc).
    ForItem,
}

struct SsrBuf {
    statics: Vec<String>,
    holes: Vec<String>,
    /// Per-hole: is the emitted helper's return type PROVABLY `string`?
    ///
    /// `_ssrAttr` / `_ssrAttrGen` / `_ssrAttrUrl` are declared `: string`, so a
    /// fused concat can interpolate them with no runtime check. `_esc` is
    /// `MaybeAsync` and `_ssrChildren` / `_ssrForKeyed` return `RawHtml`, so
    /// those need a `typeof === 'string'` guard — see `build_ssr_for_item_body`.
    /// Mirrors the JS backend's `SsrBuf.holeStr` exactly.
    hole_str: Vec<bool>,
    /// Per-hole: a PRESERVED source SPAN, or `None` for a generated-text hole.
    ///
    /// A COMPONENT child cannot be serialized (its output is runtime-only) and
    /// must not be re-emitted as generated text either — building the `h()`
    /// call here would duplicate the reactive-prop machinery and is exactly how
    /// the two backends drift. Instead the child's source range is PRESERVED:
    /// `try_ssr_template_emit` brackets it with replacements and re-walks it so
    /// its props transform in place. Spans (not node refs) are stored so
    /// `SsrBuf` needs no lifetime parameter. Mirrors the JS `SsrBuf.holeSrc`.
    hole_src: Vec<Option<SrcHole>>,
    /// Per-hole: the `ssr_ns_path` a PRESERVED source hole was emitted under
    /// (empty for generated holes, whose text already carries it). Mirrors the
    /// JS `SsrBuf.holeSrc[i].ns`.
    hole_ns: Vec<String>,
    /// A GENERATED hole's text contains JSX — rendered by `_esc`/`_escSole` the
    /// moment the `_ssr(...)` arguments evaluate, so the call is wrapped in
    /// `_ssrDeferred` like a preserved component hole. Propagates from `.map` /
    /// `<For>` item buffers. Mirrors JS `SsrBuf.deferJsx`.
    defer_jsx: bool,
}

/// A preserved source span plus the helper text wrapped around it:
/// `_ssrNode(`…`)` for a component child, `_esc(`/`_escSole(`…`)` for an
/// expression child. `is_expr` picks the re-walk (expression vs element).
#[derive(Clone, Copy)]
struct SrcHole {
    start: u32,
    end: u32,
    open: &'static str,
    close: &'static str,
    is_expr: bool,
    /// A comma expression. The range is an argument, so it gets its brackets back (see
    /// `slice_expr`).
    is_sequence: bool,
    /// `ssr_client` for the later walk of the preserved range (JS `client`).
    client: u8,
}

impl SrcHole {
    fn bracket(self, text: &'static str) -> &'static str {
        if self.is_sequence { text } else { "" }
    }
}

impl SsrBuf {
    fn new() -> Self {
        SsrBuf {
            statics: vec![String::new()],
            holes: Vec::new(),
            hole_str: Vec::new(),
            hole_src: Vec::new(),
            hole_ns: Vec::new(),
            defer_jsx: false,
        }
    }
    fn emit_static(&mut self, s: &str) {
        // statics is never empty (seeded with one "" element).
        let last = self.statics.last_mut().unwrap();
        last.push_str(s);
    }
    fn emit_hole(&mut self, expr_text: String) {
        self.emit_hole_kind(expr_text, false);
    }
    /// `provably_string` mirrors the JS `ssrEmitHole(buf, text, provablyString)`
    /// third argument.
    fn emit_hole_kind(&mut self, expr_text: String, provably_string: bool) {
        self.holes.push(expr_text);
        self.hole_str.push(provably_string);
        self.hole_src.push(None);
        self.hole_ns.push(String::new());
        self.statics.push(String::new());
    }
    /// A hole whose text is the child's OWN source range, left in place.
    /// Mirrors the JS `ssrEmitSourceHole`.
    fn emit_source_hole(&mut self, el: &JSXElement, client: u8, ctx: &mut Ctx) {
        let sp = el.span();
        let ns = ctx.ssr_ns_path.clone();
        self.emit_source_hole_wrapped(sp.start, sp.end, "_ssrNode(", ")", false, ns, client, false);
    }
    #[allow(clippy::too_many_arguments)]
    fn emit_source_hole_wrapped(
        &mut self,
        start: u32,
        end: u32,
        open: &'static str,
        close: &'static str,
        is_expr: bool,
        ns: String,
        client: u8,
        is_sequence: bool,
    ) {
        self.holes.push(String::new());
        self.hole_str.push(false);
        self.hole_src.push(Some(SrcHole { start, end, open, close, is_expr, is_sequence, client }));
        self.hole_ns.push(ns);
        self.statics.push(String::new());
    }
}

/// SSR text/attr escaping — replicates `@pyreon/runtime-server`'s `escapeHtml`
/// (all five of `& < > " '`, unconditional). Mirrors the JS backend's
/// `escapeHtmlSsr` byte-for-byte. Only ASCII chars are transformed, so
/// `chars()` iteration is byte-identical to the JS charCode loop.
fn escape_html_ssr(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

/// Void elements — `renderElement` emits `<tag />` regardless of children, so a
/// bake with content would diverge. Bail. Mirrors JS `SSR_VOID_TAGS`.
fn ssr_is_void_tag(tag: &str) -> bool {
    matches!(
        tag,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

/// URL-bearing attributes guarded by `@pyreon/core/url-guard` on the SSR path.
/// Mirrors JS `SSR_URL_ATTRS` (kept in sync with url-guard.ts).
fn ssr_is_url_attr(name: &str) -> bool {
    matches!(
        name,
        // Mirror of core's `URL_ATTRS` — identity-locked by the JS twin's
        // test. `xlink:href` is SVG's URL attribute; omitting it routed
        // `<a xlink:href={evil}>` to the guard-skipping lean helper.
        "href" | "src" | "action" | "formaction" | "poster" | "cite" | "data" | "xlink:href"
    )
}

/// Is the global `name` provably NOT rebound anywhere in the module? Used for
/// the roots of `PURE_CALLS` names (`parseInt`, `Math`, …, #5244) and by the
/// SSR emit's `String` / `Number` checks. A call or a member read is a use of
/// the global; any other occurrence (a declaration, a parameter, a rest
/// element `...Math`, an import, an object key, a word in a string or comment)
/// and a `function` / `class` declaration count as a rebinding. A false only
/// forgoes a shortcut. Mirrors the JS `globalIntact` byte for byte.
fn global_intact(source: &str, name: &str) -> bool {
    let bytes = source.as_bytes();
    let n = name.len();
    let mut i = 0;
    while let Some(pos) = source[i..].find(name) {
        let start = i + pos;
        let end = start + n;
        i = end;
        // word boundary on the left; a member read `x.Math` is another name,
        // but the `...` of a rest element is not a member read
        if start > 0 {
            let p = bytes[start - 1];
            if p.is_ascii_alphanumeric() || p == b'_' || p == b'$' {
                continue;
            }
            if p == b'.' && !(start >= 3 && bytes[start - 2] == b'.' && bytes[start - 3] == b'.') {
                continue;
            }
        }
        // word boundary on the right
        if let Some(&q) = bytes.get(end) {
            if q.is_ascii_alphanumeric() || q == b'_' || q == b'$' {
                continue;
            }
        }
        // immediately a call or a member read → a use of the global (JS `\s`
        // between them, as the JS regex's `(?!\s*[(.])`)
        let next = source[end..].trim_start_matches(is_js_regex_space);
        if next.starts_with('(') || next.starts_with('.') {
            continue;
        }
        return false;
    }
    // a `function`/`class` declaration is followed by `(`/`{` like a call and
    // must still count as a rebinding
    !declares_global(source, name)
}

fn is_ident_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'$'
}

/// Does `source` declare `function name` / `function* name` / `class name`?
/// Mirrors JS `declaresGlobal`: the keyword with a left word boundary, then a
/// gap (JS `\s` chars, block comments up to their first `*/`, line comments to
/// the end of the line), for `function` an optional `*` and another gap, then
/// the name with a right word boundary. Linear: each gap is skipped once and
/// each comment by a binary search over positions found once (`GapIndex`), so
/// thousands of unclosed `function /*` do not rescan to the end each time.
fn declares_global(source: &str, name: &str) -> bool {
    let bytes = source.as_bytes();
    let mut g = GapIndex { src: source, closes: None, eols: None };
    for kw in ["function", "class"] {
        let mut i = 0;
        while let Some(pos) = source[i..].find(kw) {
            let start = i + pos;
            i = start + kw.len();
            if start > 0 && is_ident_byte(bytes[start - 1]) {
                continue;
            }
            let mut p = g.skip(i);
            if kw == "function" && bytes.get(p) == Some(&b'*') {
                p = g.skip(p + 1);
            }
            if source[p..].starts_with(name) && !bytes.get(p + name.len()).is_some_and(|&b| is_ident_byte(b)) {
                return true;
            }
        }
    }
    false
}

/// Block-comment closes and line terminators of a source (byte offsets),
/// each found once on first use. Mirrors JS `GapIndex`.
struct GapIndex<'a> {
    src: &'a str,
    closes: Option<Vec<usize>>,
    eols: Option<Vec<usize>>,
}

impl GapIndex<'_> {
    /// Skip JS `\s` whitespace and comments from byte offset `i` (a block
    /// comment up to its first `*/`; a line comment up to, not including, its
    /// line terminator). An unclosed block comment is not skipped.
    fn skip(&mut self, mut i: usize) -> usize {
        let src = self.src;
        loop {
            i += src[i..].len() - src[i..].trim_start_matches(is_js_regex_space).len();
            if src[i..].starts_with("/*") {
                let closes = self.closes.get_or_insert_with(|| src.match_indices("*/").map(|(p, _)| p).collect());
                match first_at_or_after(closes, i + 2) {
                    Some(c) => i = c + 2,
                    None => return i,
                }
            } else if src[i..].starts_with("//") {
                let eols = self.eols.get_or_insert_with(|| {
                    src.char_indices()
                        .filter(|&(_, c)| matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}'))
                        .map(|(p, _)| p)
                        .collect()
                });
                i = first_at_or_after(eols, i + 2).unwrap_or(src.len());
            } else {
                return i;
            }
        }
    }
}

/// The first entry of the sorted `positions` that is `>= i`.
fn first_at_or_after(positions: &[usize], i: usize) -> Option<usize> {
    positions.get(positions.partition_point(|&p| p < i)).copied()
}

/// An attribute name `renderPropSkipped` drops: `on` + letters in any case,
/// except the ordinary words. Mirrors JS `SSR_HANDLER_NAME_RE` (core's
/// `HANDLER_NAME_RE`).
fn is_handler_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    bytes.len() > 2
        && bytes[..2].eq_ignore_ascii_case(b"on")
        && bytes[2..].iter().all(u8::is_ascii_alphabetic)
        && !ORDINARY_ON_WORDS.iter().any(|word| bytes[2..].eq_ignore_ascii_case(word.as_bytes()))
}

/// What follows `on` in the ordinary words of that form (`once`, `online`).
const ORDINARY_ON_WORDS: &[&str] = &[
    "boarding",
    "ce",
    "demand",
    "going",
    "line",
    "ly",
    "screen",
    "set",
    "site",
    "stage",
    "to",
    "tology",
    "top",
    "ward",
    "yx",
];

/// JS regex `\s` char set (for `SSR_URL_SCHEME_NOISE_RE`).
/// Faithful to ECMAScript's `\s`: ASCII ws + NBSP + the Unicode-space set +
/// U+FEFF; NOT `char::is_whitespace` (which excludes U+FEFF and includes U+0085).
fn is_js_regex_space(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

fn starts_with_ci(s: &str, prefix: &str) -> bool {
    s.len() >= prefix.len() && s.as_bytes()[..prefix.len()].eq_ignore_ascii_case(prefix.as_bytes())
}

/// Does the value start with `javascript:`, `vbscript:` or `data:` once
/// whitespace and ASCII controls are taken out (the browser strips those from
/// ANYWHERE in a URL before it resolves the scheme)? Covers at least what core's
/// `isUnsafeUrl` refuses. Mirrors JS `SSR_UNSAFE_URL_RE` over
/// `SSR_URL_SCHEME_NOISE_RE`.
fn ssr_unsafe_url(value: &str) -> bool {
    let stripped: String =
        value.chars().filter(|c| *c > '\u{0020}' && !is_js_regex_space(*c)).collect();
    ["javascript:", "vbscript:", "data:"].iter().any(|scheme| starts_with_ci(&stripped, scheme))
}

/// A URL attribute, in any (ASCII) case. Mirrors JS `isUrlAttr`.
fn is_url_attr(name: &str) -> bool {
    ssr_is_url_attr(&name.to_ascii_lowercase())
}

/// Must the runtime's guard decide about this literal attribute value? Then
/// neither emit may bake it. Mirrors JS `literalNeedsGuard`.
fn literal_needs_guard(name: &str, value: &str) -> bool {
    is_url_attr(name) && ssr_unsafe_url(value)
}

/// An attribute that keeps its element on the h() path: an event-handler name
/// that is not the `onClick` spelling, or a JSX string URL with an HTML entity
/// the guard has to read (`/^(?:[^/?#:]*|\s*data:[^]*)&/i`). oxc keeps entities
/// literal, while the JSX transform decodes them before h() sees the value.
/// Mirrors JS `runtimeOnlyAttr`.
fn runtime_only_attr(attr: &JSXAttribute, name: &str) -> bool {
    if is_handler_name(name) {
        return !is_event_handler(name);
    }
    let Some(JSXAttributeValue::StringLiteral(s)) = &attr.value else { return false };
    if !is_url_attr(name) {
        return false;
    }
    let value = js_text(s.value);
    value.find(['/', '?', '#', ':', '&']).is_some_and(|i| value.as_bytes()[i] == b'&')
        || (starts_with_ci(value.trim_start_matches(is_js_regex_space), "data:") && value.contains('&'))
}

/// A generic attribute (`_ssrAttrGen` fast path is byte-identical): lowercase
/// name, not class/style, not aria-*, not URL-bearing. Mirrors JS
/// `ssrAttrIsGeneric`.
fn ssr_attr_is_generic(name: &str) -> bool {
    if name.bytes().any(|b| b.is_ascii_uppercase()) {
        return false;
    }
    if name == "class" || name == "style" {
        return false;
    }
    if name.as_bytes().first() == Some(&97) && name.starts_with("aria-") {
        return false;
    }
    if ssr_is_url_attr(name) {
        return false;
    }
    true
}

/// A URL char-code that `isUnsafeUrl`'s fast path proves SAFE (no leading ws,
/// not the start of `javascript:`/`vbscript:`/`data:`): printable ASCII
/// 33–126, ≠ j/J/v/V/d/D. Mirrors JS `SSR_SAFE_URL_START_RE`.
fn ssr_url_char_safe(c: u32) -> bool {
    c > 32 && c < 127 && (c | 32) != 106 && (c | 32) != 118 && (c | 32) != 100
}

/// The expression provably evaluates to a STRING (never null/bool). Mirrors JS
/// `ssrProvablyString`.
fn ssr_provably_string(node: &Expression, ctx: &Ctx) -> bool {
    let node = unwrap_type_layers(node);
    match node {
        Expression::StringLiteral(_) | Expression::TemplateLiteral(_) => true,
        // `String(x)` — only while `String` is the global; a method call proves
        // nothing about an untyped receiver (see JS `ssrProvablyString`).
        Expression::CallExpression(call) => match &call.callee {
            Expression::Identifier(id) if id.name.as_str() == "String" => {
                *ctx.string_global_intact.get_or_init(|| global_intact(ctx.source, "String"))
            }
            _ => false,
        },
        Expression::BinaryExpression(b) if b.operator == BinaryOperator::Addition => {
            ssr_provably_string(&b.left, ctx) || ssr_provably_string(&b.right, ctx)
        }
        Expression::ConditionalExpression(c) => {
            ssr_provably_string(&c.consequent, ctx) && ssr_provably_string(&c.alternate, ctx)
        }
        _ => false,
    }
}

/// The expression provably evaluates to a string OR number (never null/bool).
/// Mirrors JS `ssrProvablyNonNullNonBoolean`.
fn ssr_provably_non_null_non_boolean(node: &Expression, ctx: &Ctx) -> bool {
    let node = unwrap_type_layers(node);
    if ssr_provably_string(node, ctx) {
        return true;
    }
    match node {
        Expression::NumericLiteral(_) => true,
        Expression::CallExpression(call) => {
            matches!(&call.callee, Expression::Identifier(id) if id.name.as_str() == "Number")
                && *ctx.number_global_intact.get_or_init(|| global_intact(ctx.source, "Number"))
        }
        Expression::BinaryExpression(b) if b.operator == BinaryOperator::Addition => {
            ssr_provably_non_null_non_boolean(&b.left, ctx)
                && ssr_provably_non_null_non_boolean(&b.right, ctx)
        }
        Expression::ConditionalExpression(c) => {
            ssr_provably_non_null_non_boolean(&c.consequent, ctx)
                && ssr_provably_non_null_non_boolean(&c.alternate, ctx)
        }
        _ => false,
    }
}

/// The URL value provably starts with a safe char (so `isUnsafeUrl` is always
/// false → the guard branch is dead). Mirrors JS `ssrProvablySafeUrl`.
fn ssr_provably_safe_url(node: &Expression) -> bool {
    let node = unwrap_type_layers(node);
    match node {
        Expression::StringLiteral(s) => {
            let v = js_text(s.value);
            v.chars()
                .next()
                .map_or(false, |c| ssr_url_char_safe(c as u32))
        }
        Expression::TemplateLiteral(t) => {
            let raw = t.quasis.first().map_or(std::borrow::Cow::Borrowed(""), |q| {
                q.value
                    .cooked
                    .as_ref()
                    .map_or(std::borrow::Cow::Borrowed(q.value.raw.as_str()), |a| js_text(*a))
            });
            raw.chars()
                .next()
                .map_or(false, |c| ssr_url_char_safe(c as u32))
        }
        Expression::BinaryExpression(b) if b.operator == BinaryOperator::Addition => {
            ssr_provably_safe_url(&b.left)
        }
        Expression::ConditionalExpression(c) => {
            ssr_provably_safe_url(&c.consequent) && ssr_provably_safe_url(&c.alternate)
        }
        _ => false,
    }
}

/// false / null / undefined attr value → omit (compile-time). Mirrors the JS
/// omit branch in `ssrSerializeAttr`.
fn is_false_null_undefined(expr: &Expression) -> bool {
    match expr {
        Expression::BooleanLiteral(b) => !b.value,
        Expression::NullLiteral(_) => true,
        Expression::Identifier(id) => id.name.as_str() == "undefined",
        _ => false,
    }
}

/// Emit a text/expression child as `_esc(expr)` — a CHILD hole also carries
/// the baked namespace path; an attribute-value hole (`child == false`) does
/// not. Mirrors JS `emitEscHole`.
fn emit_esc_hole(buf: &mut SsrBuf, expr_text: String, child: bool, ctx: &mut Ctx) {
    let ns = if child { ssr_ns_arg(&ctx.ssr_ns_path) } else { String::new() };
    buf.emit_hole(format!("_esc({}{})", expr_text, ns));
    ctx.needs_esc_import = true;
}

/// `, "<path>"` for a child hole under baked foreign-namespace tags, else "".
/// Mirrors JS `ssrNsArg`.
fn ssr_ns_arg(path: &str) -> String {
    if path.is_empty() {
        String::new()
    } else {
        format!(", \"{}\"", path)
    }
}

/// The `ssr_ns_path` code for a namespace-changing tag (ASCII
/// case-insensitive, as the tokenizer is). Mirrors JS `ssrNsCode`.
fn ssr_ns_code(tag: &str) -> &'static str {
    if tag.eq_ignore_ascii_case("svg") {
        "s"
    } else if tag.eq_ignore_ascii_case("math") {
        "m"
    } else if tag.eq_ignore_ascii_case("foreignobject") {
        "f"
    } else if ["mi", "mn", "mo", "ms", "mtext"].iter().any(|t| tag.eq_ignore_ascii_case(t)) {
        "i"
    } else if tag.eq_ignore_ascii_case("desc") {
        "d"
    } else if tag.eq_ignore_ascii_case("title") || tag.eq_ignore_ascii_case("textarea") {
        "t"
    } else {
        ""
    }
}

/// Emit a SOLE expression child as `_escSole(expr)` — `_esc` minus the accessor
/// range markers, matching `renderElement`'s sole-child elision. Mirrors JS
/// `emitEscSoleHole`.
fn emit_esc_sole_hole(buf: &mut SsrBuf, expr_text: String, ctx: &mut Ctx) {
    buf.emit_hole(format!("_escSole({}{})", expr_text, ssr_ns_arg(&ctx.ssr_ns_path)));
    ctx.needs_esc_sole_import = true;
}

/// The element's ONE meaningful child index, or None. "Meaningful" is exactly
/// what the h() emission keeps: whitespace-only JSXText and empty `{}` /
/// `{/* … */}` containers are dropped. Mirrors JS `ssrSoleChild`.
fn ssr_sole_child(el: &JSXElement) -> Option<usize> {
    let mut only: Option<usize> = None;
    for (i, c) in el.children.iter().enumerate() {
        match c {
            JSXChild::Text(t) => {
                if clean_jsx_text(t.value.as_str()).is_empty() {
                    continue;
                }
            }
            JSXChild::ExpressionContainer(c) => {
                if matches!(c.expression, JSXExpression::EmptyExpression(_)) {
                    continue;
                }
            }
            _ => {}
        }
        if only.is_some() {
            return None;
        }
        only = Some(i);
    }
    only
}

/// Emit a dynamic attribute — generic → `_ssrAttrGen`, URL → `_ssrAttrUrl`,
/// everything else → `_ssrAttr`. Mirrors JS `emitSsrAttr`.
fn emit_ssr_attr(buf: &mut SsrBuf, tag: &str, name: &str, value_text: String, ctx: &mut Ctx) {
    // All three attr helpers are declared `: string`, so a fused concat may
    // interpolate them unguarded — `true` mirrors the JS backend's
    // `ssrEmitHole(buf, text, /* provablyString */ true)`.
    if ssr_attr_is_generic(name) {
        buf.emit_hole_kind(
            format!("_ssrAttrGen({}, {})", escape_js_string(name), value_text),
            true,
        );
        ctx.needs_ssr_attr_gen_import = true;
    } else if ssr_is_url_attr(name) {
        buf.emit_hole_kind(
            format!(
                "_ssrAttrUrl({}, {}, {})",
                escape_js_string(tag),
                escape_js_string(name),
                value_text
            ),
            true,
        );
        ctx.needs_ssr_attr_url_import = true;
    } else {
        buf.emit_hole_kind(
            format!(
                "_ssrAttr({}, {}, {})",
                escape_js_string(tag),
                escape_js_string(name),
                value_text
            ),
            true,
        );
        ctx.needs_ssr_attr_import = true;
    }
}

/// Bake a proven-non-null(-safe-for-url) dynamic attr as ` name="` + `_esc(v)`
/// + `"`. Returns false when not provable. Mirrors JS `ssrTryBakeDynamicAttr`.
fn ssr_try_bake_dynamic_attr(
    buf: &mut SsrBuf,
    name: &str,
    value_text: &str,
    expr: &Expression,
    ctx: &mut Ctx,
) -> bool {
    let generic = ssr_attr_is_generic(name);
    let url = !generic && ssr_is_url_attr(name);
    if !generic && !url {
        return false;
    }
    if !ssr_provably_non_null_non_boolean(expr, ctx) {
        return false;
    }
    if url && !ssr_provably_safe_url(expr) {
        return false;
    }
    buf.emit_static(&format!(" {}=\"", name));
    emit_esc_hole(buf, value_text.to_string(), false, ctx);
    buf.emit_static("\"");
    true
}

/// Bake a static string-valued attribute, mirroring `renderPropValue`.
/// Mirrors JS `ssrBakeStringAttr`. Returns false (bail) only for an unsafe
/// URL literal.
fn ssr_bake_string_attr(buf: &mut SsrBuf, name: &str, value: &str) -> bool {
    match ssr_bake_string_attr_text(name, value) {
        None => false,
        Some(text) => {
            if !text.is_empty() {
                buf.emit_static(&text);
            }
            true
        }
    }
}

/// The baked text of a static string attribute (` name="…"`), `""` when the
/// runtime would omit it, or `None` when it cannot be baked. Mirrors JS
/// `ssrBakeStringAttrText`.
fn ssr_bake_string_attr_text(name: &str, value: &str) -> Option<String> {
    if name == "class" {
        // Empty string EMITS class="" (CSR parity — mirrors JS ssrBakeStringAttr
        // + runtime-server renderPropValue).
        return Some(format!(" class=\"{}\"", escape_html_ssr(value)));
    }
    if name == "style" {
        if value.is_empty() {
            return Some(String::new());
        }
        return Some(format!(" style=\"{}\"", escape_html_ssr(value)));
    }
    if literal_needs_guard(name, value) {
        return None;
    }
    Some(format!(" {}=\"{}\"", name, escape_html_ssr(value)))
}

/// The value of a string literal (through type layers), else `None`. Mirrors
/// JS `ssrStaticStringValue`.
fn ssr_static_string_value(expr: &Expression) -> Option<String> {
    if let Expression::StringLiteral(s) = unwrap_type_layers(expr) {
        return Some(js_text(s.value).into_owned());
    }
    None
}

/// Serialize one attribute. Returns false to BAIL the whole element. Mirrors JS
/// `ssrSerializeAttr` (including its per-serialize import-flag side effects).
fn ssr_serialize_attr(
    buf: &mut SsrBuf,
    item: &JSXAttributeItem,
    tag: &str,
    ctx: &mut Ctx,
) -> bool {
    let attr = match item {
        JSXAttributeItem::Attribute(a) => a,
        JSXAttributeItem::SpreadAttribute(_) => return false, // spread → bail
    };
    let name_owned = jsx_attr_name(&attr.name);
    let name: &str = &name_owned;
    if name.is_empty() {
        return false;
    }
    // renderPropSkipped: key/ref/on* render NOTHING server-side — safe to omit.
    if name == "key" || name == "ref" {
        return true;
    }
    if is_event_handler(name) {
        return true;
    }
    // Lowercase handler names — the same rule the runtime has. Mirrors JS
    // `SSR_HANDLER_NAME_RE`.
    if is_handler_name(name) {
        return true;
    }
    // children / innerHTML / dangerouslySetInnerHTML / textContent / innerText are
    // INNER CONTENT, not attrs → bail (the h() path renders the content).
    if name == "children"
        || name == "innerHTML"
        || name == "dangerouslySetInnerHTML"
        || name == "textContent"
        || name == "innerText"
    {
        return false;
    }
    // `<textarea value>` is the other half of the PZ-09 concern that bails
    // `select`/`option` in `ssr_serialize_element`: <textarea> has NO `value`
    // CONTENT attribute — the value IS the element's text content, which
    // `renderProp` skips and `contentFromProps` emits as the child. Serializing it
    // here produced a dead `value="…"` attribute AND an EMPTY textarea, so
    // every server-rendered prefilled textarea came back blank (the exact bug
    // the h() path's skip fixed) plus a hydration mismatch. The fast path
    // cannot move an attribute into child position mid-stream — and the lean
    // `_ssrAttrGen` is not even given the tag — so bail to the h() path, which
    // already handles it. Mirrors JS `ssrSerializeAttr`.
    if tag == "textarea" && name == "value" {
        return false;
    }
    // `<textarea defaultValue>`: the default IS the text content. Mirrors JS.
    if tag == "textarea" && name == "defaultValue" {
        return false;
    }
    // Property-only props have no content attribute; `renderProp` drops them.
    // The lowercase ones would otherwise be baked as an attribute. Mirrors JS.
    if name == "indeterminate" || name == "volume" {
        return true;
    }
    let is_word = is_word_attr(name);
    let has_upper = name.bytes().any(|b| b.is_ascii_uppercase());

    match &attr.value {
        // No value: `<x disabled>` → props.x = true.
        None => {
            if has_upper {
                emit_ssr_attr(buf, tag, name, "true".to_string(), ctx);
            } else if is_word {
                buf.emit_static(&format!(" {}=\"true\"", name));
            } else {
                buf.emit_static(&format!(" {}", name));
            }
            true
        }
        // Raw JSX string-literal value (`title="…"`). Entity-safety bail.
        Some(JSXAttributeValue::StringLiteral(s)) => {
            let v = js_text(s.value);
            let v = v.as_ref();
            if v.contains('&') {
                return false;
            }
            if !has_upper && ssr_bake_string_attr(buf, name, v) {
                return true;
            }
            emit_ssr_attr(buf, tag, name, escape_js_string(v), ctx);
            true
        }
        // Expression container.
        Some(JSXAttributeValue::ExpressionContainer(c)) => {
            let raw = match jsx_expr_as_expression(&c.expression) {
                Some(e) => e,
                None => return false, // empty / non-expression → bail
            };
            let expr = unwrap_type_layers(raw);
            // `false` is a word on `aria-*`, `draggable`, … (`booleanAttr` in
            // core), not the absence of the attribute. Mirrors JS.
            if is_word && matches!(expr, Expression::BooleanLiteral(b) if !b.value) {
                if has_upper {
                    emit_ssr_attr(buf, tag, name, "false".to_string(), ctx);
                } else {
                    buf.emit_static(&format!(" {}=\"false\"", name));
                }
                return true;
            }
            // false / null / undefined → omit.
            if is_false_null_undefined(expr) {
                return true;
            }
            // Provable static literals bake (lowercase-safe); else fall to helper.
            if !has_upper {
                match expr {
                    Expression::StringLiteral(s) => {
                        if ssr_bake_string_attr(buf, name, &js_text(s.value)) {
                            return true;
                        }
                    }
                    Expression::NumericLiteral(n) => {
                        if name != "class" && name != "style" && !ssr_is_url_attr(name) {
                            buf.emit_static(&format!(" {}=\"{}\"", name, n.value));
                            return true;
                        }
                    }
                    Expression::BooleanLiteral(b) if b.value => {
                        if is_word {
                            buf.emit_static(&format!(" {}=\"true\"", name));
                        } else {
                            buf.emit_static(&format!(" {}", name));
                        }
                        return true;
                    }
                    _ => {}
                }
            }
            // A conditional between two string literals: bake both renderings and
            // let the test pick one. Mirrors the JS twin.
            if !has_upper {
                if let Expression::ConditionalExpression(c) = expr {
                    if let (Some(a), Some(b)) =
                        (ssr_static_string_value(&c.consequent), ssr_static_string_value(&c.alternate))
                    {
                        if let (Some(ta), Some(tb)) =
                            (ssr_bake_string_attr_text(name, &a), ssr_bake_string_attr_text(name, &b))
                        {
                            let test = slice_expr(&c.test, ctx);
                            buf.emit_hole_kind(
                                format!("({} ? {} : {})", test, json_string(&ta), json_string(&tb)),
                                true,
                            );
                            return true;
                        }
                    }
                }
            }
            // DYNAMIC value.
            let value_text = slice_expr(expr, ctx);
            if ssr_try_bake_dynamic_attr(buf, name, &value_text, expr, ctx) {
                return true;
            }
            emit_ssr_attr(buf, tag, name, value_text, ctx);
            true
        }
        // JSXElement / JSXFragment value → bail.
        _ => false,
    }
}

/// `.map(item => <eligibleEl>)` fast path (recursed mode only). Mirrors JS
/// `ssrTryMap`. Returns false to fall back to the general wrapped-hole path.
fn ssr_try_map(buf: &mut SsrBuf, expr: &Expression, sole: bool, walked: bool, ctx: &mut Ctx) -> bool {
    let call = match expr {
        Expression::CallExpression(c) => c,
        _ => return false,
    };
    let member = match &call.callee {
        Expression::StaticMemberExpression(m) => m,
        _ => return false,
    };
    if member.property.name.as_str() != "map" {
        return false;
    }
    if call.arguments.len() != 1 {
        return false;
    }
    let cb = match call.arguments.first().and_then(|a| a.as_expression()) {
        // The row is written again without its head: an `async` callback keeps its source.
        Some(Expression::ArrowFunctionExpression(a)) if !a.r#async => a,
        _ => return false,
    };
    // Only concise arrows (block body → bail): `get_expression()` is Some.
    let Some(body_expr) = cb.get_expression() else {
        return false;
    };
    let body = unwrap_type_layers(body_expr);
    let body_el = match body {
        Expression::JSXElement(el) => el,
        _ => return false,
    };
    // A self-closing item body is eligible (`items.map(i => <img src={i.src}/>)`
    // is an image gallery). Mirrors the JS backend.
    // A WALKED `.map` (`client_walks_hole`) builds its item with recursed child
    // semantics and a plain-string return (a `<For>` row's `ForItem` mode),
    // under the client-template reset `ssr_try_for_keyed` does; an unwalked
    // one keeps `MapItem`. Mirrors the JS backend.
    let item_mode = if walked { SsrMode::ForItem } else { SsrMode::MapItem };
    let outer_client = ctx.ssr_client;
    let outer_owner = ctx.ssr_owner;
    if walked {
        ctx.ssr_client = SSR_CLIENT_NONE;
        ctx.ssr_owner = None;
    }
    let built = in_callback_scope(cb, ctx, |ctx| build_ssr_buf(body_el, item_mode, ctx));
    ctx.ssr_client = outer_client;
    ctx.ssr_owner = outer_owner;
    let item_buf = match built {
        Some(s) => s,
        None => return false,
    };
    if item_buf.defer_jsx {
        buf.defer_jsx = true;
    }
    let recv = slice_expr(&member.object, ctx);
    // Param text: flat ESTree param list start..end (items, then rest).
    let items = &cb.params.items;
    let first_start = items
        .first()
        .map(|p| p.span().start)
        .or_else(|| cb.params.rest.as_ref().map(|r| r.span().start));
    let last_end = cb
        .params
        .rest
        .as_ref()
        .map(|r| r.span().end)
        .or_else(|| items.last().map(|p| p.span().end));
    let param_text = match (first_start, last_end) {
        (Some(s), Some(e)) => ctx.source[s as usize..e as usize].to_string(),
        _ => String::new(),
    };
    // The compiler re-emits this whole `.map` call, so it owns the item arrow's
    // body — fuse it exactly like a `<For>` row. Mirrors the JS backend.
    let item_body = build_ssr_for_item_body(&item_buf, &param_text, ctx)
        .unwrap_or_else(|| ssr_call_text(&item_buf, item_mode, ctx));
    // A SOLE `.map` child needs no markers — the element's tag boundary is the
    // extent (h() wraps the call, so `renderElement` elides it there too).
    if !sole {
        buf.emit_static("<!--$-->");
    }
    buf.emit_hole(format!(
        "_ssrChildren({}.map(({}) => {}))",
        recv, param_text, item_body
    ));
    if !sole {
        buf.emit_static("<!--/$-->");
    }
    ctx.needs_ssr_children_import = true;
    true
}

/// Serialize one expression child. Returns false to bail. Mirrors JS
/// `ssrSerializeExprChild`.
/// SSR: lower an eligible DOM `JSXElement` to its `_ssr(...)` string form (the
/// same text a top-level element produces), or `None` when it cannot be a
/// self-contained string. A component/preserved child needs `_ssrDeferred`
/// range-bracketing (fixed source ranges edited in place), which an element
/// sitting inside a hole has no range for — those keep the VNode path.
/// Byte-identity is the `try_ssr_template_emit` invariant `_ssr(el) ==
/// renderNode(<el>)`. Mirrors JS `ssrLowerElementText`.
fn ssr_lower_element_text(el: &JSXElement, ctx: &mut Ctx) -> Option<String> {
    let eb = build_ssr_buf(el, SsrMode::Recursed, ctx)?;
    if eb.hole_src.iter().any(|h| h.is_some()) {
        return None;
    }
    // Generated text that still builds JSX must render at the h() position,
    // which only a whole-call `_ssrDeferred` gives. Mirrors JS.
    if eb.defer_jsx {
        return None;
    }
    ctx.needs_ssr_import = true;
    Some(ssr_call_text(&eb, SsrMode::Recursed, ctx))
}

/// SSR: lower the eligible DOM-element operand(s) of a conditional expression
/// child — `cond && <el>`, `cond ? <el> : <el|null>`, or a bare `{<el>}` — to
/// `_ssr(...)` so the TAKEN branch builds a string instead of allocating a
/// VNode and walking `renderNode`. Returns the reconstructed expression source,
/// or `None` when nothing lowered (caller keeps the `slice_expr` path).
///
/// Byte-identity across EVERY value: the `&&` / `?:` short-circuit is untouched
/// (only an element OPERAND's value changes VNode -> RawHtml), each lowered
/// element satisfies `_ssr(el) == renderNode(<el>)`, and the runtime `_esc` /
/// `_escSole` route a RawHtml through `renderNode` exactly as a VNode (a falsy
/// left operand is returned verbatim by both). The caller's `sole` /
/// `should_wrap` marker decision reads the ORIGINAL `expr`, so it is unchanged.
/// Conditions are EXACT (mirroring `ssr_try_map`): a non-element operand keeps
/// its slice, and an all-unlowerable expression returns `None` so the emit is
/// byte-for-byte the pre-existing VNode path. Mirrors JS `ssrLowerNestedElements`.
fn ssr_lower_nested_elements(expr: &Expression, ctx: &mut Ctx) -> Option<String> {
    ctx.ssr_lower_residual_jsx = false;
    match expr {
        Expression::JSXElement(el) => {
            let whole = ssr_lower_element_text(el, ctx);
            ctx.ssr_lower_residual_jsx = false;
            whole
        }
        Expression::LogicalExpression(l) if l.operator == LogicalOperator::And => {
            match unwrap_type_layers(&l.right) {
                Expression::JSXElement(el) => {
                    let lowered = ssr_lower_element_text(el, ctx)?;
                    ctx.ssr_lower_residual_jsx = contains_jsx_in_expr(&l.left);
                    Some(format!("{} && {}", slice_expr(&l.left, ctx), lowered))
                }
                _ => None,
            }
        }
        Expression::ConditionalExpression(c) => {
            let lowered_cons = match unwrap_type_layers(&c.consequent) {
                Expression::JSXElement(el) => ssr_lower_element_text(el, ctx),
                _ => None,
            };
            let lowered_alt = match unwrap_type_layers(&c.alternate) {
                Expression::JSXElement(el) => ssr_lower_element_text(el, ctx),
                _ => None,
            };
            if lowered_cons.is_none() && lowered_alt.is_none() {
                return None;
            }
            // An arm left as source (`cond ? <div/> : <Comp/>`) still builds JSX.
            ctx.ssr_lower_residual_jsx = contains_jsx_in_expr(&c.test)
                || (lowered_cons.is_none() && contains_jsx_in_expr(&c.consequent))
                || (lowered_alt.is_none() && contains_jsx_in_expr(&c.alternate));
            let cons_text = lowered_cons.unwrap_or_else(|| slice_expr(&c.consequent, ctx));
            let alt_text = lowered_alt.unwrap_or_else(|| slice_expr(&c.alternate, ctx));
            Some(format!(
                "{} ? {} : {}",
                slice_expr(&c.test, ctx),
                cons_text,
                alt_text
            ))
        }
        _ => None,
    }
}

/// A JS identifier — mirrors jsx.ts `IDENT_RE` (`^[A-Za-z_$][\w$]*$`).
fn is_ident_text(s: &str) -> bool {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' || c == '$' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
}

/// TEXT FUSION — mirrors jsx.ts `fuseTextChildren` byte-for-byte (the
/// rationale lives there). An element whose children are ONLY text and
/// text-position expressions lowers to ONE accessor child
/// `() => _fuse("Hello ", name(), "!")`, the sole-child shape every emit path
/// renders and hydrates without range markers. Scope is EXACT: JSXText and
/// expression containers only; no element/fragment/component/spread child; no
/// `_mountSlot` shape (a `children` read, an element-valued const, an in-file
/// JSX helper call, inline JSX); at least two parts after literal folding and
/// at least one reactive one. DOM elements only.
/// `allow_static` (template path only) also fuses an all-static mix — see the
/// JS twin's `allowStatic` for the measured reason. Mirrors JS.
/// `take` gets each PLAIN part, which is handed to the accessor (JS `take`).
fn fuse_text_children(
    el: &JSXElement,
    ctx: &mut Ctx,
    allow_static: bool,
    take: &mut dyn FnMut(String, &Expression, &mut Ctx) -> String,
) -> Option<String> {
    fuse_text_children_impl(el, ctx, allow_static, false, take)
}

/// Whether the client fuses this element's children (static mixes included):
/// no lens span and no import. Mirrors JS `fuseTextChildren(el, true, true)`.
fn fuse_text_children_probe(el: &JSXElement, ctx: &mut Ctx) -> bool {
    fuse_text_children_impl(el, ctx, true, true, &mut |text, _, _| text).is_some()
}

fn fuse_text_children_impl(
    el: &JSXElement,
    ctx: &mut Ctx,
    allow_static: bool,
    probe: bool,
    take: &mut dyn FnMut(String, &Expression, &mut Ctx) -> String,
) -> Option<String> {
    if el.children.len() < 2 {
        return None;
    }
    enum Part<'e, 'a> {
        Lit(String),
        Live(String),
        Plain(String, &'e Expression<'a>),
    }
    let mut parts: Vec<Part> = Vec::new();
    let mut spans: Vec<(u32, u32, bool)> = Vec::new();
    let mut any_reactive = false;
    fn push_lit(parts: &mut Vec<Part>, t: &str) {
        if t.is_empty() {
            return;
        }
        if let Some(Part::Lit(prev)) = parts.last_mut() {
            prev.push_str(t);
        } else {
            parts.push(Part::Lit(t.to_string()));
        }
    }
    for c in &el.children {
        match c {
            JSXChild::Text(t) => {
                let cleaned = clean_jsx_text(t.value.as_str());
                // Mirror of the JS twin: JSXText is HTML source, and fusion
                // moves it into a JS string literal assigned to `Text.data`,
                // which decodes nothing. Bail so the shape falls back to the
                // pre-fusion path. See the JS comment for the full reasoning.
                if cleaned.contains('&') {
                    return None;
                }
                push_lit(&mut parts, &cleaned);
            }
            JSXChild::ExpressionContainer(container) => {
                let raw = match jsx_expr_as_expression(&container.expression) {
                    Some(e) => e,
                    None => continue,
                };
                let u = unwrap_type_layers(raw);
                if let Some(lit) = literal_child_text(u) {
                    push_lit(&mut parts, &lit);
                    continue;
                }
                // `_fuse` runs inside an accessor: an awaited part keeps its
                // own child. Mirrors JS `fuseTextChildren`.
                if contains_suspension(u, ctx) {
                    return None;
                }
                let (text, reactive) = match u {
                    Expression::ArrowFunctionExpression(arrow) => match arrow.get_expression() {
                        Some(body) => (slice_expr(body, ctx), true),
                        None => (format!("({})()", slice_expr(u, ctx)), true),
                    },
                    Expression::FunctionExpression(_) => (format!("({})()", slice_expr(u, ctx)), true),
                    _ => {
                        let t = slice_expr(u, ctx);
                        let r = is_dynamic(u, ctx);
                        (t, r)
                    }
                };
                // The `_mountSlot` shapes of `process_one_child`, verbatim.
                if is_children_expression(u, &text) {
                    return None;
                }
                if matches!(u, Expression::Identifier(id) if ctx.element_vars.contains(id.name.as_str())) {
                    return None;
                }
                if !reactive && is_ident_text(&text) && ctx.element_vars.contains(&text) {
                    return None;
                }
                if is_jsx_helper_call(u, ctx) {
                    return None;
                }
                if contains_jsx_in_expr(u) {
                    return None;
                }
                let sp = u.span();
                parts.push(if reactive { Part::Live(text) } else { Part::Plain(text, u) });
                spans.push((sp.start, sp.end, reactive));
                if reactive {
                    any_reactive = true;
                }
            }
            _ => return None,
        }
    }
    if (!any_reactive && !allow_static) || parts.len() < 2 {
        return None;
    }
    if probe {
        return Some(String::new());
    }
    for (start, end, reactive) in spans {
        if reactive {
            ctx.lens(
                start,
                end,
                "reactive",
                "live — this text re-renders whenever its signals change".to_string(),
            );
        } else {
            ctx.lens(
                start,
                end,
                "static-text",
                "baked once into the DOM — never re-renders (no signal read here)".to_string(),
            );
        }
    }
    ctx.needs_fuse_import = true;
    let rendered: Vec<String> = parts
        .into_iter()
        .map(|p| match p {
            Part::Lit(t) => ssr_static_lit(&t),
            Part::Live(t) => t,
            Part::Plain(t, expr) => take(t, expr, ctx),
        })
        .collect();
    Some(format!("_fuse({})", rendered.join(", ")))
}

/// `text` with every marked value replaced by `value(n)`.
fn replace_values(text: &str, value: impl Fn(usize) -> String) -> String {
    text.split(VALUE_SENTINEL)
        .enumerate()
        .map(|(i, part)| {
            if i % 2 == 0 {
                part.to_string()
            } else {
                part.parse::<usize>().map(&value).unwrap_or_default()
            }
        })
        .collect()
}

/// A PRESERVED expression hole (see `ssr_serialize_expr_child`), bracketed like
/// the generated one. Mirrors jsx.ts `ssrEmitPreservedExprHole`.
fn ssr_emit_preserved_expr_hole(
    buf: &mut SsrBuf,
    expr: &Expression,
    sole: bool,
    marks: bool,
    inner: u8,
    ctx: &mut Ctx,
) {
    let sp = expr.span();
    let is_sequence = matches!(expr, Expression::SequenceExpression(_));
    let ns = ctx.ssr_ns_path.clone();
    if sole {
        ctx.needs_esc_sole_import = true;
        buf.emit_source_hole_wrapped(
            sp.start,
            sp.end,
            "_escSole(",
            ")",
            true,
            ns,
            inner,
            is_sequence,
        );
    } else if marks {
        ctx.needs_esc_sole_import = true;
        buf.emit_static("<!--$-->");
        buf.emit_source_hole_wrapped(
            sp.start,
            sp.end,
            "_escSole(",
            ")",
            true,
            ns,
            inner,
            is_sequence,
        );
        buf.emit_static("<!--/$-->");
    } else {
        let wrapped = should_wrap(expr, ctx);
        ctx.needs_esc_import = true;
        if wrapped {
            buf.emit_static("<!--$-->");
        }
        buf.emit_source_hole_wrapped(
            sp.start,
            sp.end,
            "_esc(",
            ")",
            true,
            ns,
            inner,
            is_sequence,
        );
        if wrapped {
            buf.emit_static("<!--/$-->");
        }
    }
}

fn ssr_serialize_expr_child(
    buf: &mut SsrBuf,
    container: &JSXExpressionContainer,
    mode: SsrMode,
    sole: bool,
    ctx: &mut Ctx,
) -> bool {
    let raw = match &container.expression {
        JSXExpression::EmptyExpression(_) => return true, // {} / {/* */} → nothing
        _ => match jsx_expr_as_expression(&container.expression) {
            Some(e) => e,
            None => return true,
        },
    };
    let expr = unwrap_type_layers(raw);
    // mapitem mode: every expression child is a PLAIN VALUE child → no markers
    // baked. The SOLE rule still applies: the value can BE a function at
    // runtime (`{r.render}`), and h() elides that accessor's markers because it
    // is the item element's only child — so `_esc` would diverge.
    if mode == SsrMode::MapItem {
        if contains_jsx_in_expr(expr) {
            buf.defer_jsx = true;
        }
        let t = slice_expr(expr, ctx);
        if sole {
            emit_esc_sole_hole(buf, t, ctx);
        } else {
            emit_esc_hole(buf, t, true, ctx);
        }
        return true;
    }
    // A client `<!>` placeholder whose value is not an accessor: bracket it
    // (see `ssr_enter_element`). Byte-identical to the h() path's `_slot(x)`.
    let marks = ssr_slot_needs_markers(container, expr, ctx);
    // What the client does with JSX inside this expression: an accessor child
    // is sliced, so it is not walked (RAW); anything else is walked as on the
    // h() path.
    let inner = if ctx.ssr_client == SSR_CLIENT_NONE && !should_wrap(expr, ctx) {
        SSR_CLIENT_NONE
    } else {
        SSR_CLIENT_RAW
    };
    // A client-templated element PRESERVES an expression child that builds JSX
    // and walks it (`client_walks_hole`), so its JSX compiles like the h()
    // path's: a `.map` item takes a `<For>` row's semantics, and anything else
    // lowers or is kept as a range and walked under no template. Mirrors
    // jsx.ts `ssrSerializeExprChild`.
    if ctx.ssr_client == SSR_CLIENT_IN && client_walks_hole(container, ctx) {
        if ssr_try_map(buf, expr, sole, true, ctx) {
            return true;
        }
        // The walked JSX lowered to strings with nothing left as source: the
        // lowering an h()-path child the walk visits gets. Mirrors JS.
        let outer_client = ctx.ssr_client;
        let outer_owner = ctx.ssr_owner;
        ctx.ssr_client = SSR_CLIENT_NONE;
        ctx.ssr_owner = None;
        let lowered = ssr_lower_nested_elements(expr, ctx);
        ctx.ssr_client = outer_client;
        ctx.ssr_owner = outer_owner;
        if let Some(text) = lowered {
            if !ctx.ssr_lower_residual_jsx {
                ssr_emit_expr_hole(buf, text, expr, sole, marks, ctx);
                return true;
            }
        }
        // Generated item bodies have nowhere to keep a range, and a preserved
        // hole's own templates are built when this call's arguments evaluate —
        // before `_esc(…, ns)` enters a baked foreign namespace — so under one
        // they would escape for HTML. Bail in both cases; the h() walk keeps
        // the range and evaluates the hole inside the element's render.
        // Mirrors JS.
        if mode != SsrMode::Recursed || !ctx.ssr_ns_path.is_empty() {
            return false;
        }
        ssr_emit_preserved_expr_hole(buf, expr, sole, marks, SSR_CLIENT_NONE, ctx);
        return true;
    }
    // recursed mode: matches handleJsxExpression's wrap decision.
    if ssr_try_map(buf, expr, sole, false, ctx) {
        return true;
    }
    // Lower an eligible DOM element nested in a conditional (`cond && <el>`,
    // `cond ? <el> : …`) so the taken branch builds a string, not a VNode. The
    // reconstructed text is byte-identical through `_esc`/`_escSole` (see
    // `ssr_lower_nested_elements`); `None` keeps the pre-existing slice path.
    let outer_client = ctx.ssr_client;
    let outer_owner = ctx.ssr_owner;
    ctx.ssr_client = inner;
    ctx.ssr_owner = None;
    let lowered = ssr_lower_nested_elements(expr, ctx);
    ctx.ssr_client = outer_client;
    ctx.ssr_owner = outer_owner;
    if lowered.is_none() && contains_jsx_in_expr(expr) {
        // JSX the two lowerings above could not turn into a string (a `.map`
        // item holding a component, a component ternary arm). When the
        // expression needs no rewrite of its own, PRESERVE it — `_esc(` /
        // `_escSole(` around the untouched range — and re-walk it so its nested
        // roots template exactly as on the client. Recursed mode only. Mirrors
        // JS `ssrSerializeExprChild`.
        let sp = expr.span();
        if mode == SsrMode::Recursed
            && slice_expr(expr, ctx) == ctx.source[sp.start as usize..sp.end as usize]
        {
            ssr_emit_preserved_expr_hole(buf, expr, sole, marks, inner, ctx);
            return true;
        }
        // Kept as generated text: the hole renders the VNodes it builds as soon
        // as it is evaluated, so the call must be deferred (see `DeferredHtml`).
        buf.defer_jsx = true;
    } else if lowered.is_some() && ctx.ssr_lower_residual_jsx {
        buf.defer_jsx = true;
    }
    let expr_text = lowered.unwrap_or_else(|| slice_expr(expr, ctx));
    ssr_emit_expr_hole(buf, expr_text, expr, sole, marks, ctx);
    true
}

/// A GENERATED expression hole and the range markers its position takes.
/// Mirrors jsx.ts `ssrEmitExprHole`.
fn ssr_emit_expr_hole(
    buf: &mut SsrBuf,
    expr_text: String,
    expr: &Expression,
    sole: bool,
    marks: bool,
    ctx: &mut Ctx,
) {
    // SOLE child of this element → no markers on EITHER side, whatever the
    // expression's static shape; `_escSole` decides from the runtime value kind.
    if sole {
        emit_esc_sole_hole(buf, expr_text, ctx);
        return;
    }
    if should_wrap(expr, ctx) {
        // The h() path wraps a dynamic child in `() => expr` → `<!--$-->…<!--/$-->`
        // markers. Bake the markers + `_esc(expr)`: byte-identical.
        buf.emit_static("<!--$-->");
        emit_esc_hole(buf, expr_text, true, ctx);
        buf.emit_static("<!--/$-->");
    } else if marks {
        // `_escSole` unwraps a function value WITHOUT its own range, so the
        // value renders inside exactly one range whatever it is, as `_slot`'s
        // accessor does on the h() path.
        buf.emit_static("<!--$-->");
        emit_esc_sole_hole(buf, expr_text, ctx);
        buf.emit_static("<!--/$-->");
    } else {
        emit_esc_hole(buf, expr_text, true, ctx);
    }
}

/// Serialize one child (text / element / expression). False = bail. Mirrors JS
/// `ssrSerializeChild`.
/// Fused keyed-`<For>` child fast path (recursed mode). Mirrors JS
/// `ssrTryForKeyed` — a `<For each={E} by={B}>{(p) => <eligible-el>}</For>`
/// child emits ONE `_ssrForKeyed(E, B, (p) => <item _ssr>)` hole instead of
/// bailing the whole parent template. Conditions are EXACT (any other prop,
/// spread, non-arrow / block-bodied child, or ineligible item element →
/// bail to h()). The emitted text must stay byte-equal to the JS backend.
fn ssr_try_for_keyed(buf: &mut SsrBuf, el: &JSXElement, ctx: &mut Ctx) -> bool {
    if jsx_tag_name(el) != "For" {
        return false;
    }
    let mut each_expr: Option<&Expression> = None;
    let mut by_expr: Option<&Expression> = None;
    for attr in &el.opening_element.attributes {
        let a = match attr {
            JSXAttributeItem::Attribute(a) => a,
            JSXAttributeItem::SpreadAttribute(_) => return false,
        };
        let name_owned = jsx_attr_name(&a.name);
        let name: &str = &name_owned;
        let c = match &a.value {
            Some(JSXAttributeValue::ExpressionContainer(c)) => c,
            _ => return false,
        };
        let expr = match jsx_expr_as_expression(&c.expression) {
            Some(e) => unwrap_type_layers(e),
            None => return false,
        };
        match name {
            "each" => each_expr = Some(expr),
            "by" => by_expr = Some(expr),
            _ => return false,
        }
    }
    let (each_expr, by_expr) = match (each_expr, by_expr) {
        (Some(e), Some(b)) => (e, b),
        _ => return false,
    };
    // Exactly one meaningful child: the render-callback expression container.
    let mut holder: Option<&JSXExpressionContainer> = None;
    for child in &el.children {
        match child {
            JSXChild::Text(t) => {
                if !clean_jsx_text(t.value.as_str()).is_empty() {
                    return false;
                }
            }
            JSXChild::ExpressionContainer(c) => {
                if holder.is_some() {
                    return false;
                }
                holder = Some(c);
            }
            _ => return false,
        }
    }
    let holder = match holder {
        Some(h) => h,
        None => return false,
    };
    let cb = match jsx_expr_as_expression(&holder.expression).map(unwrap_type_layers) {
        Some(Expression::ArrowFunctionExpression(a)) if !a.r#async => a, // as in a `.map`
        _ => return false,
    };
    let Some(body_expr) = cb.get_expression() else {
        return false; // block body → bail (concise arrows only)
    };
    let body_el = match unwrap_type_layers(body_expr) {
        Expression::JSXElement(el) => el,
        _ => return false,
    };
    // Self-closing `<For>` item bodies are eligible, same as `.map` above.
    // The client walks a component's render callback unsliced, so the row is a
    // template root of its own when it qualifies. Mirrors JS.
    let outer_client = ctx.ssr_client;
    let outer_owner = ctx.ssr_owner;
    if ctx.ssr_client != SSR_CLIENT_RAW {
        ctx.ssr_client = SSR_CLIENT_NONE;
    }
    ctx.ssr_owner = None;
    let built = in_callback_scope(cb, ctx, |ctx| build_ssr_buf(body_el, SsrMode::ForItem, ctx));
    ctx.ssr_client = outer_client;
    ctx.ssr_owner = outer_owner;
    let item_buf = match built {
        Some(s) => s,
        None => return false,
    };
    if item_buf.defer_jsx {
        buf.defer_jsx = true;
    }
    // Param text: same extraction as ssr_try_map.
    let items = &cb.params.items;
    let first_start = items
        .first()
        .map(|p| p.span().start)
        .or_else(|| cb.params.rest.as_ref().map(|r| r.span().start));
    let last_end = cb
        .params
        .rest
        .as_ref()
        .map(|r| r.span().end)
        .or_else(|| items.last().map(|p| p.span().end));
    let param_text = match (first_start, last_end) {
        (Some(s), Some(e)) => ctx.source[s as usize..e as usize].to_string(),
        _ => String::new(),
    };
    // Prefer the fused concat body (see `build_ssr_for_item_body`); fall back to
    // the plain `_ssrItem` call when it declines. Mirrors the JS backend.
    let item_body = build_ssr_for_item_body(&item_buf, &param_text, ctx)
        .unwrap_or_else(|| ssr_call_text(&item_buf, SsrMode::ForItem, ctx));
    let each_text = slice_expr(each_expr, ctx);
    let by_text = slice_expr(by_expr, ctx);
    buf.emit_hole(format!(
        "_ssrForKeyed({}, {}, ({}) => {})",
        each_text, by_text, param_text, item_body
    ));
    ctx.needs_ssr_for_keyed_import = true;
    true
}

/// Which component children may become preserved holes.
///
/// Conservative on `key`: JSX extracts `key` specially (it is why `<For>` takes
/// `by`), so the two paths could disagree on whether it reaches props.
/// Unverified, therefore bailed rather than guessed. Everything else is safe by
/// construction — the source is preserved verbatim, so the downstream JSX
/// transform lowers it exactly as it would have on the h() path.
/// Mirrors the JS `ssrComponentChildEligible`.
fn ssr_component_child_eligible(el: &JSXElement) -> bool {
    for attr in &el.opening_element.attributes {
        if let JSXAttributeItem::Attribute(a) = attr {
            if jsx_attr_name(&a.name) == "key" {
                return false;
            }
        }
    }
    true
}

fn ssr_serialize_child(
    buf: &mut SsrBuf,
    child: &JSXChild,
    mode: SsrMode,
    sole: bool,
    ctx: &mut Ctx,
) -> bool {
    match child {
        JSXChild::Text(t) => {
            let cleaned = clean_jsx_text(t.value.as_str());
            // Entity-safety bail: a baked `&` risks diverging from the h() decode.
            if cleaned.contains('&') {
                return false;
            }
            if !cleaned.is_empty() {
                buf.emit_static(&escape_html_ssr(&cleaned));
            }
            true
        }
        JSXChild::Element(el) => {
            if mode != SsrMode::MapItem && ssr_try_for_keyed(buf, el, ctx) {
                return true;
            }
            // A COMPONENT child becomes a PRESERVED-SOURCE hole rather than a
            // bail. `_ssrNode` delegates to the same `renderNode` the h() path
            // uses, so the bytes — a sync child's absence of markers, an async
            // child's `<!--$pas-->`/`<!--$pae-->` sentinels — are identical by
            // construction. Recursed (top-level `_ssr`) mode ONLY: the
            // mapitem/foritem bodies are built as generated text, so a
            // preserved range has nowhere to live there. Mirrors the JS backend.
            if mode == SsrMode::Recursed && is_component_element(el) {
                if !ssr_component_child_eligible(el) {
                    return false;
                }
                let client = if ctx.ssr_client == SSR_CLIENT_RAW {
                    SSR_CLIENT_RAW
                } else {
                    SSR_CLIENT_NONE
                };
                buf.emit_source_hole(el, client, ctx);
                ctx.needs_ssr_node_import = true;
                return true;
            }
            ssr_serialize_element(buf, el, mode, ctx)
        }
        JSXChild::ExpressionContainer(c) => ssr_serialize_expr_child(buf, c, mode, sole, ctx),
        // JSXFragment / JSXSpreadChild → bail.
        _ => false,
    }
}

/// Serialize an element (open tag + attrs + children + close). False = bail.
/// Mirrors JS `ssrSerializeElement`.
fn ssr_serialize_element(buf: &mut SsrBuf, el: &JSXElement, mode: SsrMode, ctx: &mut Ctx) -> bool {
    // The same client-template state the h() walk keeps (`ssr_enter_element`).
    // A `.map` item is sliced on the client, so it is never a template.
    let prev_client = ctx.ssr_client;
    let prev_owner = ctx.ssr_owner;
    if mode == SsrMode::MapItem {
        ctx.ssr_client = SSR_CLIENT_RAW;
    }
    ssr_enter_element(el, ctx);
    let ok = ssr_serialize_element_body(buf, el, mode, ctx);
    ctx.ssr_client = prev_client;
    ctx.ssr_owner = prev_owner;
    ok
}

fn ssr_serialize_element_body(
    buf: &mut SsrBuf,
    el: &JSXElement,
    mode: SsrMode,
    ctx: &mut Ctx,
) -> bool {
    let tag = jsx_tag_name(el);
    if tag.is_empty() || !is_lower_case(tag) {
        return false; // component / empty → bail
    }
    // Self-closing is NOT a bail — mirrors JS `ssrSerializeElement`. `<img/>`,
    // `<input/>`, `<br/>` and `<hr/>` are in most real markup and the bail
    // PROPAGATES, so one of them dropped the whole enclosing component onto
    // the slow h() path. Both forms serialize trivially.
    let self_closing = is_self_closing(el);
    let is_void = ssr_is_void_tag(tag);
    // A void tag written with an explicit children list (`<img>x</img>`) is
    // ambiguous — the runtime drops the children. Still bail rather than guess.
    if is_void && !self_closing {
        return false;
    }
    if tag == "select" || tag == "option" {
        return false; // PZ-09 complexity → bail
    }
    // Raw-text content is serialized by the runtime with a raw-text-safe
    // escape, not `escape_html` — bail so the bake can't drift (mirrors JS).
    if is_raw_text_element(tag) && !self_closing {
        return false;
    }
    if is_text_only_element(tag) && !self_closing && !holds_one_text(el, Some(ctx)) {
        return false;
    }
    // Duplicate plain attrs (JSX last-wins) — baking both is parser-first-wins.
    let mut seen: FxHashSet<String> = FxHashSet::default();
    for a in &el.opening_element.attributes {
        if let JSXAttributeItem::Attribute(attr) = a {
            {
                if !seen.insert(jsx_attr_name(&attr.name).into_owned()) {
                    return false;
                }
            }
        }
    }
    // A live prop and its default share ONE content attribute — which wins
    // depends on the live prop's runtime value, so bail to the h() path
    // (mirrors JS `ssrSerializeElement`).
    let both = |a: &str, b: &str| seen.contains(a) && seen.contains(b);
    if (tag == "input" && (both("value", "defaultValue") || both("checked", "defaultChecked")))
        || ((tag == "video" || tag == "audio") && both("muted", "defaultMuted"))
    {
        return false;
    }
    buf.emit_static(&format!("<{}", tag));
    for attr in &el.opening_element.attributes {
        if !ssr_serialize_attr(buf, attr, tag, ctx) {
            return false;
        }
    }
    // Void elements close as ` />` — byte-identical to the runtime's
    // `enqueue(`{open} />`)` in runtime-server renderElement. The space is
    // load-bearing: any other spelling is a hydration-visible divergence.
    if is_void {
        buf.emit_static(" />");
        return true;
    }
    buf.emit_static(">");
    // A self-closing non-void tag (`<div />`) has no children to walk; it still
    // gets its closing tag, matching the h() path's `<div></div>`.
    if !self_closing {
        // Children are parsed in this element's namespace (see `ssr_ns_path`).
        let outer_ns_len = ctx.ssr_ns_path.len();
        ctx.ssr_ns_path.push_str(ssr_ns_code(tag));
        // Text fusion (see `fuse_text_children`): ONE sole accessor child →
        // the `_escSole` shape, no markers on either side. Mirrors JS.
        let fused = fuse_text_children(el, ctx, false, &mut |text, _, _| text);
        let ok = if let Some(fused) = fused {
            emit_esc_sole_hole(buf, fused, ctx);
            true
        } else {
            let sole = ssr_sole_child(el);
            el.children
                .iter()
                .enumerate()
                .all(|(i, child)| ssr_serialize_child(buf, child, mode, sole == Some(i), ctx))
        };
        ctx.ssr_ns_path.truncate(outer_ns_len);
        if !ok {
            return false;
        }
    }
    buf.emit_static(&format!("</{}>", tag));
    true
}

/// Build the `_ssr([...statics], ...holes)` call text, or None to bail. A `.map`
/// ITEM (mapitem mode) uses `_ssrItem`. Mirrors JS `buildSsrCall`.
fn build_ssr_call(el: &JSXElement, mode: SsrMode, ctx: &mut Ctx) -> Option<String> {
    let buf = build_ssr_buf(el, mode, ctx)?;
    Some(ssr_call_text(&buf, mode, ctx))
}

fn build_ssr_buf(el: &JSXElement, mode: SsrMode, ctx: &mut Ctx) -> Option<SsrBuf> {
    let mut buf = SsrBuf::new();
    if !ssr_serialize_element(&mut buf, el, mode, ctx) {
        return None;
    }
    Some(buf)
}

fn ssr_call_text(buf: &SsrBuf, mode: SsrMode, ctx: &mut Ctx) -> String {
    let statics_arr = buf
        .statics
        .iter()
        .map(|s| ssr_static_lit(s))
        .collect::<Vec<_>>()
        .join(", ");
    let holes_arr: String = buf.holes.iter().map(|h| format!(", {}", h)).collect();
    let fn_name = match mode {
        SsrMode::MapItem | SsrMode::ForItem => {
            ctx.needs_ssr_item_import = true;
            "_ssrItem"
        }
        SsrMode::Recursed => "_ssr",
    };
    format!("{}([{}]{})", fn_name, statics_arr, holes_arr)
}

/// Fused `<For>`-item body — byte-identical mirror of the JS backend's
/// `buildSsrForItemBody`. Binds each hole to a temp, then CONCATs statics and
/// temps inline instead of calling `_ssrItem` (vue's emitted shape: one fused
/// string build per row, no per-row call, no statics array, no per-hole
/// dispatch). Measured ~20% off the whole 1000-row SSR render.
///
/// Only holes whose helper is not provably `string` (`buf.hole_str`) are
/// guarded. When a guard fails at runtime — an async `_esc`, or a `RawHtml`
/// from a nested `_ssrChildren`/`_ssrForKeyed` — the row falls back to the
/// UNCHANGED `_ssrItem` call with the same temps, so byte-identity holds by
/// construction.
///
/// Returns None to decline (caller keeps the plain call): no holes, or a
/// `_h`-prefixed user param the temps could shadow.
fn build_ssr_for_item_body(buf: &SsrBuf, param_text: &str, ctx: &mut Ctx) -> Option<String> {
    if buf.holes.is_empty() {
        return None;
    }
    if param_has_h_temp(param_text) {
        return None;
    }
    let temps = buf
        .holes
        .iter()
        .enumerate()
        .map(|(i, h)| format!("_h{} = {}", i, h))
        .collect::<Vec<_>>()
        .join(", ");
    let mut parts: Vec<String> = Vec::new();
    for (i, st) in buf.statics.iter().enumerate() {
        if !st.is_empty() {
            parts.push(ssr_static_lit(st));
        }
        if i < buf.holes.len() {
            parts.push(format!("_h{}", i));
        }
    }
    let concat = if parts.is_empty() {
        "\"\"".to_string()
    } else {
        parts.join(" + ")
    };
    let guards = buf
        .hole_str
        .iter()
        .enumerate()
        .filter(|(_, is_str)| !**is_str)
        .map(|(i, _)| format!("typeof _h{} === \"string\"", i))
        .collect::<Vec<_>>();
    let body = if guards.is_empty() {
        concat
    } else {
        let fallback_holes = (0..buf.holes.len())
            .map(|i| format!("_h{}", i))
            .collect::<Vec<_>>()
            .join(", ");
        let statics_arr = buf
            .statics
            .iter()
            .map(|s| ssr_static_lit(s))
            .collect::<Vec<_>>()
            .join(", ");
        ctx.needs_ssr_item_import = true;
        format!(
            "{} ? {} : _ssrItem([{}], {})",
            guards.join(" && "),
            concat,
            statics_arr,
            fallback_holes
        )
    };
    Some(format!("{{ const {}; return {} }}", temps, body))
}

/// Mirrors the JS `/\b_h\d/.test(paramText)` guard: does the user's arrow
/// param list contain a `_h<digit>` identifier the injected temps would shadow?
fn param_has_h_temp(param_text: &str) -> bool {
    let b = param_text.as_bytes();
    let mut i = 0usize;
    while i + 2 < b.len() + 1 {
        if let Some(pos) = param_text[i..].find("_h") {
            let at = i + pos;
            // \b before `_h`: previous char must not be an identifier char.
            let boundary = at == 0 || !is_ident_char(b[at - 1]);
            let after = b.get(at + 2).copied();
            if boundary && after.map(|c| c.is_ascii_digit()).unwrap_or(false) {
                return true;
            }
            i = at + 2;
        } else {
            return false;
        }
    }
    false
}

fn is_ident_char(c: u8) -> bool {
    c.is_ascii_alphanumeric() || c == b'_' || c == b'$'
}

/// Emit a `_ssr(...)` replacement for an eligible element, or bail. Mirrors JS
/// `trySsrTemplateEmit`.
/// Find the descendant `JSXElement` occupying exactly `(start, end)`.
///
/// Preserved component-child holes are recorded as SPANS (so `SsrBuf` needs no
/// lifetime parameter); this maps a span back to its node so it can be walked.
/// Depth is a template subtree, so the linear scan is trivially small.
/// The (type-unwrapped) expression of a JSX expression-container child at
/// `start..end`, searched through DOM descendants and fragments — where
/// `ssr_serialize_expr_child` preserved it.
fn find_jsx_child_expr_by_span<'a>(
    children: &'a [JSXChild<'a>],
    start: u32,
    end: u32,
) -> Option<&'a Expression<'a>> {
    for child in children {
        match child {
            JSXChild::ExpressionContainer(c) => {
                if let Some(e) = jsx_expr_as_expression(&c.expression) {
                    let u = unwrap_type_layers(e);
                    if u.span().start == start && u.span().end == end {
                        return Some(u);
                    }
                }
            }
            JSXChild::Element(c) => {
                if let Some(found) = find_jsx_child_expr_by_span(&c.children, start, end) {
                    return Some(found);
                }
            }
            JSXChild::Fragment(frag) => {
                if let Some(found) = find_jsx_child_expr_by_span(&frag.children, start, end) {
                    return Some(found);
                }
            }
            _ => {}
        }
    }
    None
}

fn find_jsx_element_by_span<'a>(
    el: &'a JSXElement<'a>,
    start: u32,
    end: u32,
) -> Option<&'a JSXElement<'a>> {
    if el.span().start == start && el.span().end == end {
        return Some(el);
    }
    for child in &el.children {
        match child {
            JSXChild::Element(c) => {
                if let Some(found) = find_jsx_element_by_span(c, start, end) {
                    return Some(found);
                }
            }
            // Fragments are transparent to `flatten_children`, so an absorbed
            // component child can sit under one at any depth
            // (`<div><><Comp/></></div>`). Without this arm the lookup returns
            // None and the preserved child is never re-walked — it would keep
            // its source text verbatim, which is the SLICE bug by another route.
            JSXChild::Fragment(frag) => {
                if let Some(found) = find_jsx_element_by_span_in(&frag.children, start, end) {
                    return Some(found);
                }
            }
            _ => {}
        }
    }
    None
}

fn find_jsx_element_by_span_in<'a>(
    children: &'a [JSXChild<'a>],
    start: u32,
    end: u32,
) -> Option<&'a JSXElement<'a>> {
    for child in children {
        match child {
            JSXChild::Element(c) => {
                if let Some(found) = find_jsx_element_by_span(c, start, end) {
                    return Some(found);
                }
            }
            JSXChild::Fragment(frag) => {
                if let Some(found) = find_jsx_element_by_span_in(&frag.children, start, end) {
                    return Some(found);
                }
            }
            _ => {}
        }
    }
    None
}

fn try_ssr_template_emit(el: &JSXElement, ctx: &mut Ctx) -> bool {
    if ctx.wrapped_jsx_depth > 0 {
        return false;
    }
    // A KEYED root stays a JSX element, as the client compile keeps it on the
    // h() path. The root is the value a parent component receives as a child,
    // and `_ssr` carries no key (#4382). Mirrors the JS `trySsrTemplateEmit`.
    if !ssr_component_child_eligible(el) {
        return false;
    }
    // `_ssrDeferred(() => …)` is a plain arrow: an `await`/`yield` anywhere in
    // the tree keeps the h() path. Mirrors JS `trySsrTemplateEmit`.
    if element_contains_suspension(el, false) {
        return false;
    }
    // Self-closing roots are eligible — `ssr_serialize_element` already emits
    // both forms (void → `<img … />`, non-void → `<div …></div>`). Mirrors the
    // JS backend; byte-identity is locked by `ssr-template-differential`.
    // A top-level template has no baked ancestors: its holes inherit the
    // runtime namespace it renders in. Mirrors JS `trySsrTemplateEmit`.
    let outer_ns = std::mem::take(&mut ctx.ssr_ns_path);
    let built = build_ssr_buf(el, SsrMode::Recursed, ctx);
    ctx.ssr_ns_path = outer_ns;
    let buf = match built {
        Some(b) => b,
        None => return false,
    };
    let start = el.span().start;
    let end = el.span().end;
    // `parent_is_jsx` matches the JS `findParent → JSXElement||JSXFragment` test
    // (set by the parent's children walk — same source-order boundary the
    // template path's `needs_braces` already relies on).
    let needs_braces = ctx.parent_is_jsx;

    let preserved: Vec<(usize, SrcHole)> = buf
        .hole_src
        .iter()
        .enumerate()
        .filter_map(|(i, o)| o.map(|sp| (i, sp)))
        .collect();
    let is_whole = !buf.defer_jsx && preserved.is_empty();
    // As in 0.59: an element that holds a component is rendered where it is placed, and the
    // only child of a component when that component shows it. Everything else is read where
    // the JSX stands. Mirrors the JS backend.
    let is_only = needs_braces && !buf.holes.is_empty() && late_facts(ctx).only_content.contains(&el.span.start);
    let deferred = !is_whole || is_only;
    if deferred {
        ctx.needs_ssr_deferred_import = true;
    }
    if preserved.is_empty() {
        let call = ssr_call_text(&buf, SsrMode::Recursed, ctx);
        let call = if deferred { format!("_ssrDeferred(() => {})", call) } else { call };
        let text = if needs_braces { format!("{{{}}}", call) } else { call };
        ctx.add_replacement(start, end, text);
        ctx.needs_ssr_import = true;
        return true;
    }

    // ── Bracketing emission (component children are PRESERVED source) ───────
    //
    // One replacement spanning the element would sit ON TOP of each child's own
    // range, and replacements must be DISJOINT. So emit the surrounding text as
    // separate edits and leave each child's range alone; the recursive
    // `handle_jsx_element` calls below then transform them in place exactly as
    // on the h() path. Holes are produced in document order, so `preserved` is
    // ascending by start and the segments tile left-to-right without overlap.
    // Mirrors the JS backend's `trySsrTemplateEmit`.
    let statics_arr: Vec<String> = buf.statics.iter().map(|s| ssr_static_lit(s)).collect();
    let statics_arr = statics_arr.join(", ");
    let mut hole = 0usize;
    let generated_up_to = |stop: usize, hole: &mut usize, buf: &SsrBuf| -> String {
        let mut out = String::new();
        while *hole < stop {
            if buf.hole_src[*hole].is_none() {
                out.push_str(", ");
                out.push_str(&buf.holes[*hole]);
            }
            *hole += 1;
        }
        out
    };

    let (first_idx, first_span) = preserved[0];
    // The whole call is wrapped in `_ssrDeferred(() => …)` — a hole is an
    // ordinary argument evaluated at the CALL SITE, which is wrong for a hole
    // that RENDERS a component (rendering pushes context; h() defers it).
    // Wrapping the CALL rather than the hole also makes it composable: a nested
    // `_ssr` collapses into this same call. Mirrors the JS backend exactly.
    let mut prefix = format!(
        "_ssrDeferred(() => _ssr([{}]{}, {}{}",
        statics_arr,
        generated_up_to(first_idx, &mut hole, &buf),
        first_span.open,
        first_span.bracket("(")
    );
    if needs_braces {
        prefix = format!("{{{}", prefix);
    }
    ctx.add_replacement(start, first_span.start, prefix);
    hole = first_idx + 1;

    for k in 1..preserved.len() {
        let (idx, span) = preserved[k];
        let between = format!(
            "{}{}{}{}, {}{}",
            preserved[k - 1].1.bracket(")"),
            ssr_ns_arg(&buf.hole_ns[preserved[k - 1].0]),
            preserved[k - 1].1.close,
            generated_up_to(idx, &mut hole, &buf),
            span.open,
            span.bracket("(")
        );
        ctx.add_replacement(preserved[k - 1].1.end, span.start, between);
        hole = idx + 1;
    }

    // Two closers for the call + one for the `_ssrDeferred(() => …)` wrap.
    let last = preserved[preserved.len() - 1].1;
    let last_ns = ssr_ns_arg(&buf.hole_ns[preserved[preserved.len() - 1].0]);
    let mut suffix = format!(
        "{}{}{}{}))",
        last.bracket(")"),
        last_ns,
        last.close,
        generated_up_to(buf.holes.len(), &mut hole, &buf)
    );
    if needs_braces {
        suffix.push('}');
    }
    ctx.add_replacement(last.end, end, suffix);

    walk_preserved_holes(el, &preserved, ctx);
    ctx.needs_ssr_import = true;
    true
}

/// Does a template with this root read its plain values when it is built? Mirrors
/// jsx.ts `isReadWhenBuilt`.
fn is_read_when_built(el: &JSXElement, facts: &LateFacts, ctx: &mut Ctx) -> bool {
    if is_late_node(el, facts, ctx) {
        return true;
    }
    client_templates_root(el, ctx)
        && (facts.is_given(el.span.start) || template_root_key_text(el, ctx).is_some())
        && !facts.at_once.contains(&el.span.start)
}

/// Mirrors jsx.ts `isLateNode`.
fn is_late_node(el: &JSXElement, facts: &LateFacts, ctx: &Ctx) -> bool {
    el.opening_element.attributes.iter().any(|attr| matches!(attr, JSXAttributeItem::SpreadAttribute(_)))
        && facts.of_component.contains(&el.span.start)
        && was_late_in_059(el, facts, ctx)
}

/// Did the compiler of 0.59 make this element, which has a spread, at its mount? Its own
/// conditions, which must not follow those of today's templates. Mirrors jsx.ts
/// `wasLateIn059`, which says why.
fn was_late_in_059(el: &JSXElement, facts: &LateFacts, ctx: &Ctx) -> bool {
    if is_self_closing(el) || element_contains_suspension(el, true) {
        return false;
    }
    let attrs = &el.opening_element.attributes;
    let first = attrs.iter().position(|attr| matches!(attr, JSXAttributeItem::SpreadAttribute(_))).unwrap_or(attrs.len());

    attrs[first..].iter().all(|attr| matches!(attr, JSXAttributeItem::SpreadAttribute(sp) if !contains_jsx_in_expr(&sp.argument)))
        && !attrs.iter().any(|attr| matches!(attr, JSXAttributeItem::Attribute(a) if jsx_attr_name(&a.name) == "key"))
        && was_template_in_059(
            el,
            &attrs[..first],
            ctx.templatize_component_children && facts.could_hold_component.contains(&el.span.start),
        )
}

/// Mirrors jsx.ts `holdsSeenComponent`.
fn holds_seen_component(el: &JSXElement, ctx: &mut Ctx) -> bool {
    if !holds_component(&el.children) {
        return false;
    }
    let facts = late_facts(ctx);
    facts.of_component.contains(&el.span.start) && !facts.could_hold_component.contains(&el.span.start)
}

fn holds_component(children: &[JSXChild]) -> bool {
    children.iter().any(|child| match child {
        JSXChild::Element(el) => is_absorbable_component_child(el) || holds_component(&el.children),
        JSXChild::Fragment(f) => holds_component(&f.children),
        _ => false,
    })
}

/// Without a spread: the element and what is in it. Mirrors jsx.ts `wasTemplateIn059`.
fn was_template_in_059(el: &JSXElement, attrs: &[JSXAttributeItem], can_hold: bool) -> bool {
    let tag = jsx_tag_name(el);
    if tag.is_empty() || !is_lower_case(tag) || !attrs.iter().all(was_attr_in_059) {
        return false;
    }
    if is_self_closing(el) {
        return true;
    }
    // 0.59 looked at the tag alone (`false`: not in SVG as far as it knew).
    let breaks_out = foreign_children_break_out(el, tag, children_foreign(el, tag, false));
    if ((is_raw_text_element(tag) || is_void_element(tag)) && !el.children.is_empty()) || breaks_out {
        return false;
    }

    were_children_in_059(&el.children, can_hold && absorbs_component_children(&el.children), can_hold)
}

fn was_attr_in_059(attr: &JSXAttributeItem) -> bool {
    let JSXAttributeItem::Attribute(a) = attr else { return false };
    let name = jsx_attr_name(&a.name);
    let builds_jsx = || match &a.value {
        Some(JSXAttributeValue::ExpressionContainer(c)) if name != "ref" && !is_event_handler(&name) => {
            jsx_expr_as_expression(&c.expression).is_some_and(contains_jsx_in_expr)
        }
        _ => false,
    };

    name == "key" || !(is_tpl_property_only_attr(&name) || runtime_only_attr(a, &name) || builds_jsx())
}

fn were_children_in_059(children: &[JSXChild], absorb: bool, can_hold: bool) -> bool {
    children.iter().all(|child| match child {
        JSXChild::Text(_) => true,
        JSXChild::Element(el) => {
            (absorb && is_absorbable_component_child(el))
                || was_template_in_059(el, &el.opening_element.attributes, can_hold)
        }
        JSXChild::ExpressionContainer(c) => {
            !matches!(jsx_expr_as_expression(&c.expression), Some(Expression::JSXElement(_) | Expression::JSXFragment(_)))
        }
        JSXChild::Fragment(f) => were_children_in_059(&f.children, absorb, can_hold),
        _ => false,
    })
}

/// What a late element without a template takes where the JSX stands, `None` for one that is
/// made there. Mirrors jsx.ts `lateNodeTakes`.
fn late_node_takes(el: &JSXElement, ctx: &mut Ctx) -> TakeAs {
    if ctx.ssr || !is_late_node(el, &late_facts(ctx), ctx) {
        return None;
    }
    // As with a key: a counter that cannot be handed over alone keeps the element where it stands.
    match take_as(Part::Element(el), el.span.start, true, ctx) {
        None => Some(Vec::new()),
        Some(names) if names.is_empty() => None,
        names => names,
    }
}

/// The argument of a value that is handed over, and what the element has in its place.
/// Mirrors jsx.ts `handed`.
fn handed(text: &str, how: &TakeAs, i: usize) -> (String, String) {
    // Read when the element is built, by a function: only the names, if there are any, are taken.
    let read = format!("() => ({})", text);
    match how {
        Some(names) if names.is_empty() => (text.to_string(), format!("__v{}", i)),
        Some(names) => {
            let names = names.join(", ");
            (format!("(({}) => {})({})", names, read, names), format!("__v{}()", i))
        }
        None => (read, format!("__v{}()", i)),
    }
}

/// `inner`, a function that is called later, gets values from the place where the JSX
/// stands: `((__v0, __v1) => () => …)(n, sum.hours)`. Mirrors jsx.ts `handOver`.
fn hand_over(inner: &str, args: &[String]) -> String {
    format!("(({}) => {})({})", value_names(args.len()), inner, args.join(", "))
}

fn value_names(count: usize) -> String {
    (0..count).map(|i| format!("__v{}", i)).collect::<Vec<_>>().join(", ")
}

/// How `part`, a plain value of the late element at `element`, gets to it. Mirrors
/// jsx.ts `takeAs`.
fn take_late(part: Part, element: u32, is_keyed: bool, ctx: &mut Ctx) -> TakeAs {
    if !part_can_change(part, ctx) {
        return None;
    }
    let facts = late_facts(ctx);
    if !is_keyed && !facts.is_given(element) {
        let end = match part {
            Part::Expr(e) => e.span().end,
            Part::Element(el) => el.span.end,
        };
        let waits = facts.in_jsx.contains(&element)
            || file_elements(ctx).first_call(element).is_some_and(|call| end > call);
        return if waits { None } else { Some(Vec::new()) };
    }
    take_as(part, element, is_keyed, ctx)
}

fn part_can_change(part: Part, ctx: &mut Ctx) -> bool {
    match part {
        Part::Expr(e) => can_change(e, ctx),
        Part::Element(el) => can_change_jsx(el, ctx),
    }
}

/// The preserved subtrees are not covered by any replacement of the call, so they
/// still need their normal visit: reactive props, nested templates, signal
/// auto-call. This is the whole point of preserving rather than re-emitting.
fn walk_preserved_holes(el: &JSXElement, preserved: &[(usize, SrcHole)], ctx: &mut Ctx) {
    for (_, h) in preserved {
        let prev_client = ctx.ssr_client;
        let prev_owner = ctx.ssr_owner;
        ctx.ssr_client = h.client;
        ctx.ssr_owner = None;
        if h.is_expr {
            if let Some(e) = find_jsx_child_expr_by_span(&el.children, h.start, h.end) {
                walk_expr_child_unsliced(e, ctx);
            }
        } else if let Some(child) = find_jsx_element_by_span(el, h.start, h.end) {
            handle_jsx_element(child, ctx);
        }
        ctx.ssr_client = prev_client;
        ctx.ssr_owner = prev_owner;
    }
}

// ─── Template emit ───────────────────────────────────────────────────────────

// ── Late templates (jsx.ts "Late templates") ─────────────────────────────────

/// What the file says about its bindings and about the elements that are
/// mounted as soon as they are made. Mirrors jsx.ts `allBindingNames` and
/// `isMountedAtOnce`; jsx.ts climbs the parents, this walk marks from above.
#[derive(Default)]
struct LateFacts {
    declared: FxHashSet<String>,
    /// Written somewhere, or a `var`, which can be declared again.
    written: FxHashSet<String>,
    at_once: FxHashSet<u32>,
    /// Something stands in front of it in the fragment that is the root.
    /// Mirrors the `isBehind` of jsx.ts `buildTemplateCall`.
    behind: FxHashSet<u32>,
    /// Children of a fragment.
    in_fragment: FxHashSet<u32>,
    /// The content of a component: its children, and those of a fragment or an element in its
    /// children or props. Mirrors jsx.ts `isContentOfComponent`.
    of_component: FxHashSet<u32>,
    /// The only child of a component. Mirrors jsx.ts `isOnlyContent`.
    only_content: FxHashSet<u32>,
    /// Children of an element, not those in braces: `{open && <p />}`.
    in_jsx: FxHashSet<u32>,
    /// Where each element ends, by where it starts.
    ends: FxHashMap<u32, u32>,
    /// Children of an element, and an only child of a component. Mirrors jsx.ts
    /// `couldHoldComponentIn059`.
    could_hold_component: FxHashSet<u32>,
    /// `{<p />}`: all that is in the braces.
    in_braces: FxHashSet<u32>,
}

/// The elements among `children`, by where they start, and none in braces.
fn child_elements<'c>(children: &'c [JSXChild]) -> impl Iterator<Item = u32> + 'c {
    children.iter().filter_map(|c| match c {
        JSXChild::Element(el) => Some(el.span.start),
        _ => None,
    })
}

impl LateFacts {
    fn span_of(&self, element: u32) -> Span {
        Span::new(element, self.ends.get(&element).copied().unwrap_or(element))
    }

    /// Mirrors jsx.ts `isGivenAsChild`.
    fn is_given(&self, element: u32) -> bool {
        self.in_fragment.contains(&element) || self.of_component.contains(&element)
    }
}

#[derive(Default)]
struct LateFactsFinder {
    facts: LateFacts,
    in_var: bool,
    /// In the JSX of a component, and in no function there.
    in_component: bool,
    /// `ctx.client_tpl_components`.
    has_tpl_components: bool,
}

/// What stands in front of a part of a fragment. Mirrors jsx.ts `partsInFront`.
#[derive(Clone, Copy, Default)]
struct InFront {
    /// Mirrors `showsSomething`.
    shows: bool,
    /// Mirrors `runsAtItsMount`.
    runs: bool,
}

impl LateFactsFinder {
    fn mark_content(&mut self, children: &[JSXChild]) {
        self.facts.of_component.extend(child_elements(children));
    }

    /// `expr` is what a component returns, or a `<For>` row.
    fn mark_root(&mut self, expr: &Expression, front: InFront) {
        match unwrap_type_layers(expr) {
            Expression::JSXElement(el) => self.mark_root_part(el, front),
            Expression::JSXFragment(f) => self.mark_fragment(f, front),
            Expression::ConditionalExpression(c) => {
                self.mark_root(&c.consequent, front);
                self.mark_root(&c.alternate, front);
            }
            Expression::LogicalExpression(l) => {
                self.mark_root(&l.left, front);
                self.mark_root(&l.right, front);
            }
            _ => {}
        }
    }

    /// Mirrors jsx.ts `isRootPart`, and in `at_once` `isMountedAtOnce`.
    fn mark_root_part(&mut self, el: &JSXElement, front: InFront) {
        if !front.runs {
            self.facts.at_once.insert(el.span.start);
        }
        if front.shows {
            self.facts.behind.insert(el.span.start);
        }
    }

    fn mark_fragment(&mut self, fragment: &JSXFragment, mut front: InFront) {
        for child in &fragment.children {
            match child {
                JSXChild::Element(el) => self.mark_root_part(el, front),
                JSXChild::Fragment(f) => self.mark_fragment(f, front),
                JSXChild::ExpressionContainer(c) => match jsx_expr_as_expression(&c.expression) {
                    Some(e) => self.mark_root(e, front),
                    None => continue,
                },
                JSXChild::Text(t) if t.value.chars().all(|c| matches!(c, ' ' | '\t' | '\r' | '\n')) => continue,
                _ => {}
            }
            front = InFront { shows: true, runs: front.runs || self.runs_at_its_mount(child) };
        }
    }

    /// Mirrors jsx.ts `runsAtItsMount`. An element with a spread counts without asking
    /// `has_live_spread`, and a mix in a `<title>` without asking whether it fuses: both
    /// need the scope of the element.
    fn runs_at_its_mount(&self, child: &JSXChild) -> bool {
        match child {
            JSXChild::Text(_) => false,
            JSXChild::Fragment(f) => f.children.iter().any(|c| self.runs_at_its_mount(c)),
            JSXChild::ExpressionContainer(c) => jsx_expr_as_expression(&c.expression).is_some_and(|e| !e.is_literal()),
            JSXChild::Element(el) if el.opening_element.attributes.iter().any(|a| matches!(a, JSXAttributeItem::SpreadAttribute(_))) => true,
            // `false`: above a part of a root fragment there are only fragments, so no `<svg>`.
            JSXChild::Element(el) if !is_self_closing(el) => template_element_count(el, true, self.has_tpl_components, false, None) < 1,
            JSXChild::Element(el) => {
                let is_fixed = |a: &JSXAttributeItem| matches!(a, JSXAttributeItem::Attribute(a) if matches!(&a.value, None | Some(JSXAttributeValue::StringLiteral(_))));

                is_component_element(el) || !el.opening_element.attributes.iter().all(is_fixed)
            }
            JSXChild::Spread(_) => true,
        }
    }

    fn mark_body<'a>(&mut self, body: &FunctionBody<'a>) {
        struct Returns<'f>(&'f mut LateFactsFinder);
        impl<'a, 'f> Visit<'a> for Returns<'f> {
            fn visit_function(&mut self, _: &Function<'a>, _: oxc_syntax::scope::ScopeFlags) {}
            fn visit_arrow_function_expression(&mut self, _: &ArrowFunctionExpression<'a>) {}
            fn visit_return_statement(&mut self, it: &ReturnStatement<'a>) {
                if let Some(e) = &it.argument {
                    self.0.mark_root(e, InFront::default());
                }
                oxc_ast_visit::walk::walk_return_statement(self, it);
            }
        }
        Returns(self).visit_function_body(body);
    }

    fn mark_function(&mut self, expr: &Expression) {
        match expr {
            Expression::ArrowFunctionExpression(a) if !a.r#async => match a.get_expression() {
                Some(e) => self.mark_root(e, InFront::default()),
                None => {
                    if let ArrowFunctionBody::FunctionBody(body) = &a.body {
                        self.mark_body(body);
                    }
                }
            },
            Expression::FunctionExpression(f) if !f.r#async && !f.generator => {
                if let Some(body) = &f.body {
                    self.mark_body(body);
                }
            }
            _ => {}
        }
    }
}

impl<'a> Visit<'a> for LateFactsFinder {
    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        let name = it.name.to_string();
        let names = if self.in_var { &mut self.facts.written } else { &mut self.facts.declared };
        names.insert(name);
    }
    // Not bindings of a value, or not declared by this file.
    fn visit_import_declaration(&mut self, _: &ImportDeclaration<'a>) {}
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    fn visit_ts_type_alias_declaration(&mut self, _: &TSTypeAliasDeclaration<'a>) {}
    fn visit_ts_interface_declaration(&mut self, _: &TSInterfaceDeclaration<'a>) {}
    fn visit_ts_enum_declaration(&mut self, _: &TSEnumDeclaration<'a>) {}
    fn visit_ts_namespace_declaration(&mut self, it: &TSNamespaceDeclaration<'a>) {
        self.visit_ts_namespace_declaration_body(&it.body);
    }

    fn visit_simple_assignment_target(&mut self, it: &SimpleAssignmentTarget<'a>) {
        if let Some(id) = plain::simple_target_identifier(it) {
            self.facts.written.insert(id.name.to_string());
        }
        oxc_ast_visit::walk::walk_simple_assignment_target(self, it);
    }
    fn visit_assignment_target_property_identifier(&mut self, it: &AssignmentTargetPropertyIdentifier<'a>) {
        self.facts.written.insert(it.binding.name.to_string());
        oxc_ast_visit::walk::walk_assignment_target_property_identifier(self, it);
    }
    fn visit_expression(&mut self, it: &Expression<'a>) {
        let outer = std::mem::replace(&mut self.in_var, false);
        oxc_ast_visit::walk::walk_expression(self, it);
        self.in_var = outer;
    }
    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        for d in &it.declarations {
            let outer = std::mem::replace(&mut self.in_var, it.kind == VariableDeclarationKind::Var);
            self.visit_binding_pattern(&d.id);
            self.in_var = outer;
            if let Some(init) = &d.init {
                if let BindingPattern::BindingIdentifier(id) = &d.id {
                    if is_capitalized(id.name.as_str()) {
                        self.mark_function(init);
                    }
                }
                self.visit_expression(init);
            }
        }
    }
    fn visit_function(&mut self, it: &Function<'a>, flags: oxc_syntax::scope::ScopeFlags) {
        if it.is_function_declaration() && is_capitalized_fn_decl(it) && !it.r#async && !it.generator {
            if let Some(body) = &it.body {
                self.mark_body(body);
            }
        }
        let outer = std::mem::replace(&mut self.in_component, false);
        oxc_ast_visit::walk::walk_function(self, it, flags);
        self.in_component = outer;
    }
    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        self.facts.in_fragment.extend(child_elements(&it.children));
        if self.in_component {
            self.mark_content(&it.children);
        }
        oxc_ast_visit::walk::walk_jsx_fragment(self, it);
    }
    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        let outer = std::mem::replace(&mut self.in_component, false);
        oxc_ast_visit::walk::walk_arrow_function_expression(self, it);
        self.in_component = outer;
    }
    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        self.facts.ends.insert(it.span.start, it.span.end);
        let outer = self.in_component;
        self.in_component |= is_component_element(it);
        self.facts.in_jsx.extend(child_elements(&it.children));
        if is_component_element(it) {
            let mut shown = it.children.iter().filter(|c| !matches!(c, JSXChild::Text(t) if clean_jsx_text(&t.value).is_empty()));
            if let (Some(JSXChild::Element(only)), None) = (shown.next(), shown.next()) {
                self.facts.only_content.insert(only.span.start);
            }
        }
        if self.in_component {
            self.mark_content(&it.children);
        }
        let mut kids = it.children.iter().filter(|c| !matches!(c, JSXChild::Text(t) if clean_jsx_text(t.value.as_str()).is_empty()));
        if !is_component_element(it) && !jsx_tag_name(it).is_empty() {
            self.facts.could_hold_component.extend(kids.filter_map(|c| match c {
                JSXChild::Element(el) => Some(el.span.start),
                _ => None,
            }));
        } else if let (true, Some(JSXChild::Element(el)), None) = (is_component_element(it), kids.next(), kids.next()) {
            self.facts.could_hold_component.insert(el.span.start);
        }
        if jsx_tag_name(it) == "For" {
            for child in &it.children {
                if let JSXChild::ExpressionContainer(c) = child {
                    if let Some(e) = jsx_expr_as_expression(&c.expression) {
                        self.mark_function(e);
                    }
                }
            }
        }
        oxc_ast_visit::walk::walk_jsx_element(self, it);
        self.in_component = outer;
    }
    fn visit_jsx_expression_container(&mut self, it: &JSXExpressionContainer<'a>) {
        if let JSXExpression::JSXElement(el) = &it.expression {
            self.facts.in_braces.insert(el.span.start);
        }
        oxc_ast_visit::walk::walk_jsx_expression_container(self, it);
    }
}

fn is_written(name: &str, ctx: &mut Ctx) -> bool {
    late_facts(ctx).written.contains(name)
}

fn late_facts(ctx: &mut Ctx) -> std::rc::Rc<LateFacts> {
    if let Some(f) = &ctx.late_facts {
        return f.clone();
    }
    let mut finder = LateFactsFinder { has_tpl_components: ctx.client_tpl_components, ..Default::default() };
    finder.visit_program(ctx.program);
    let facts = std::rc::Rc::new(finder.facts);
    ctx.late_facts = Some(facts.clone());
    facts
}

/// `element`: where it starts.
fn is_mounted_at_once(element: u32, ctx: &mut Ctx) -> bool {
    ctx.cond_arms.contains(&element) || late_facts(ctx).at_once.contains(&element)
}

/// What the elements of the file call and place, found once.
fn file_elements(ctx: &mut Ctx) -> std::rc::Rc<Elements> {
    if let Some(elements) = &ctx.elements {
        return elements.clone();
    }
    let variables = taken_values(ctx);
    prepare_plain_calls(ctx);
    let elements = std::rc::Rc::new(Elements::new(ctx.program, variables, ctx));
    ctx.elements = Some(elements.clone());
    elements
}

/// Is a template with this root built where the JSX stands, though it is a value? Mirrors
/// jsx.ts `isBuiltHere`; the rule is in `built-here.ts`.
fn is_built_here(el: &JSXElement, ctx: &mut Ctx) -> bool {
    if waits_for_mount(el, &late_facts(ctx), ctx) {
        return false;
    }
    prepare_plain_calls(ctx);
    !is_known_element(el, &taken_values(ctx), ctx)
}

/// The same for the warning in `read_once.rs`, which asks about an element that reads a
/// variable. `None`: it is no template. Mirrors jsx.ts `templateBuiltAt`.
fn template_built_at(el: &JSXElement, facts: &LateFacts, ctx: &mut Ctx) -> Option<BuiltAt> {
    client_templates_root(el, ctx).then(|| if waits_for_mount(el, facts, ctx) { BuiltAt::Mount } else { BuiltAt::Jsx })
}

#[derive(PartialEq)]
enum BuiltAt {
    Jsx,
    Mount,
}

/// Mirrors jsx.ts `waitsForMount`.
fn waits_for_mount(el: &JSXElement, facts: &LateFacts, ctx: &Ctx) -> bool {
    struct Components(bool);
    impl<'a> Visit<'a> for Components {
        fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
            self.0 |= is_component_element(it);
            if !self.0 {
                oxc_ast_visit::walk::walk_jsx_element(self, it);
            }
        }
    }
    let start = el.span.start;
    if template_root_key_text(el, ctx).is_some() || facts.in_jsx.contains(&start) || facts.in_fragment.contains(&start) {
        return true;
    }
    if !facts.in_braces.contains(&start) {
        return false;
    }
    let mut components = Components(false);
    components.visit_jsx_element(el);
    components.0
}

/// Can this expression have another value at the mount than where the JSX
/// stands? Mirrors jsx.ts `canChange`, arm by arm.
fn can_change(expr: &Expression, ctx: &mut Ctx) -> bool {
    let mut finder = ChangeFinder { ctx, found: false };
    finder.visit_expression(expr);
    finder.found
}

fn can_change_jsx(el: &JSXElement, ctx: &mut Ctx) -> bool {
    let mut finder = ChangeFinder { ctx, found: false };
    finder.visit_jsx_element(el);
    finder.found
}

fn can_change_container(c: &JSXExpressionContainer, ctx: &mut Ctx) -> bool {
    let mut finder = ChangeFinder { ctx, found: false };
    finder.visit_jsx_expression_container(c);
    finder.found
}

struct ChangeFinder<'c, 's> {
    ctx: &'c mut Ctx<'s>,
    found: bool,
}

impl<'a, 'c, 's> Visit<'a> for ChangeFinder<'c, 's> {
    fn visit_expression(&mut self, it: &Expression<'a>) {
        if self.found {
            return;
        }
        let e = unwrap_type_layers(it);
        match e {
            Expression::StaticMemberExpression(_)
            | Expression::ComputedMemberExpression(_)
            | Expression::PrivateFieldExpression(_)
            | Expression::ThisExpression(_)
            | Expression::NewExpression(_)
            | Expression::TaggedTemplateExpression(_)
            | Expression::AssignmentExpression(_)
            | Expression::UpdateExpression(_)
            | Expression::AwaitExpression(_)
            | Expression::YieldExpression(_)
            | Expression::ImportExpression(_) => self.found = true,
            Expression::ArrowFunctionExpression(_)
            | Expression::FunctionExpression(_)
            | Expression::ClassExpression(_) => {}
            Expression::CallExpression(c) => self.visit_call_expression(c),
            _ => oxc_ast_visit::walk::walk_expression(self, e),
        }
    }
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if is_global_pure_static_call(it, self.ctx) {
            return;
        }
        if !is_pure_coercion_call(it) {
            self.found = true;
            return;
        }
        for arg in &it.arguments {
            self.visit_argument(arg);
        }
    }
    fn visit_member_expression(&mut self, _: &MemberExpression<'a>) {
        self.found = true;
    }
    fn visit_spread_element(&mut self, _: &SpreadElement<'a>) {
        self.found = true;
    }
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        let name = it.name.as_str();
        if name == "undefined" {
            return;
        }
        let facts = late_facts(self.ctx);
        self.found |= facts.written.contains(name) || !facts.declared.contains(name);
    }
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_parameter_instantiation(&mut self, _: &TSTypeParameterInstantiation<'a>) {}
    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        match &it.opening_element.name {
            JSXElementName::MemberExpression(_) => {
                self.found = true;
                return;
            }
            JSXElementName::IdentifierReference(id) => {
                if late_facts(self.ctx).written.contains(id.name.as_str()) {
                    self.found = true;
                    return;
                }
            }
            _ => {}
        }
        for attr in &it.opening_element.attributes {
            match attr {
                JSXAttributeItem::Attribute(a) => {
                    if let Some(v) = &a.value {
                        self.visit_jsx_attribute_value(v);
                    }
                }
                JSXAttributeItem::SpreadAttribute(s) => {
                    if !is_dynamic(&s.argument, self.ctx) {
                        self.visit_expression(&s.argument);
                    }
                }
            }
        }
        for child in &it.children {
            self.visit_jsx_child(child);
        }
    }
    fn visit_jsx_expression_container(&mut self, it: &JSXExpressionContainer<'a>) {
        if let Some(e) = jsx_expr_as_expression(&it.expression) {
            if !is_dynamic(e, self.ctx) {
                self.visit_expression(e);
            }
        }
    }
}

fn try_template_emit(el: &JSXElement, ctx: &mut Ctx) -> bool {
    if ctx.ssr || ctx.wrapped_jsx_depth > 0 {
        return false;
    }
    if is_self_closing(el) || holds_seen_component(el, ctx) {
        return false;
    }
    let elem_count = template_element_count(el, true, ctx.templatize_component_children, in_foreign_content(el, ctx), Some(ctx));
    if elem_count < 1 || has_live_spread(el, ctx) {
        return false;
    }
    let mut holes: Vec<Span> = Vec::new();
    let late = !is_mounted_at_once(el.span.start, ctx);
    let tpl_call = match build_template_call(el, ctx, &mut holes, late) {
        Some(s) => s,
        None => return false,
    };
    let start = el.span().start;
    let end = el.span().end;
    ctx.needs_tpl_import = true;
    let braced = if ctx.parent_is_jsx { format!("{{{}}}", tpl_call) } else { tpl_call };

    if holes.is_empty() {
        ctx.add_replacement(start, end, braced);
        return true;
    }

    // ── BRACKETED emission (absorbed COMPONENT children are PRESERVED source) ─
    //
    // The same preserved-hole shape `try_ssr_template_emit` uses. An absorbed
    // COMPONENT child keeps its OWN source range, so the recursive
    // `handle_jsx_element` calls below still transform it in place: `_rp` on its
    // props, nested `_tpl`. Emitting SLICED text instead silently froze every signal-driven prop under a templatized
    // skeleton (6/26 on `ui-showcase-regression` on the JS side), because a
    // slice is taken before those transformations exist and the walk never
    // revisits the subtree.
    let parts: Vec<&str> = braced.split(HOLE_SENTINEL).collect();
    // parts = [seg0, idx0, seg1, idx1, …, segN] — odd entries are hole indices.
    // Holes must appear in source order, each once, for the bracketing to be
    // well-formed. Checked BEFORE any edit is added, so a bail leaves no
    // half-emitted template behind. Mirrors jsx.ts.
    let mut order: Vec<Span> = Vec::new();
    let mut cursor = start;
    let mut i = 1;
    while i < parts.len() {
        let idx: usize = match parts[i].parse() {
            Ok(n) => n,
            Err(_) => return false,
        };
        let hole = match holes.get(idx) {
            Some(h) => *h,
            None => return false,
        };
        if hole.start < cursor {
            return false;
        }
        order.push(hole);
        cursor = hole.end;
        i += 2;
    }
    cursor = start;
    for (k, hole) in order.iter().enumerate() {
        ctx.add_replacement(cursor, hole.start, parts[2 * k].to_string());
        cursor = hole.end;
    }
    ctx.add_replacement(cursor, end, parts[parts.len() - 1].to_string());

    // Walk each preserved child so it receives the transformations the
    // template's own replacement no longer covers.
    //
    // `parent_is_jsx` is FALSE for the duration: a hole's text is relocated into
    // a call argument (`_mountChild(<Comp/>, …)`), not left in the JSX child slot
    // it was written in. Every "does this replacement need braces?" decision
    // reads this flag, and answering YES here emitted
    // `_mountChild({__rsCollapse(…)}, __root, null)` — a syntax error, and only
    // for a source using BOTH `templatizeComponentChildren` and
    // `collapseRocketstyle`, which is why it surfaced when the first defaulted
    // on. SAVED and RESTORED rather than reset to a constant: holes nest, and the
    // walk below sets the flag TRUE again for the hole's own children.
    let old_parent_is_jsx = ctx.parent_is_jsx;
    ctx.parent_is_jsx = false;
    for hole in &holes {
        if let Some(child) = find_jsx_element_by_span(el, hole.start, hole.end) {
            handle_jsx_element(child, ctx);
        } else if let Some(e) = find_cond_arm_by_span(&el.children, hole.start, hole.end) {
            // A `_cond` arm (`emit_cond_child`): the branch JSX of a conditional
            // child, walked like the rest of that child would have been.
            // Mirrors jsx.ts `walkUnslicedExpr(hole)` on the arm.
            walk_expr_child_unsliced(e, ctx);
        } else if let Some(e) = find_jsx_child_expr_by_span(&el.children, hole.start, hole.end) {
            // An expression child that builds JSX (`process_one_child`): walked
            // like the h() path's unsliced expression child. Its JSX is never
            // the container's direct expression (that bails the template).
            // Mirrors jsx.ts `walkUnslicedExpr(hole)`.
            let h_path = ctx.h_path_holes.contains(&hole.start);
            if h_path {
                ctx.wrapped_jsx_depth += 1;
            }
            walk_expr_child_unsliced(e, ctx);
            if h_path {
                ctx.wrapped_jsx_depth -= 1;
            }
        }
    }
    ctx.parent_is_jsx = old_parent_is_jsx;
    true
}

fn has_bail_attr(el: &JSXElement, is_root: bool) -> bool {
    let mut saw_spread = false;
    // Something before the spread that the spread cannot simply overwrite.
    let mut saw_binding = false;
    for attr in &el.opening_element.attributes {
        // JSX object semantics: the LAST write of a name is the only one, so
        // only plain values may precede a template's spread and nothing may
        // follow it. Bail to h(), which is correct by construction. Mirrors
        // `hasBailAttr` in `src/jsx.ts`.
        if saw_spread {
            return true;
        }
        match attr {
            JSXAttributeItem::SpreadAttribute(sp) => {
                // A spread that builds JSX is walked on the h() path (#4797).
                if !is_root || saw_binding || contains_jsx_in_expr(&sp.argument) {
                    return true;
                }
                saw_spread = true;
            }
            JSXAttributeItem::Attribute(a) => {
                // A NAMESPACED name (`xlink:href`) is NOT a bail any more: every
                // reader in this backend goes through `jsx_attr_name`, so the
                // qualified name reaches the static bake, the dynamic `_setAttr`
                // call and the prescan alike. The bail that stood here shipped as
                // the safe half of the fix; it cost the element its template AND
                // landed on an `h()` path that was itself wrong for the dynamic
                // case (`setAttribute('xlink:href')` writes a NULL-namespace
                // attribute an SVG `<use>` ignores — measured `bbox.width == 0`
                // in Chromium). The namespace is now resolved in the runtime, so
                // both paths agree. Mirrors `hasBailAttr` in `src/jsx.ts`.
                let name = jsx_attr_name(&a.name);
                // An element that an earlier compile handed to `_liveSpread`.
                if name.starts_with("_spread") {
                    return true;
                }
                // A `key` too: a spread may carry its own, and the JSX
                // runtime's precedence between the two is not something a
                // template reproduces.
                if matches!(&a.value, Some(JSXAttributeValue::ExpressionContainer(_)))
                    || name == "style"
                    || name == "key"
                {
                    saw_binding = true;
                }
                if name == "key" {
                    // KEYED ELEMENTS (see `template_key_text`). A nested
                    // element's key has no reader — its parent is a DOM
                    // element, which never reconciles its children — so it is
                    // dropped, as SSR already drops it. A root's key rides on
                    // the item (`_tpl`'s fourth argument) when it can be
                    // emitted exactly; otherwise the element keeps the h()
                    // path. Mirrors `hasBailAttr` in `src/jsx.ts`.
                    if is_root && !key_attr_templatable(a) {
                        return true;
                    }
                    continue;
                }
                if is_tpl_property_only_attr(&name) {
                    return true;
                }
                if runtime_only_attr(a, &name) {
                    return true;
                }
                // A non-handler, non-ref attribute value that BUILDS JSX: the
                // template emit slices it into its bind code, where the JSX gets
                // no JSX rules (#4797). The h() path walks it; handlers and refs
                // stay sliced. Mirrors `hasBailAttr` in `src/jsx.ts`.
                if name == "ref" || is_event_handler(&name) {
                    continue;
                }
                if let Some(JSXAttributeValue::ExpressionContainer(c)) = &a.value {
                    if let Some(e) = jsx_expr_as_expression(&c.expression) {
                        if contains_jsx_in_expr(e) {
                            return true;
                        }
                    }
                }
            }
        }
    }
    // A spread's own `children` fill an element written without any.
    saw_spread && meaningful_child_count(el) == 0
}

/// Count of children that survive JSX whitespace elision.
fn meaningful_child_count(el: &JSXElement) -> usize {
    el.children
        .iter()
        .filter(|c| match c {
            JSXChild::Text(t) => !clean_jsx_text(t.value.as_str()).is_empty(),
            _ => true,
        })
        .count()
}

/// Can a template ROOT's `key` be emitted exactly as `_tpl`'s fourth argument?
/// A JSX string carrying `&` cannot (oxc keeps entities literal, esbuild
/// decodes them), nor can an expression holding JSX (the slice skips the walk
/// it would need) or a valueless `key`. Mirrors `templateKeyText` in
/// `src/jsx.ts`.
fn key_attr_templatable(a: &JSXAttribute) -> bool {
    match &a.value {
        Some(JSXAttributeValue::StringLiteral(s)) => !js_text(s.value).contains('&'),
        Some(JSXAttributeValue::ExpressionContainer(c)) => {
            jsx_expr_as_expression(&c.expression).map_or(false, |e| !contains_jsx_in_expr(e))
        }
        _ => false,
    }
}

/// The source text of a template root's `key` — copied VERBATIM, as the h()
/// path leaves it (no signal auto-call, no prop inlining) and evaluated where
/// the h() path evaluates it, when the item is created — or `None` for an
/// unkeyed root. The LAST `key` wins, as in a JSX props object. Mirrors
/// `rootKeyArg` / `templateKeyText` in `src/jsx.ts`.
fn template_root_key_text(el: &JSXElement, ctx: &Ctx) -> Option<String> {
    let mut text = None;
    for attr in &el.opening_element.attributes {
        let JSXAttributeItem::Attribute(a) = attr else { continue };
        if jsx_attr_name(&a.name) != "key" {
            continue;
        }
        text = match &a.value {
            _ if !key_attr_templatable(a) => None,
            Some(JSXAttributeValue::StringLiteral(s)) => Some(escape_js_string(&js_text(s.value))),
            Some(JSXAttributeValue::ExpressionContainer(c)) => {
                jsx_expr_as_expression(&c.expression).map(|e| ctx.slice(e.span()).to_string())
            }
            _ => None,
        };
    }
    text
}

/// `template_root_key_text` for a late element. The content of a component can be hidden until
/// there is something to read, `<Show when={user}><p key={user().id}>`, so its key is a function
/// that the item calls when somebody asks for the key. A counter is taken where the JSX stands.
/// Mirrors jsx.ts `lateKeyArg`.
fn late_key_text(el: &JSXElement, ctx: &mut Ctx) -> Option<String> {
    let text = template_root_key_text(el, ctx)?;
    let value = el.opening_element.attributes.iter().rev().find_map(|attr| match attr {
        JSXAttributeItem::Attribute(a) if jsx_attr_name(&a.name) == "key" => Some(&a.value),
        _ => None,
    });
    let Some(Some(JSXAttributeValue::ExpressionContainer(c))) = value else { return Some(text) };
    let Some(expr) = jsx_expr_as_expression(&c.expression) else { return Some(text) };
    let is_plain = matches!(expr, Expression::Identifier(_)) || expr.is_literal();
    if is_plain || !late_facts(ctx).of_component.contains(&el.span.start) {
        return Some(text);
    }
    let mut changes = ChangesVariable(false);
    changes.visit_expression(expr);
    let names = if changes.0 { Some(Vec::new()) } else { take_as(Part::Expr(expr), el.span.start, true, ctx) };

    Some(if names.as_ref().is_some_and(|names| names.is_empty()) { text } else { handed(&text, &names, 0).0 })
}

/// `key={n++}`. Mirrors jsx.ts `changesVariable`.
struct ChangesVariable(bool);

impl<'a> Visit<'a> for ChangesVariable {
    fn visit_update_expression(&mut self, _: &UpdateExpression<'a>) {
        self.0 = true;
    }
    fn visit_assignment_expression(&mut self, _: &AssignmentExpression<'a>) {
        self.0 = true;
    }
}

/// Props the h() path writes as a DOM PROPERTY with no content attribute under
/// the prop's own (lowercased) name — inner content (`innerHTML`, sanitized on
/// the h() path), the two that replace the element itself (refused there), the
/// `default*` reset values, attribute-less media state, and the two dashed
/// attributes. The template can only produce an attribute under
/// the JSX spelling (`innerHTML={x()}` wrote an `innerhtml` attribute, #4473),
/// so an element carrying one bails to h(). Mirrors `TPL_PROPERTY_ONLY_ATTRS`
/// in `src/jsx.ts`.
fn is_tpl_property_only_attr(name: &str) -> bool {
    matches!(
        name,
        // Content written as a prop: the JSX runtime puts it into the element.
        "children"
            | "innerHTML"
            | "textContent"
            | "innerText"
            | "outerHTML"
            | "outerText"
            | "defaultValue"
            | "defaultChecked"
            | "defaultSelected"
            | "defaultMuted"
            | "currentTime"
            | "playbackRate"
            | "defaultPlaybackRate"
            | "volume"
            | "srcObject"
            | "acceptCharset"
            | "httpEquiv"
    )
}

/// The ONE tag rule (#4368), mirroring the JS backend's `isComponentTag`: an
/// identifier tag names a component unless its first character is an ASCII
/// lowercase letter (`is_lower_case`) — the downstream JSX transforms' rule.
fn is_component_tag(tag: &str) -> bool {
    !tag.is_empty() && !is_lower_case(tag)
}

/// Is this JSX element a COMPONENT? Mirrors the JS backend's
/// `isComponentElement`: a member tag (`<m.X>`, `<Ctx.Provider>`,
/// `<motion.div>`, `<this.X>`) always is; an identifier tag by
/// `is_component_tag`; a namespaced tag (`<svg:a>`) is not.
fn is_component_element(el: &JSXElement) -> bool {
    match &el.opening_element.name {
        JSXElementName::Identifier(id) => is_component_tag(id.name.as_str()),
        JSXElementName::IdentifierReference(id) => is_component_tag(id.name.as_str()),
        JSXElementName::MemberExpression(_) => true,
        _ => false,
    }
}

/// A JSX child this template may ABSORB as a mounted component
/// (`templatize_component_children`) rather than bail on. Mirrors the JS
/// backend's `isAbsorbableComponentChild`.
///
/// Deliberately NOT name-filtered: `<For>` / `<Show>` are ordinary components
/// here. Excluding control-flow by name would only paper over the shapes the
/// repo happens to gate and leave the general one.
fn is_absorbable_component_child(el: &JSXElement) -> bool {
    match &el.opening_element.name {
        // A member / namespaced tag (`<Ctx.Provider/>`, `<svg:a/>`) is never a
        // DOM element — `jsx_tag_name` reports "" for it, so the uppercase test
        // alone would misread it as "not a component".
        JSXElementName::Identifier(id) => is_component_tag(id.name.as_str()),
        JSXElementName::IdentifierReference(id) => is_component_tag(id.name.as_str()),
        _ => true,
    }
}

/// Does this child list absorb its COMPONENT children into the enclosing
/// template? Mirrors `absorbsComponentChildren` in the JS backend.
///
/// The absorbable shape is `[element*][component+]`: at least one component,
/// every component in one contiguous TRAILING run, and nothing but baked
/// ELEMENTS before it — exactly the set whose components can be appended in
/// source order. Every other shape bails the element to `h()`; see the JS
/// backend for why the `<!>` placeholder alternative cost the page its nodes.
fn absorbs_component_children(children: &[JSXChild]) -> bool {
    // 0 = element, 1 = component, 2 = other (text / expression).
    let mut kinds: Vec<u8> = Vec::new();
    fn collect(kids: &[JSXChild], kinds: &mut Vec<u8>) {
        for child in kids {
            match child {
                JSXChild::Text(text) => {
                    if !clean_jsx_text(text.value.as_str()).is_empty() {
                        kinds.push(2);
                    }
                }
                JSXChild::Element(el) => {
                    kinds.push(if is_absorbable_component_child(el) { 1 } else { 0 });
                }
                JSXChild::ExpressionContainer(c) => {
                    if jsx_expr_as_expression(&c.expression).is_some() {
                        kinds.push(2);
                    }
                }
                JSXChild::Fragment(frag) => collect(&frag.children, kinds),
                _ => {}
            }
        }
    }
    collect(children, &mut kinds);
    let Some(first) = kinds.iter().position(|k| *k == 1) else {
        return false;
    };
    kinds[..first].iter().all(|k| *k == 0) && kinds[first..].iter().all(|k| *k == 1)
}

/// Is `el` in SVG/MathML content by its JSX ancestry (`collect_foreign_content`)?
/// Mirrors jsx.ts `inForeignContent`.
fn in_foreign_content(el: &JSXElement, ctx: &Ctx) -> bool {
    ctx.foreign_elements.contains(&el.span().start)
}

/// Whether the children of a `<title>` or a `<textarea>` need no comment to mark
/// a place between them: text, one expression, or a mix that fuses. Mirrors JS
/// `holdsOneText`. Without `ctx` a mix counts as one that does not fuse.
fn holds_one_text(el: &JSXElement, ctx: Option<&mut Ctx>) -> bool {
    let mut expressions = 0;
    let mut texts = 0;
    for child in &el.children {
        match child {
            JSXChild::Text(text) => {
                if !clean_jsx_text(text.value.as_str()).is_empty() {
                    texts += 1;
                }
            }
            JSXChild::ExpressionContainer(container) => {
                if let Some(expr) = jsx_expr_as_expression(&container.expression) {
                    if contains_jsx_in_expr(expr) {
                        return false;
                    }
                    expressions += 1;
                }
            }
            _ => return false,
        }
    }
    expressions == 0 || expressions + texts == 1 || ctx.is_some_and(|ctx| fuse_text_children_probe(el, ctx))
}

/// `foreign`: `el` sits in SVG/MathML content, so an HTML breakout tag in it
/// (below an h() SVG host too) keeps the h() path.
fn template_element_count(el: &JSXElement, is_root: bool, tpl_components: bool, foreign: bool, mut ctx: Option<&mut Ctx>) -> i32 {
    let tag = jsx_tag_name(el);
    if tag.is_empty() || !is_lower_case(tag) {
        return -1;
    }
    if has_bail_attr(el, is_root) {
        return -1;
    }
    // The bind callback is a plain arrow: an `await`/`yield` anywhere in the
    // tree keeps the h() path. Root only: its walk covers every descendant.
    if is_root && element_contains_suspension(el, true) {
        return -1;
    }
    if is_self_closing(el) {
        return 1;
    }
    // Raw-text content never decodes a baked entity; a void element with
    // children parses them as siblings. Both keep the h() path (mirrors JS).
    if (is_raw_text_element(tag) || is_void_element(tag)) && !el.children.is_empty() {
        return -1;
    }
    if is_text_only_element(tag) && !holds_one_text(el, ctx.as_deref_mut()) {
        return -1;
    }
    // A child the parser would move out of SVG/MathML content keeps the h()
    // path, which builds it in place (mirrors JS `foreignChildrenBreakOut`).
    let inner = children_foreign(el, tag, foreign);
    if foreign_children_break_out(el, tag, inner) {
        return -1;
    }
    let mut count = 1;
    // Decided ONCE per element and threaded down, including through fragment
    // children — a fragment flattens into its enclosing element's child list.
    let absorb = tpl_components && absorbs_component_children(&el.children);
    for child in &el.children {
        let c = count_child_for_template(child, absorb, tpl_components, inner, ctx.as_deref_mut());
        if c == -1 {
            return -1;
        }
        count += c;
    }
    count
}

/// `absorb_components` is the ENCLOSING ELEMENT's absorb verdict; `tpl_components`
/// is the OPTION, which a nested element needs in order to compute its own. They
/// are not interchangeable — passing the verdict down as the option would let one
/// element's child list decide its grandchildren's.
fn count_child_for_template(
    child: &JSXChild,
    absorb_components: bool,
    tpl_components: bool,
    foreign: bool,
    ctx: Option<&mut Ctx>,
) -> i32 {
    match child {
        JSXChild::Text(_) => 0,
        JSXChild::Element(el) => {
            // A COMPONENT child no longer bails the whole element: it is mounted
            // into the clone by the bind, contributing no baked elements of its
            // own. Mirrors `countChildForTemplate` in the JS backend.
            if absorb_components && is_absorbable_component_child(el) {
                return 0;
            }
            template_element_count(el, false, tpl_components, foreign, ctx)
        }
        JSXChild::ExpressionContainer(c) => match &c.expression {
            JSXExpression::EmptyExpression(_) => 0,
            _ => {
                if let Some(expr) = jsx_expr_as_expression(&c.expression) {
                    // Direct static JSX element/fragment child (`{<span/>}`) →
                    // keep the static-hoist path (bail). An expression that
                    // CONTAINS JSX but isn't directly one (`{c ? <A/> : <B/>}`,
                    // `{n && <List/>}`, `.map(x => <li/>)`) → templatable via
                    // `_mountSlot`, so the wrapper keeps the `_tpl` fast path.
                    if matches!(expr, Expression::JSXElement(_) | Expression::JSXFragment(_)) {
                        -1
                    } else {
                        0
                    }
                } else {
                    0
                }
            }
        },
        JSXChild::Fragment(frag) => {
            template_fragment_count(frag, absorb_components, tpl_components, foreign, ctx)
        }
        _ => -1,
    }
}

fn template_fragment_count(
    frag: &JSXFragment,
    absorb_components: bool,
    tpl_components: bool,
    foreign: bool,
    mut ctx: Option<&mut Ctx>,
) -> i32 {
    let mut count = 0;
    for child in &frag.children {
        let c = count_child_for_template(child, absorb_components, tpl_components, foreign, ctx.as_deref_mut());
        if c == -1 {
            return -1;
        }
        count += c;
    }
    count
}

// ─── Build template call ─────────────────────────────────────────────────────

// Two-phase emission (PZ-08 fix; mirrors `jsx.ts:buildTemplateCall`
// byte-for-byte). `ref_lines` (phase 1) holds every PRISTINE-CLONE node
// capture: element ref walks (`const __eN = …`), sole-text captures
// (`const __tN = X.firstChild`), and hoisted placeholder consts
// (`const __pN = <walk>`) for `_mountSlot` placeholder args +
// `replaceChild` targets. `bind_lines` (phase 2) holds every MUTATION/
// binding in source order. The body emits ref_lines THEN bind_lines, so
// every DOM position is captured before any mutation runs — `_mountSlot`
// removes its `<!>` placeholder and inserts content + a `<!--pyreon-->`
// marker (net sibling-count delta ≠ 0), so a walk evaluated AFTER it
// landed on the wrong node. Phase-2 ops are identity-based, hence
// order-independent w.r.t. sibling structure.
struct TemplateBuilder {
    ref_lines: Vec<String>,
    bind_lines: Vec<String>,
    disposer_names: Vec<String>,
    reactive_bind_exprs: Vec<String>,
    /// Lines in `bind_lines` that 0.59 had below the content (see `places_calls_above`).
    attribute_lines: Vec<String>,
    needs_render_effect: bool,
    /// The template's REF TAIL (#4764), post-order, emitted after every
    /// binding. Mirrors `jsx.ts:refTail`.
    ref_tail: Vec<String>,
    /// The disposer the last spread attribute captured. Mirrors `jsx.ts:spreadDisp`.
    spread_disp: Option<String>,
    var_idx: u32,
    disp_idx: u32,
    placeholder_idx: u32,
    /// Ref var / accessor string -> its fully-expanded walk from `__root`.
    /// Mirrors `jsx.ts:canonicalOf` — see the long note there for why the walk
    /// memoization needs two maps.
    canonical_of: FxHashMap<String, String>,
    /// Fully-expanded walk -> the phase-1 const that already holds that node.
    /// Mirrors `jsx.ts:capturedRefs`.
    captured_refs: FxHashMap<String, String>,
    needs_bind_text: bool,
    needs_bind_prop: bool,
    needs_bind_direct: bool,
    needs_apply_props: bool,
    needs_mount_slot: bool,
    needs_cond: bool,
    needs_mount_child: bool,
    needs_bind: bool,
    needs_bind_poly: bool,
    needs_set_child: bool,
    needs_set_child_at: bool,
    needs_after_content: bool,
    /// Where a custom element's live attributes leave what is to run after its content.
    /// Mirrors jsx.ts `later`.
    later: Option<Vec<String>>,
    needs_cx: bool,
    needs_set_style: bool,
    needs_set_style_once: bool,
    needs_set_class: bool,
    needs_set_attr: bool,
    needs_set_value: bool,
    needs_set_prop: bool,
    needs_set_prop_static: bool,
    needs_set_attr_static: bool,
    needs_set_class_static: bool,
    needs_set_html_static: bool,
    needs_set_html: bool,
    needs_set_text: bool,
    needs_ref: bool,
    /// Preserved holes — absorbed COMPONENT children whose source range must
    /// survive into the output so the walk can transform them in place. Each is
    /// represented in the generated body by a `HOLE_SENTINEL`-delimited index
    /// that `try_template_emit` splits on; NUL can't occur in the source text
    /// the body is built from. Mirrors `jsx.ts:holeNodes` / `registerHole`.
    hole_spans: Vec<Span>,
    /// Built by its mount, not where it stands (jsx.ts `isMountedAtOnce`).
    late: bool,
    /// Its root: where it starts, and whether it has a key.
    root: (u32, bool),
    /// What a late template could take where the JSX stands: its plain values,
    /// and every hole. `early` says that one of them has to be.
    values: Vec<HandedValue>,
    early: bool,
}

/// A value of a template: its text in place, or its argument and what stands for it.
struct HandedValue {
    text: String,
    arg: String,
    used: String,
}

impl TemplateBuilder {
    fn new() -> Self {
        TemplateBuilder {
            ref_lines: Vec::new(),
            bind_lines: Vec::new(),
            disposer_names: Vec::new(),
            reactive_bind_exprs: Vec::new(),
            attribute_lines: Vec::new(),
            needs_render_effect: false,
            ref_tail: Vec::new(),
            spread_disp: None,
            var_idx: 0,
            disp_idx: 0,
            placeholder_idx: 0,
            canonical_of: FxHashMap::default(),
            captured_refs: FxHashMap::default(),
            needs_bind_text: false,
            needs_bind_prop: false,
            needs_bind_direct: false,
            needs_apply_props: false,
            needs_mount_slot: false,
            needs_cond: false,
            needs_mount_child: false,
            needs_bind: false,
            needs_bind_poly: false,
            needs_set_child: false,
            needs_set_child_at: false,
            needs_after_content: false,
            later: None,
            needs_cx: false,
            needs_set_style: false,
            needs_set_style_once: false,
            needs_set_class: false,
            needs_set_attr: false,
            needs_set_value: false,
            needs_set_prop: false,
            needs_set_prop_static: false,
            needs_set_attr_static: false,
            needs_set_class_static: false,
            needs_set_html_static: false,
            needs_set_html: false,
            needs_set_text: false,
            needs_ref: false,
            hole_spans: Vec::new(),
            late: false,
            root: (0, false),
            values: Vec::new(),
            early: false,
        }
    }

    /// `is_function`: the text is a function already, so it runs later. Mirrors
    /// jsx.ts `takeEarly`.
    fn take_early(&mut self, text: String, part: Part, is_function: bool, ctx: &mut Ctx) -> String {
        if !self.late {
            return text;
        }
        let how = if is_function { None } else { take_late(part, self.root.0, self.root.1, ctx) };
        if how.is_none() && !text.contains(HOLE_SENTINEL) {
            return text;
        }
        self.early |= how.is_some();
        let is_taken = is_function || (how.is_none() && !part_can_change(part, ctx));
        let how = if is_taken { Some(Vec::new()) } else { how };
        let (arg, used) = handed(&text, &how, self.values.len());
        self.values.push(HandedValue { text, arg, used });
        format!("{}{}{}", VALUE_SENTINEL, self.values.len() - 1, VALUE_SENTINEL)
    }

    /// Register an absorbed COMPONENT child's source range as a preserved hole
    /// and return its sentinel marker for the generated body.
    /// Mirrors `jsx.ts:registerHole`.
    fn register_hole(&mut self, span: Span) -> String {
        self.hole_spans.push(span);
        format!("{}{}{}", HOLE_SENTINEL, self.hole_spans.len() - 1, HOLE_SENTINEL)
    }

    fn next_var(&mut self) -> String {
        let name = format!("__e{}", self.var_idx);
        self.var_idx += 1;
        name
    }

    fn next_disp(&mut self) -> String {
        let name = format!("__d{}", self.disp_idx);
        self.disp_idx += 1;
        self.disposer_names.push(name.clone());
        name
    }

    /// A static-position setter that may start a live binding returns its
    /// disposer, owned by the template's cleanup (#5182 review). Mirrors the
    /// JS backend's `pushStaticSetter`.
    fn push_static_setter(&mut self, call: String, may_bind: bool) {
        if may_bind {
            let d = self.next_disp();
            self.bind_lines.push(format!("const {} = {}", d, call));
        } else {
            self.bind_lines.push(call);
        }
    }

    fn next_writer_var(&mut self) -> String {
        let name = format!("__w{}", self.var_idx);
        self.var_idx += 1;
        name
    }
    fn next_text_var(&mut self) -> String {
        let name = format!("__t{}", self.var_idx);
        self.var_idx += 1;
        name
    }

    fn next_placeholder_var(&mut self) -> String {
        let name = format!("__p{}", self.placeholder_idx);
        self.placeholder_idx += 1;
        name
    }

    /// Resolve a `parent_ref` (var name, chained string, or raw walk) to its
    /// full walk. Mirrors `jsx.ts:canonicalBase`.
    fn canonical_base(&self, parent_ref: &str) -> String {
        self.canonical_of
            .get(parent_ref)
            .cloned()
            .unwrap_or_else(|| parent_ref.to_string())
    }

    /// Strength-reduce a fully-expanded walk onto the longest prefix a phase-1
    /// const already holds. Returns `(expr, sibling_hops)` — hops counted AFTER
    /// shortening, which is what the indexed-getter cutoff is measured against.
    /// Mirrors `jsx.ts:chainFromCaptured`.
    fn chain_from_captured(&self, canonical: &str) -> (String, usize) {
        if let Some(exact) = self.captured_refs.get(canonical) {
            return (exact.clone(), 0);
        }
        // `canonical` is a COMPACT walk (see `canonical_walk`): `root/c0/e37`.
        // The candidates are the walk's structural prefixes, longest first —
        // the same set and order the former dotted string split produced:
        // earlier siblings at the deepest level (nearest first), then that
        // level's parent, then up. `levels` collects the walk below the
        // current scan point so the shortened expression can be rendered.
        let mut levels: Vec<(bool, usize)> = Vec::new();
        let mut cur = canonical;
        while let Some(slash) = cur.rfind('/') {
            let parent = &cur[..slash];
            let seg = &cur[slash + 1..];
            let mixed = seg.as_bytes()[0] == b'c';
            let k: usize = seg[1..].parse().unwrap_or(0);
            let mut j = k;
            while j > 0 {
                j -= 1;
                let key = format!("{}/{}{}", parent, if mixed { 'c' } else { 'e' }, j);
                if let Some(held) = self.captured_refs.get(&key) {
                    let mut out = held.clone();
                    let next = if mixed { ".nextSibling" } else { ".nextElementSibling" };
                    for _ in 0..(k - j) {
                        out.push_str(next);
                    }
                    let hops = (k - j) + render_levels(&mut out, &levels);
                    return (out, hops);
                }
            }
            levels.push((mixed, k));
            if let Some(held) = self.captured_refs.get(parent) {
                let mut out = held.clone();
                let hops = render_levels(&mut out, &levels);
                return (out, hops);
            }
            cur = parent;
        }
        let mut out = cur.to_string();
        let hops = render_levels(&mut out, &levels);
        (out, hops)
    }

    /// Emit a phase-1 capture: `const <var> = <expr>`, and record that the var
    /// now holds `canonical` so later walks can chain from it. `expr` is passed
    /// in rather than re-derived — `child_node_accessor` is the single place
    /// that decides which shortening wins. Mirrors `jsx.ts:captureRef`.
    fn capture_ref(&mut self, var_name: String, expr: &str, canonical: String) -> String {
        self.ref_lines.push(format!("const {} = {}", var_name, expr));
        self.canonical_of.insert(var_name.clone(), canonical.clone());
        self.captured_refs.entry(canonical).or_insert_with(|| var_name.clone());
        var_name
    }

    /// Capture a placeholder/replace-target walk as a phase-1 const so the
    /// walk resolves against the pristine clone (before any `_mountSlot`
    /// mutated the child list). Returns the const name for the phase-2 op.
    /// Mirrors `jsx.ts:hoistPlaceholderRef`.
    fn hoist_placeholder_ref(&mut self, parent_ref: &str, child_node_idx: usize) -> String {
        let expr = child_node_accessor_tb(self, parent_ref, child_node_idx, true);
        let canonical = self.canonical_base(&expr);
        let p = self.next_placeholder_var();
        self.capture_ref(p, &expr, canonical)
    }
}

enum FlatChild<'a> {
    Text(String),
    Element(&'a JSXElement<'a>, usize), // node + elemIdx
    Expression(&'a Expression<'a>),
    /// A COMPONENT child absorbed into this template
    /// (`templatize_component_children`). Contributes NO static HTML when
    /// nothing static follows it — it is appended into the clone — and a `<!>`
    /// placeholder otherwise.
    Component(&'a JSXElement<'a>),
}

fn build_template_call(
    el: &JSXElement,
    ctx: &mut Ctx,
    holes_out: &mut Vec<Span>,
    late: bool,
) -> Option<String> {
    let mut tb = TemplateBuilder::new();
    tb.late = late;
    tb.root = (el.span.start, template_root_key_text(el, ctx).is_some());
    let html = process_element(el, "__root", &mut tb, ctx)?;

    if tb.needs_bind_text {
        ctx.needs_bind_text_import = true;
    }
    if tb.needs_bind_prop {
        ctx.needs_bind_prop_import = true;
    }
    if tb.needs_bind_direct {
        ctx.needs_bind_direct_import = true;
    }
    if tb.needs_cx {
        ctx.needs_cx_import = true;
    }
    if tb.needs_set_style_once {
        ctx.needs_set_style_once_import = true;
    }
    if tb.needs_set_style {
        ctx.needs_set_style_import = true;
    }
    if tb.needs_set_class {
        ctx.needs_set_class_import = true;
    }
    if tb.needs_set_value {
        ctx.needs_set_value_import = true;
    }
    if tb.needs_set_prop {
        ctx.needs_set_prop_import = true;
    }
    if tb.needs_set_prop_static {
        ctx.needs_set_prop_static_import = true;
    }
    if tb.needs_set_attr_static {
        ctx.needs_set_attr_static_import = true;
    }
    if tb.needs_set_class_static {
        ctx.needs_set_class_static_import = true;
    }
    if tb.needs_set_html_static {
        ctx.needs_set_html_static_import = true;
    }
    if tb.needs_set_html {
        ctx.needs_set_html_import = true;
    }
    if tb.needs_set_text {
        ctx.needs_set_text_import = true;
    }
    if tb.needs_ref {
        ctx.needs_ref_import = true;
    }
    if tb.needs_set_attr {
        ctx.needs_set_attr_import = true;
    }
    if tb.needs_apply_props {
        ctx.needs_apply_props_import = true;
    }
    if tb.needs_mount_slot {
        ctx.needs_mount_slot_import = true;
    }
    if tb.needs_cond {
        ctx.needs_cond_import = true;
    }
    if tb.needs_mount_child {
        ctx.needs_mount_child_import = true;
    }
    if tb.needs_bind_poly {
        ctx.needs_bind_poly_import = true;
    }
    if tb.needs_set_child {
        ctx.needs_set_child_import = true;
    }
    if tb.needs_after_content {
        ctx.needs_after_content_import = true;
    }
    if tb.needs_set_child_at {
        ctx.needs_set_child_at_import = true;
    }

    let escaped = html.replace('\\', "\\\\").replace('"', "\\\"");

    if !tb.reactive_bind_exprs.is_empty() {
        tb.needs_bind = true;
        let combined_name = tb.next_disp();
        let combined_body = tb.reactive_bind_exprs.join("; ");
        tb.bind_lines
            .push(format!("const {} = _bind(() => {{ {} }})", combined_name, combined_body));
    }
    if tb.needs_render_effect {
        ctx.needs_render_effect_import = true;
    }
    // An attribute may show what a call in the content changes, when that stands above.
    if !tb.attribute_lines.is_empty() && file_elements(ctx).places_calls_above(el.span.start) {
        let lines = std::mem::take(&mut tb.attribute_lines);
        tb.bind_lines.retain(|line| !lines.contains(line));
        tb.bind_lines.extend(lines);
    }
    let mut ref_tail = std::mem::take(&mut tb.ref_tail);
    tb.bind_lines.append(&mut ref_tail);

    if tb.needs_bind {
        ctx.needs_bind_import = true;
    }

    holes_out.extend(tb.hole_spans.iter().copied());

    // Third `_tpl` argument, a bit set: 1 = a component child that may be
    // re-mounted, 2 = rooted at a bare SVG element (see `is_svg_root_tag`), 4 =
    // rooted at a bare MathML element (see `is_mathml_root_tag`), 8 = behind
    // something in the root fragment, 64 = rooted at a tag HTML shares with SVG, 128 =
    // one of these that is built here for a place in HTML.
    //
    // A KEYED root passes its key as the fourth argument and is always
    // re-mountable: the item is a value handed to a reconciler (a keyed
    // `.map()`) or to a component reading child keys, and both decide WHEN it
    // mounts. A keyed `.map()` re-runs its callback for every row on each
    // change and mounts only the new keys, so the item must not clone until
    // its mount — the re-mountable item builds on first use. Mirrors jsx.ts.
    let key_text = late_key_text(el, ctx);
    let is_late = key_text.is_some() || (late && !is_built_here(el, ctx));
    let is_behind = !is_late && late_facts(ctx).behind.contains(&el.span.start);
    let ns_flag = root_flag(el, ctx);
    let is_html = !is_late && ns_flag == TPL_PLACED && is_shown_in_html(el, ctx);
    let tpl_flags = (if is_late { 1 } else if is_behind { 8 } else { 0 }) | (if is_html { TPL_SHOWN_IN_HTML } else { ns_flag });
    let mut flags_arg = if tpl_flags != 0 { format!(", {}", tpl_flags) } else { String::new() };
    if let Some(k) = &key_text {
        flags_arg.push_str(", ");
        flags_arg.push_str(k);
    }

    if tb.ref_lines.is_empty() && tb.bind_lines.is_empty() && tb.disposer_names.is_empty() {
        return Some(format!("_tpl(\"{}\", () => null{})", escaped, flags_arg));
    }

    // Phase 1 (pristine-clone ref captures) BEFORE phase 2 (mutations/
    // bindings) — see the TemplateBuilder header comment.
    //
    // Append `;` to every line so ASI can't merge consecutive
    // statements when the next line starts with `(`, `[`, etc. Mirror of
    // the JS-fallback fix in `src/jsx.ts`. Concrete bug shape pre-fix:
    // a child element with `has_dynamic=true` emits
    // `const __e0 = __root.children[N]` followed by a ref-callback line
    // `((el) => { x = el })(__e0)`. JS does NOT insert ASI here because
    // `__root.children[N]((el) => ...)` is a valid expression, so the
    // parser merges them into one function call:
    //   `const __e0 = __root.children[N]((el) => ...)(__e0)`
    // — calling `children[N]` as a function with the arrow as argument,
    // and self-referencing `__e0` before assignment. Adding the `;`
    // terminates each statement deterministically.
    let mut body = tb
        .ref_lines
        .iter()
        .chain(tb.bind_lines.iter())
        .map(|l| format!("  {};", l))
        .collect::<Vec<_>>()
        .join("\n");

    if tb.disposer_names.len() == 1 {
        // Single-binding fast path: return the disposer DIRECTLY instead of
        // allocating a wrapper closure `() => { d() }` per template instance.
        // `_bind`/`_bindText`/`_bindDirect` always return a disposer function
        // (never null), so this is equivalent minus one closure allocation per
        // instance (per row under `<For>` for the dominant reactive-text shape).
        body.push_str(&format!("\n  return {}", tb.disposer_names[0]));
    } else if !tb.disposer_names.is_empty() {
        // A runtime helper builds the combined cleanup, NOT an arrow here: an
        // arrow created inside the bind function chains its context to the
        // component function's, so it kept the component's props and captured
        // locals alive for the template's lifetime (runtime-dom `_dispose2`).
        let n = tb.disposer_names.len();
        let names = tb.disposer_names.join(", ");
        if n <= 4 {
            ctx.needs_dispose_import[n - 2] = true;
            body.push_str(&format!("\n  return _dispose{}({})", n, names));
        } else {
            ctx.needs_dispose_import[3] = true;
            body.push_str(&format!("\n  return _disposeN([{}])", names));
        }
    } else {
        body.push_str("\n  return null");
    }

    // All holes go with the values that are taken, so they stay in source order for the walk.
    let body = replace_values(&body, |n| match tb.values.get(n) {
        Some(v) if tb.early => v.used.clone(),
        Some(v) => v.text.clone(),
        None => String::new(),
    });
    let call = format!("_tpl(\"{}\", (__root) => {{\n{}\n}}{})", escaped, body, flags_arg);
    if !tb.early {
        return Some(call);
    }
    Some(hand_over(&call, &tb.values.iter().map(|v| v.arg.clone()).collect::<Vec<_>>()))
}

fn resolve_element_var(
    accessor: &str,
    has_dynamic: bool,
    tb: &mut TemplateBuilder,
) -> String {
    if accessor == "__root" {
        return "__root".to_string();
    }
    if has_dynamic {
        let v = tb.next_var();
        // Pristine-clone capture — phase 1 (see TemplateBuilder header).
        let canonical = tb.canonical_base(accessor);
        tb.capture_ref(v, accessor, canonical)
    } else {
        accessor.to_string()
    }
}

fn attr_is_dynamic(attr: &JSXAttributeItem, tag: &str) -> bool {
    match attr {
        JSXAttributeItem::SpreadAttribute(_) => true,
        JSXAttributeItem::Attribute(a) => {
            let attr_name_owned = jsx_attr_name(&a.name);
            let attr_name: &str = &attr_name_owned;
            {
                // A key is never written to the element (the root's rides on
                // the item), so it needs no element ref. Mirrors jsx.ts.
                if attr_name == "key" {
                    return false;
                }
                if attr_name == "ref" {
                    return true;
                }
                if is_event_handler(attr_name) {
                    return true;
                }
            }
            // `<select value="…">` (plain string form, PZ-09): always emitted
            // as a deferred property bind line (never baked) — the element
            // needs a phase-1 ref. Mirrors jsx.ts:attrIsDynamic.
            // `<textarea value="…">` is the same class (dead content attribute).
            // A string the runtime guard decides on is a bind line too.
            if let Some(JSXAttributeValue::StringLiteral(s)) = &a.value {
                if ((tag == "select" || tag == "textarea") && attr_name == "value")
                    || literal_needs_guard(attr_name, &js_text(s.value))
                {
                    return true;
                }
            }
            match &a.value {
                Some(JSXAttributeValue::ExpressionContainer(c)) => {
                    match &c.expression {
                        JSXExpression::EmptyExpression(_) => false,
                        _ => {
                            jsx_expr_as_expression(&c.expression).map_or(false, |e| {
                                // Aligned with the emit path (mirrors the JS
                                // backend's attrIsDynamic): any shape
                                // static_attr_to_html bakes into the template
                                // (or semantically omits) needs NO element
                                // ref. Only `<select value>` affects the
                                // Some/None classification by name, so the
                                // real attr name + tag are threaded through.
                                // Every other shape is a bind line, a static
                                // one too (`<select value={…}>` (PZ-09), a
                                // literal left to the runtime guard), so the
                                // element needs one.
                                static_attr_to_html(e, attr_name, tag).is_none()
                            })
                        }
                    }
                }
                _ => false,
            }
        }
    }
}

fn children_have_expression(children: &[JSXChild]) -> bool {
    children.iter().any(|c| match c {
        JSXChild::ExpressionContainer(ec) => {
            !matches!(ec.expression, JSXExpression::EmptyExpression(_))
        }
        JSXChild::Fragment(f) => children_have_expression(&f.children),
        _ => false,
    })
}

fn element_has_dynamic(el: &JSXElement, tpl_components: bool) -> bool {
    let tag = jsx_tag_name(el);
    if el
        .opening_element
        .attributes
        .iter()
        .any(|a| attr_is_dynamic(a, tag))
    {
        return true;
    }
    if !is_self_closing(el) {
        // Mirrors the JS backend: looks THROUGH fragments, because a
        // fragment-wrapped expression flattens to a placeholder child of this
        // element at emit time and its phase-2 line needs a phase-1 parent
        // const (see jsx.ts `childrenHaveExpression`).
        if children_have_expression(&el.children) {
            return true;
        }
        // PZ-08: an absorbed component child emits a phase-2 `_mountChild` /
        // `_mountSlot` line, so this element's own ref MUST be a phase-1
        // const. Without this the walk was inlined into the phase-2 line and
        // evaluated AFTER a preceding `_mountSlot` had removed its `<!>`
        // placeholder — the component mounted inside the previous sibling,
        // or into the `<!--pyreon-->` marker where it vanished silently.
        if tpl_components && absorbs_component_child(&el.children) {
            return true;
        }
    }
    false
}

/// Does this FLATTENED child list contain an absorbed COMPONENT? Mirrors
/// `flatten_children`'s fragment recursion at any depth and, like it, does NOT
/// descend into nested ELEMENTS (they own their own refs). Mirrors the JS
/// backend's `absorbsComponentChild`.
fn absorbs_component_child(children: &[JSXChild]) -> bool {
    children.iter().any(|c| match c {
        JSXChild::Element(child) => is_absorbable_component_child(child),
        JSXChild::Fragment(frag) => absorbs_component_child(&frag.children),
        _ => false,
    })
}

/// Mirrors the JS backend's `TPL_HOLE_ATTR` — the mount-hole declaration baked
/// onto a template element whose children are all absorbed COMPONENT children.
/// Byte-for-byte identity with `jsx.ts` is asserted by the native-equivalence
/// suite, which compares the two backends' full emit.
const TPL_HOLE_ATTR_SUFFIX: &str = " data-pyreon-hole";

/// Mirrors the JS backend's `TPL_HTML_ATTR` — declares a template element
/// carrying a `dangerouslySetInnerHTML` binding (emitted EMPTY; the payload
/// arrives via the bind's `_setHtml` line, while the SSR counterpart is FULL),
/// so the hydration adopt verifier accepts its server children instead of
/// reading them as extra elements. Stripped by the runtime at template-parse
/// time. Byte-for-byte identity with `jsx.ts` is asserted by the
/// native-equivalence suite.
const TPL_HTML_ATTR_SUFFIX: &str = " data-pyreon-html";

/// Does this element carry a plain `dangerouslySetInnerHTML` JSX attribute?
fn has_dangerous_html_attr(el: &JSXElement) -> bool {
    el.opening_element.attributes.iter().any(|attr| {
        if let JSXAttributeItem::Attribute(a) = attr {
            return jsx_attr_name(&a.name) == "dangerouslySetInnerHTML";
        }
        false
    })
}

fn process_element(
    el: &JSXElement,
    accessor: &str,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> Option<String> {
    let tag = jsx_tag_name(el);
    if tag.is_empty() {
        return None;
    }
    let has_dyn = element_has_dynamic(el, ctx.templatize_component_children);
    let var_name = resolve_element_var(accessor, has_dyn, tb);
    // Bind lines deferred past this element's children lines (today only
    // `<select value>` — see process_attrs). Appended AFTER process_children
    // so a `_mountSlot`-mounted option list exists before `el.value` runs.
    // Mirrors jsx.ts:processElement.
    let mut deferred_lines: Vec<String> = Vec::new();
    let mut element_refs: Vec<String> = Vec::new();
    let html_attrs = process_attrs(el, &var_name, tag, &mut deferred_lines, &mut element_refs, tb, ctx);
    // Children are processed BEFORE the opening tag is assembled, because
    // whether this element is a mount hole is only known once its children are
    // classified. Bind-line ORDER is unaffected — `process_attrs` has already
    // run — and building the string later is a pure operation. Mirrors
    // jsx.ts:processElement.
    let mut child_html = String::new();
    let mut is_hole = false;
    if !is_self_closing(el) {
        let (ch, hole) = process_children(el, &var_name, accessor, tb, ctx)?;
        child_html = ch;
        is_hole = hole;
    }
    // dangerouslySetInnerHTML declaration (see TPL_HTML_ATTR_SUFFIX). Baked
    // only when the template gives this element NO body of its own — mirrors
    // jsx.ts:processElement's `isHtmlEl` guard.
    let is_html_el = has_dangerous_html_attr(el) && child_html.is_empty() && !is_hole;
    let mut html = format!(
        "<{}{}{}{}>{}",
        tag,
        html_attrs,
        if is_hole { TPL_HOLE_ATTR_SUFFIX } else { "" },
        if is_html_el { TPL_HTML_ATTR_SUFFIX } else { "" },
        child_html
    );
    tb.bind_lines.append(&mut deferred_lines);
    tb.ref_tail.append(&mut element_refs);
    if !is_void_element(tag) {
        html.push_str(&format!("</{}>", tag));
    }
    Some(html)
}

fn process_attrs(
    el: &JSXElement,
    var_name: &str,
    tag: &str,
    deferred_lines: &mut Vec<String>,
    ref_out: &mut Vec<String>,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> String {
    // Duplicate plain attributes: JSX object semantics — the LAST value wins
    // (`<p id="a" id="b">` ≡ props `{id:"a", id:"b"}` → "b"). The template
    // path must dedupe explicitly: baking both into the HTML string hands
    // the decision to the HTML parser, which is FIRST-wins — the opposite
    // semantic. Earlier duplicates are dropped with a warning. Spread
    // attributes are untouched. Mirrors the JS backend's processAttrs.
    let attrs = &el.opening_element.attributes;
    let mut last_plain_idx: std::collections::HashMap<String, usize> =
        std::collections::HashMap::new();
    for (i, attr) in attrs.iter().enumerate() {
        if let JSXAttributeItem::Attribute(a) = attr {
            last_plain_idx.insert(jsx_attr_name(&a.name).into_owned(), i);
        }
    }
    let mut html_attrs = String::new();
    // `ref` lines (a literal `ref` and a spread's `.r()`) go to `ref_out`, the
    // template's ref tail (#4764). Mirrors jsx.ts:processAttrs.
    // Not with a spread, whose place among the attributes counts.
    let sets_late = tag.contains('-') && attrs.iter().all(|a| matches!(a, JSXAttributeItem::Attribute(_)));
    for (i, attr) in attrs.iter().enumerate() {
        if let JSXAttributeItem::Attribute(a) = attr {
            {
                let attr_name = jsx_attr_name(&a.name);
                if last_plain_idx.get(attr_name.as_ref()).copied().unwrap_or(i) > i {
                    let (line, column) = ctx.line_index.locate(a.span.start);
                    ctx.warnings.push(CompilerWarning {
                        message: format!(
                            "Duplicate JSX attribute `{}` — the later occurrence wins (JSX object semantics); this earlier one is ignored.",
                            attr_name
                        ),
                        line,
                        column,
                        code: "duplicate-jsx-attr".to_string(),
                    });
                    continue;
                }
                // `<select value>` (PZ-09; mirrors jsx.ts:processAttrs):
                // capture the bind lines this attr emits (static one-time
                // `el.value = …` set, `_bindDirect`, or selector-subscribe)
                // and DEFER them until after the element's children lines.
                // `select.value` is a PROPERTY whose assignment selects a
                // matching <option> — assigned before the options exist
                // (`_bindDirect`'s eager initial update ran before the
                // children `_mountSlot`), the value was silently dropped and
                // the first option won. With static options (baked into the
                // template HTML) the move is a no-op. The general-reactive
                // form (`reactive_bind_exprs` → the end-of-template combined
                // `_bind`) is structurally last already and needs no deferral.
                //
                // The attributes of a custom element go there too, except
                // listeners. Mirrors jsx.ts:processAttrs.
                let name: &str = attr_name.as_ref();
                let is_late_here = sets_late
                    && !is_event_handler(name)
                    && name != "ref"
                    && !name.ends_with("nnerHTML");
                if is_late_here || (tag == "select" && name == "value") {
                    let before = tb.bind_lines.len();
                    // A live value is worked out where it stands, as on the server, and only
                    // written later. Any other line can move as a whole, but not with JSX in it:
                    // that is a hole, and holes keep their source order.
                    tb.later = is_late_here.then(Vec::new);
                    html_attrs.push_str(&process_one_attr(attr, var_name, tag, tb, ctx));
                    let released = tb.later.take().unwrap_or_default();
                    if !released.is_empty() {
                        deferred_lines.extend(released);
                    } else if !tb.bind_lines[before..].iter().any(|line| line.contains(HOLE_SENTINEL)) {
                        deferred_lines.extend(tb.bind_lines.drain(before..));
                    }
                    continue;
                }
                if attr_name.as_ref() == "ref" {
                    let before = tb.bind_lines.len();
                    html_attrs.push_str(&process_one_attr(attr, var_name, tag, tb, ctx));
                    if tb.bind_lines.len() > before {
                        ref_out.extend(tb.bind_lines.drain(before..));
                    }
                    continue;
                }
            }
        }
        html_attrs.push_str(&process_one_attr(attr, var_name, tag, tb, ctx));
        if let Some(sd) = tb.spread_disp.take() {
            let d = tb.next_disp();
            ref_out.push(format!("const {} = {}.r()", d, sd));
        }
    }
    html_attrs
}

fn process_one_attr(
    attr: &JSXAttributeItem,
    var_name: &str,
    tag: &str,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> String {
    match attr {
        JSXAttributeItem::SpreadAttribute(spread) => {
            let expr_text = slice_dom_spread_arg(&spread.argument, ctx);
            // `_applyProps` RETURNS a cleanup (dispose the
            // spread's reactive bindings + null a spread `ref`) — thread it
            // into the mount lifecycle or it leaks on unmount. Mirror of the JS
            // backend (jsx.ts). See anti-patterns "ref inside a spread on a
            // bare DOM element" + "spread reactive-prop cleanups".
            let d = tb.next_disp();
            // Never a live one (`{...make()}`), see `has_live_spread`.
            tb.needs_apply_props = true;
            let expr_text = tb.take_early(expr_text, Part::Expr(&spread.argument), false, ctx);
            tb.bind_lines
                .push(format!("const {} = _applyProps({}, {}, 1)", d, var_name, expr_text));
            // The spread's `ref` is applied from the ref tail (`.r()`), #4764.
            tb.spread_disp = Some(d);
            String::new()
        }
        JSXAttributeItem::Attribute(a) => {
            let attr_name_owned = jsx_attr_name(&a.name);
            let attr_name: &str = &attr_name_owned;
            if attr_name == "key" {
                return String::new();
            }
            // Special attrs: ref and event handlers
            if attr_name == "ref" {
                emit_ref(a, var_name, tb, ctx);
                return String::new();
            }
            if is_event_handler(attr_name) {
                emit_event_listener(a, attr_name, var_name, tb, ctx);
                return String::new();
            }
            let html_attr_name = jsx_to_html_attr(attr_name);
            attr_initializer_to_html(a, &html_attr_name, var_name, tag, tb, ctx)
        }
    }
}

fn emit_ref(
    attr: &JSXAttribute,
    var_name: &str,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) {
    let expr = match &attr.value {
        Some(JSXAttributeValue::ExpressionContainer(c)) => {
            match jsx_expr_as_expression(&c.expression) {
                Some(e) => e,
                None => return,
            }
        }
        _ => return,
    };
    let expr_text = slice_handler_value(expr, ctx);
    let expr_text = tb.take_early(expr_text, Part::Expr(expr), false, ctx);
    // `_ref` applies the ref as the h() path does and returns the disposer that
    // hands it `null` on unmount (#4390). Mirrors the JS `emitRef`.
    tb.needs_ref = true;
    let d = tb.next_disp();
    tb.bind_lines
        .push(format!("const {} = _ref({}, {})", d, var_name, expr_text));
}

fn emit_event_listener(
    attr: &JSXAttribute,
    attr_name: &str,
    var_name: &str,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) {
    // Translate the JSX-style React attribute name (e.g. `onKeyDown`,
    // `onDoubleClick`) to the canonical DOM event name (`keydown`,
    // `dblclick`).
    //
    // Default rule: drop the `on` prefix and lowercase. Covers most
    // React event-prop conventions because the underlying DOM event name
    // is the lowercased multi-word form (`onKeyDown` → `keydown`,
    // `onMouseEnter` → `mouseenter`, `onPointerLeave` → `pointerleave`,
    // `onAnimationStart` → `animationstart`, etc.).
    //
    // Exceptions live in REACT_EVENT_REMAP — same table as the JS-side
    // fallback in `src/event-names.ts`. When adding a new exception,
    // update BOTH this table AND `event-names.ts:REACT_EVENT_REMAP`.
    //
    // Today exactly one: `onDoubleClick` → `dblclick`. See the JSDoc on
    // `REACT_EVENT_REMAP` in `src/event-names.ts` for the full audit.
    let lowered = if attr_name.len() > 2 {
        attr_name[2..].to_ascii_lowercase()
    } else {
        return;
    };
    let event_name = match lowered.as_str() {
        "doubleclick" => "dblclick".to_string(),
        _ => lowered,
    };
    let expr = match &attr.value {
        Some(JSXAttributeValue::ExpressionContainer(c)) => {
            match jsx_expr_as_expression(&c.expression) {
                Some(e) => e,
                None => return,
            }
        }
        _ => return,
    };
    let handler = slice_handler_value(expr, ctx);
    let handler = tb.take_early(handler, Part::Expr(expr), false, ctx);
    if is_delegated_event(&event_name) {
        tb.bind_lines
            .push(format!("{}.__ev_{} = {}", var_name, event_name, handler));
    } else {
        tb.bind_lines.push(format!(
            "{}.addEventListener(\"{}\", {})",
            var_name, event_name, handler
        ));
    }
}

fn static_attr_to_html(expr: &Expression, html_attr_name: &str, tag: &str) -> Option<String> {
    // Property-only, including literals; mirrors staticAttrToHtml in jsx.ts.
    if tag == "input" && html_attr_name == "indeterminate" {
        return None;
    }
    // Parens + TS type layers are value-transparent: `id={("a")}` /
    // `id={"a" as const}` IS the static literal — unwrap before classifying.
    // No `is_static` pre-gate and NO silent catch-all: the arms below are
    // self-evidently-static shapes; anything unrecognized returns None so
    // the dynamic path emits a one-time setAttribute. The historical
    // `_ => Some(String::new())` catch-all silently DROPPED attributes
    // (`title={1+2}`, `tabIndex={-1}`, `data-x={("t69")}` — fuzz-found).
    //
    // `<select value>` (PZ-09; mirrors jsx.ts): <select> has NO `value`
    // CONTENT attribute — the parser ignores it, so baking is a DEAD
    // attribute. Value-PRODUCING static shapes return None so the dynamic
    // path emits a one-time `el.value = …` PROPERTY set (deferred past the
    // children lines by process_attrs). Omit-semantic arms
    // (null/undefined → "") are unchanged. NOT a silent catch-all:
    // None falls through to the dynamic path; nothing is dropped.
    // `<textarea value>` is the same dead-attribute class — see jsx.ts.
    let is_select_value = (tag == "select" || tag == "textarea") && html_attr_name == "value";
    let mut e = expr;
    loop {
        match e {
            Expression::ParenthesizedExpression(p) => e = &p.expression,
            Expression::TSAsExpression(a) => e = &a.expression,
            Expression::TSSatisfiesExpression(sa) => e = &sa.expression,
            Expression::TSNonNullExpression(n) => e = &n.expression,
            Expression::TSTypeAssertion(t) => e = &t.expression,
            _ => break,
        }
    }
    match e {
        Expression::StringLiteral(s) => {
            let value = js_text(s.value);
            if is_select_value || literal_needs_guard(html_attr_name, &value) {
                return None;
            }
            Some(format!(" {}=\"{}\"", html_attr_name, escape_literal_attr(&value)))
        }
        Expression::NumericLiteral(n) => {
            if is_select_value {
                return None;
            }
            Some(format!(" {}=\"{}\"", html_attr_name, n.value))
        }
        Expression::BooleanLiteral(b) => {
            if b.value {
                if is_select_value {
                    return None;
                }
                if is_word_attr(html_attr_name) {
                    return Some(format!(" {}=\"true\"", html_attr_name));
                }
                Some(format!(" {}", html_attr_name))
            } else if is_select_value {
                None
            } else if is_word_attr(html_attr_name) {
                Some(format!(" {}=\"false\"", html_attr_name))
            } else {
                Some(String::new()) // false → omit (semantic)
            }
        }
        Expression::NullLiteral(_) => Some(String::new()), // null → omit
        Expression::Identifier(id) if id.name == "undefined" => Some(String::new()), // undefined → omit
        Expression::TemplateLiteral(t) if t.expressions.is_empty() => {
            if is_select_value {
                return None;
            }
            // No-substitution template literal: bake the COOKED text (the value
            // the runtime sees); an absent cooked value is an invalid escape →
            // the runtime path. Mirrors the JS backend.
            match t.quasis.first().and_then(|q| q.value.cooked.as_ref()) {
                Some(cooked) if !literal_needs_guard(html_attr_name, &js_text(*cooked)) => {
                    Some(format!(
                        " {}=\"{}\"",
                        html_attr_name,
                        escape_literal_attr(&js_text(*cooked))
                    ))
                }
                _ => None,
            }
        }
        // Signed numeric literal: `tabIndex={-1}` — trivially foldable, bake.
        Expression::UnaryExpression(u)
            if matches!(
                u.operator,
                UnaryOperator::UnaryNegation | UnaryOperator::UnaryPlus
            ) =>
        {
            if let Expression::NumericLiteral(n) = &u.argument {
                if is_select_value {
                    return None;
                }
                let sign = if matches!(u.operator, UnaryOperator::UnaryNegation) { "-" } else { "" };
                Some(format!(" {}=\"{}{}\"", html_attr_name, sign, n.value))
            } else {
                None
            }
        }
        _ => None,
    }
}

/// Returns `(ref, is_member)` for a zero-arg signal-like call shape suitable
/// for the `_bindText` / `_bindDirect` fast path. Mirrors the JS path's
/// `tryDirectSignalRef`. See that function's JSDoc for the accepted shapes
/// and `is_member` semantics. `is_member: true` tells the emitter to pass an
/// explicit 3rd arg so the runtime's slow path preserves `this`.
///
/// The third tuple slot is the RECEIVER: `Some(obj)` for a depth-1 member chain
/// (`row.label()` -> `row`), which the emitter passes verbatim instead of
/// minting a `() => row.label()` thunk the fast path discards. `None` keeps the
/// legacy thunk. Mirrors the JS twin exactly.
fn try_direct_signal_ref(
    expr: &Expression,
    allow_bare_signal: bool,
    ctx: &mut Ctx,
) -> Option<(String, bool, Option<String>)> {
    let mut inner = expr;
    // Unwrap concise arrow: () => signal()
    if let Expression::ArrowFunctionExpression(arrow) = inner {
        if let Some(body_expr) = arrow.get_expression() {
            inner = body_expr;
        } else {
            return None;
        }
    }
    // Bare signal/computed identifier — the un-called form (e.g. class={active},
    // style={styleSig}). Semantically identical to the accessor form
    // `class={() => active()}` (the compiler auto-calls bare signals), so bind
    // directly for byte-for-byte parity instead of falling to a re-tracking
    // `_bind`. Guarded by is_active_signal: ONLY signals/computeds (which expose
    // `.direct`) take this path; selectors and arbitrary identifiers stay
    // general. Use id.name (NOT slice_expr — the auto-call rewrite would yield
    // `active()`); the caller emits the 2-arg form (no `this` to preserve).
    // Both the attribute path and the text-child path opt in (`{count}` and
    // `{count()}` are the same read); see the JS twin.
    if allow_bare_signal {
        if let Expression::Identifier(id) = inner {
            if is_signal_read(id, ctx) {
                return Some((id.name.to_string(), false, None));
            }
        }
    }
    if let Expression::CallExpression(call) = inner {
        if !call.arguments.is_empty() {
            return None;
        }
        // Bare identifier: count() — existing fast path. Emit 2-arg form.
        if let Expression::Identifier(id) = &call.callee {
            // A prop-derived function const (`const f = () => …`) used as `{f()}`:
            // resolve it to its (live-prop) value so `_bindText` binds the inlined
            // accessor, matching JS. slice_expr resolves the prop-derived var and
            // does NOT auto-call it (f is not a signal), so the nullary-call
            // accessor stays a function reference — exactly `_bindText((<resolved>))`.
            if ctx.prop_derived_vars.contains_key(id.name.as_str()) {
                // A prop-derived VALUE (`const f = foo(props.n)`) inlines to an
                // expression the fast path evaluates ONCE at bind time — stale
                // on the next prop change. Only a function-expression
                // initializer inlines to something live when called; bail to
                // the general path otherwise. Mirrors the JS twin.
                if !ctx.prop_derived_fn_inits.contains(id.name.as_str()) {
                    return None;
                }
                return Some((slice_expr(&call.callee, ctx), false, None));
            }
            // Use raw slice — NOT slice_expr — to avoid auto-calling the callee.
            // _bindText needs the signal FUNCTION reference, not its called value.
            return Some((slice_span(call.callee.span(), ctx), false, None));
        }
        // Non-computed MemberExpression chain: row.label(), data.user.name().
        // Walk the chain, bail on any computed access. Root identifier must
        // NOT be a tracked active signal (would imply count.peek() etc).
        // The outermost link names the signal and stays a static property;
        // inner links may also be a LITERAL index (`row.queries[0]`) and any
        // link may sit under a TS type layer (`(row.cell as Cell).elapsed()`).
        // A non-literal computed key still bails. Mirrors the JS twin.
        if let Expression::StaticMemberExpression(outer) = &call.callee {
            let mut cur: &Expression = unwrap_type_layers(&outer.object);
            loop {
                match cur {
                    Expression::StaticMemberExpression(m) => {
                        cur = unwrap_type_layers(&m.object);
                    }
                    Expression::ComputedMemberExpression(m) => match &m.expression {
                        Expression::NumericLiteral(_) | Expression::StringLiteral(_) => {
                            cur = unwrap_type_layers(&m.object);
                        }
                        _ => return None,
                    },
                    _ => break,
                }
            }
            if let Expression::Identifier(id) = cur {
                if is_active_signal(id.name.as_str(), ctx) {
                    return None;
                }
                // A prop-derived root: the fast path evaluates `ref` and
                // `receiver` once at bind time, freezing the setup-time value.
                // Mirrors the JS twin.
                if ctx.prop_derived_vars.contains_key(id.name.as_str())
                    && !ctx.prop_derived_fn_inits.contains(id.name.as_str())
                {
                    return None;
                }
                // Depth-1 chain (`row.label()`): the receiver is a plain
                // identifier already in scope, so hand the runtime `row` rather
                // than a per-row thunk the fast path throws away. Deeper chains
                // (`row.data.name()`) keep the thunk — re-evaluating their
                // receiver would double-fire a getter. Mirrors the JS twin.
                //
                // Both go through `slice_expr`, never a raw span slice: a
                // PROP-DERIVED receiver (`const h = foo(props.n)`) must resolve
                // to its live-prop initializer exactly like every other use
                // site, or the binding captures the setup-time value and goes
                // stale. Mirrors JS `sliceExpr(callee)` / `sliceExpr(callee.object)`.
                let receiver = match &call.callee {
                    Expression::StaticMemberExpression(m) => match &m.object {
                        Expression::Identifier(_) => Some(slice_expr(&m.object, ctx)),
                        _ => None,
                    },
                    _ => None,
                };
                return Some((slice_expr(&call.callee, ctx), true, receiver));
            }
            return None;
        }
        return None;
    }
    None
}

fn unwrap_accessor(expr: &Expression, ctx: &mut Ctx) -> (String, bool) {
    match expr {
        Expression::ArrowFunctionExpression(arrow) => {
            if let Some(body_expr) = arrow.get_expression() {
                // Concise arrow: () => expr
                let text = slice_expr(body_expr, ctx);
                return (text, true);
            }
            // Block arrow
            let text = slice_expr(expr, ctx);
            return (format!("({})()", text), true);
        }
        Expression::FunctionExpression(_) => {
            let text = slice_expr(expr, ctx);
            return (format!("({})()", text), true);
        }
        _ => {
            let text = slice_expr(expr, ctx);
            let reactive = is_dynamic(expr, ctx);
            (text, reactive)
        }
    }
}

// DOM properties whose live value diverges from the content attribute.
// For these, emit property assignment (`el.value = v`) instead of
// `setAttribute("value", v)`. Otherwise the property and attribute drift
// apart in user-driven flows: typing in a controlled <input> updates the
// .value property, but `input.set('')` clearing the signal only resets
// the attribute — the stale typed text stays visible. Same for `checked`
// on checkboxes (presence of the attribute means checked regardless of
// value).
fn is_dom_prop(name: &str) -> bool {
    matches!(
        name,
        "value"
            | "checked"
            | "selected"
            | "disabled"
            | "multiple"
            | "readOnly"
            | "indeterminate"
    )
}

/// Mirrors jsx.ts `nextWriter`. Only while `tb.later` is set.
fn next_writer(html_attr_name: &str, var_name: &str, tag: &str, tb: &mut TemplateBuilder) -> String {
    let name = tb.next_writer_var();
    tb.needs_after_content = true;
    match html_attr_name {
        "class" => tb.needs_set_class = true,
        "style" => tb.needs_set_style = true,
        _ => {}
    }
    let setter = attr_setter(html_attr_name, var_name, "v", tag, tb, true);
    tb.bind_lines.push(format!("const {name} = _afterContent((v) => {setter})"));
    if let Some(later) = &mut tb.later {
        later.push(format!("{name}.r()"));
    }
    name
}

fn attr_setter(
    html_attr_name: &str,
    var_name: &str,
    expr: &str,
    tag: &str,
    tb: &mut TemplateBuilder,
    resolve: bool,
) -> String {
    // class/style mirror the runtime `applyProp` value-normalization
    // (packages/core/runtime-dom/src/props.ts): a string passes through, an
    // array/object class goes through `cx()`, and an object style is applied
    // per-property. Must stay byte-identical to the JS backend's `attrSetter`
    // (packages/core/compiler/src/jsx.ts) — the native-equivalence tests assert
    // it. The caller sets `tb.needs_cx` for class so `cx` is imported.
    if html_attr_name == "class" {
        // Delegate to runtime `_setClass` (= applyClassProp) — SVG-safe
        // `setAttribute('class', …)` + cx normalization. The old inline
        // `.className = …` THREW on a real SVGElement. See the JS backend's
        // attrSetter. The caller sets `tb.needs_set_class`.
        format!("_setClass({}, {})", var_name, expr)
    } else if html_attr_name == "style" {
        // Delegate to runtime `_setStyle` (= applyStyleProp) — see the JS
        // backend's attrSetter. The caller sets `tb.needs_set_style`.
        format!("_setStyle({}, {})", var_name, expr)
    } else if html_attr_name == "dangerouslySetInnerHTML" {
        // Delegate to runtime `_setHtml` (= applyDangerousHtml) — raw
        // `{ __html }` extraction (developer owns sanitization, same as React)
        // shared with the h() path, plus the hydration-adoption first-write
        // skip (the server children are already the parse of `__html`).
        // Mirrors the JS backend's attrSetter (jsx.ts).
        tb.needs_set_html = true;
        format!("_setHtml({}, {})", var_name, expr)
    } else if html_attr_name == "value" && is_value_control_tag(tag) {
        // `<input>`/`<textarea>`/`<select>` `value`: delegate to the runtime
        // `_setValue` (= applyValueProp). On input/textarea it assigns the
        // property AND establishes `defaultValue` on the first application; on
        // a select it records the controlled value the reconcilers re-apply
        // when the options change (#4820). Scoped by TAG so every other element
        // owning a `value` property (`<progress>`, `<option>`, custom elements)
        // keeps the plain property assignment. Mirrors the JS backend's
        // attrSetter (jsx.ts).
        tb.needs_set_value = true;
        format!("_setValue({}, {})", var_name, expr)
    } else if is_dom_prop(html_attr_name) && !resolve {
        // A statically primitive value (literal) — the raw assignment is exact.
        format!("{}.{} = {}", var_name, html_attr_name, expr)
    } else if is_dom_prop(html_attr_name) {
        // DOM property: delegate to `_setProp` (= applyDomProp), which resolves
        // a FUNCTION value as an accessor (#4086). Mirrors jsx.ts.
        tb.needs_set_prop = true;
        format!("_setProp({}, \"{}\", {})", var_name, html_attr_name, expr)
    } else {
        // Generic attribute — delegate to runtime `_setAttr` (= applyAttrProp)
        // so a DYNAMIC attr normalizes identically to the h() path: null/undefined
        // → removeAttribute (never the literal "undefined" a raw setAttribute
        // ToString-coerces — the `aria-*="undefined"` a11y bug), boolean aria →
        // "true"/"false", boolean → presence/absence. Mirrors the JS backend's
        // attrSetter (jsx.ts). Static literals still bake via static_attr_to_html.
        tb.needs_set_attr = true;
        format!("_setAttr({}, \"{}\", {})", var_name, html_attr_name, expr)
    }
}

fn emit_dynamic_attr(
    expr_node: &Expression,
    html_attr_name: &str,
    var_name: &str,
    tag: &str,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) {
    let (mut expr_text, is_reactive) = unwrap_accessor(expr_node, ctx);
    if !is_reactive {
        expr_text = tb.take_early(expr_text, Part::Expr(expr_node), false, ctx);
    }
    // Class, `dangerouslySetInnerHTML` and a generic attribute in static
    // position: a value that may be a FUNCTION goes through the sink's static
    // twin, which binds it live (a renderEffect, as the h() path does) since no
    // enclosing binding will re-run it (#5182). Mirrors jsx.ts's
    // emitDynamicAttr. Checked before the `_setClass` import below so a class
    // that only uses the twin does not import `_setClass` (the JS backend sets
    // `needsSetClass` only where it emits it).
    if !is_reactive
        && html_attr_name != "style"
        && !is_dom_prop(html_attr_name)
        && !is_never_function_expr(expr_node)
    {
        if html_attr_name == "class" {
            tb.needs_set_class_static = true;
            tb.push_static_setter(format!("_setClassStatic({}, {})", var_name, expr_text), true);
        } else if html_attr_name == "dangerouslySetInnerHTML" {
            tb.needs_set_html_static = true;
            tb.push_static_setter(format!("_setHtmlStatic({}, {})", var_name, expr_text), true);
        } else {
            tb.needs_set_attr_static = true;
            tb.push_static_setter(
                format!(
                    "_setAttrStatic({}, \"{}\", {})",
                    var_name, html_attr_name, expr_text
                ),
                true,
            );
        }
        return;
    }
    // class always routes through `attr_setter`'s `_setClass` form (SVG-safe),
    // so `_setClass` is imported whenever a (static-or-reactive) class binding
    // is emitted here. Mirrors the JS backend setting `needsSetClass`.
    if html_attr_name == "class" {
        tb.needs_set_class = true;
    }
    if html_attr_name == "style" {
        if !is_reactive {
            // Runs exactly once — see the JS backend's emitDynamicAttr.
            tb.needs_set_style_once = true;
            tb.push_static_setter(
                format!("_setStyleOnce({}, {})", var_name, expr_text),
                !is_never_function_expr(expr_node),
            );
            return;
        }
        tb.needs_set_style = true;
    }
    if !is_reactive {
        // A DOM property in static position: `_setPropStatic` binds a FUNCTION
        // value live (#4086). Mirrors jsx.ts's emitDynamicAttr.
        if (is_dom_prop(html_attr_name)
            || (html_attr_name == "value" && (tag == "input" || tag == "textarea")))
            && !is_primitive_literal_expr(expr_node)
        {
            tb.needs_set_prop_static = true;
            tb.push_static_setter(
                format!(
                    "_setPropStatic({}, \"{}\", {})",
                    var_name, html_attr_name, expr_text
                ),
                !is_never_function_expr(expr_node),
            );
            return;
        }
        let line = attr_setter(html_attr_name, var_name, &expr_text, tag, tb, false);
        tb.bind_lines.push(line);
        return;
    }
    let sp = expr_node.span();
    ctx.lens(
        sp.start,
        sp.end,
        "reactive-attr",
        format!(
            "live attribute — `{}` re-applies whenever its signals change",
            html_attr_name
        ),
    );
    // attr path opts into bare-signal direct binding (class={active}); the text
    // call site does too.
    let direct_ref = try_direct_signal_ref(expr_node, true, ctx);
    if let Some((signal_name, is_member, receiver)) = direct_ref {
        tb.needs_bind_direct = true;
        let d = tb.next_disp();
        let updater = if tb.later.is_some() {
            next_writer(html_attr_name, var_name, tag, tb)
        } else if html_attr_name == "class" {
            tb.needs_set_class = true;
            format!("(v) => _setClass({}, v)", var_name)
        } else if html_attr_name == "style" {
            format!("(v) => _setStyle({}, v)", var_name)
        } else if html_attr_name == "dangerouslySetInnerHTML" {
            tb.needs_set_html = true;
            format!("(v) => _setHtml({}, v)", var_name)
        } else if html_attr_name == "value" && is_value_control_tag(tag) {
            tb.needs_set_value = true;
            format!("(v) => _setValue({}, v)", var_name)
        } else if is_dom_prop(html_attr_name) {
            // The same sink the tracked path uses (`attr_setter`), so both
            // tiers write a DOM property identically and the setter reports
            // the element to devtools (#4446). Mirrors jsx.ts.
            tb.needs_set_prop = true;
            format!("(v) => _setProp({}, \"{}\", v)", var_name, html_attr_name)
        } else {
            tb.needs_set_attr = true;
            format!("(v) => _setAttr({}, \"{}\", v)", var_name, html_attr_name)
        };
        // Receiver goes in its OWN 4th slot: a receiver can itself be callable
        // (`Date.now()` passes `Date`), so sharing slot 3 with the thunk would
        // be ambiguous at runtime. Mirrors the JS twin.
        let caller_arg = if let Some(recv) = receiver {
            format!(", undefined, {}", recv)
        } else if is_member {
            format!(", () => {}()", signal_name)
        } else {
            String::new()
        };
        tb.bind_lines.push(format!(
            "const {} = _bindDirect({}, {}{})",
            d, signal_name, updater, caller_arg
        ));
        return;
    }
    // Selector-ternary auto-promotion: `selector(k) ? a : b` becomes
    // `selector.subscribe(k, m => setter(m ? a : b))` — the effect-free
    // per-key fast path. See `try_direct_selector_ternary` for the bail
    // catalog. Real-world impact: per-row className-on-selection in
    // <For> drops from ~5 allocs (full renderEffect) to ~2 (Set.add +
    // dispose closure).
    if let Some(sel) = try_direct_selector_ternary(expr_node, ctx) {
        let d = tb.next_disp();
        let setter_expr = format!("(m ? {} : {})", sel.consequent, sel.alternate);
        let setter_body = if tb.later.is_some() {
            format!("{}{}", next_writer(html_attr_name, var_name, tag, tb), setter_expr)
        } else {
            attr_setter(html_attr_name, var_name, &setter_expr, tag, tb, true)
        };
        tb.bind_lines.push(format!(
            "const {} = {}.subscribe({}, (m) => {{ {} }})",
            d, sel.selector_ref, sel.key_expr, setter_body
        ));
        return;
    }
    if attr_has_fixed_deps(expr_node, ctx) {
        let line = attr_setter(html_attr_name, var_name, &expr_text, tag, tb, true);
        tb.reactive_bind_exprs.push(line);
    } else {
        let line = if tb.later.is_some() {
            format!("{}({})", next_writer(html_attr_name, var_name, tag, tb), expr_text)
        } else {
            attr_setter(html_attr_name, var_name, &expr_text, tag, tb, true)
        };
        // Its dependencies are not provably stable (#3782): an effect of its own,
        // in document order. Mirrors jsx.ts.
        tb.needs_render_effect = true;
        let name = tb.next_disp();
        let effect = format!("const {} = renderEffect(() => {{ {} }})", name, line);
        tb.attribute_lines.push(effect.clone());
        tb.bind_lines.push(effect);
    }
}

fn emit_attr_expression(
    expr_node: &Expression,
    html_attr_name: &str,
    var_name: &str,
    tag: &str,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> String {
    // PZ-05 fix: TS type-only layers/parens are value-transparent — unwrap
    // BEFORE classification (mirrors the JS backend's emitAttrExpression) so
    // `title={(() => x()) as never}` classifies (and emits) identically to
    // `title={() => x()}`. Pre-fix the wrapped accessor fell through to the
    // static arm and setAttribute'd the function SOURCE string.
    // `static_attr_to_html` already unwraps internally — double unwrap is a
    // no-op.
    let expr_node = unwrap_type_layers(expr_node);
    if let Some(static_html) = static_attr_to_html(expr_node, html_attr_name, tag) {
        return static_html;
    }
    // Static object style (no signal reads) — apply once at mount. A dynamic
    // object style (`style={{ color: theme() }}`) falls through to
    // emit_dynamic_attr → the object-aware attr_setter → reactive `_bind`.
    if html_attr_name == "style" {
        if let Expression::ObjectExpression(_) = expr_node {
            if !is_dynamic(expr_node, ctx) {
                let text = slice_expr(expr_node, ctx);
                let text = tb.take_early(text, Part::Expr(expr_node), false, ctx);
                tb.needs_set_style = true;
                tb.bind_lines
                    .push(format!("_setStyle({}, {})", var_name, text));
                return String::new();
            }
        }
    }
    let from = tb.bind_lines.len();
    emit_dynamic_attr(expr_node, html_attr_name, var_name, tag, tb, ctx);
    if !is_dynamic(expr_node, ctx) && calls_plain_method(expr_node, ctx) {
        tb.attribute_lines.extend_from_slice(&tb.bind_lines[from..]);
    }
    String::new()
}

/// Is there a call in `e` that was a live one in 0.59, `title={names.join()}`? Mirrors jsx.ts
/// `callsPlainMethod`.
fn calls_plain_method(e: &Expression, ctx: &Ctx) -> bool {
    struct Finder<'c, 's> {
        ctx: &'c Ctx<'s>,
        found: bool,
    }
    impl<'a> Visit<'a> for Finder<'_, '_> {
        fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
            self.found |= is_known_plain_call(it, self.ctx);
            oxc_ast_visit::walk::walk_call_expression(self, it);
        }
    }
    let mut finder = Finder { ctx, found: false };
    finder.visit_expression(e);
    finder.found
}

fn attr_initializer_to_html(
    attr: &JSXAttribute,
    html_attr_name: &str,
    var_name: &str,
    tag: &str,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> String {
    match &attr.value {
        None => {
            if (tag == "input" && html_attr_name == "indeterminate")
                || ((tag == "select" || tag == "textarea") && html_attr_name == "value")
            {
                let line = attr_setter(html_attr_name, var_name, "true", tag, tb, false);
                tb.bind_lines.push(line);
                return String::new();
            }
            if is_word_attr(html_attr_name) {
                return format!(" {}=\"true\"", html_attr_name);
            }
            format!(" {}", html_attr_name)
        }
        Some(JSXAttributeValue::StringLiteral(s)) => {
            // `<select value="b">` (plain string form, PZ-09): never baked —
            // the value CONTENT attribute is dead on <select> (see
            // static_attr_to_html). Emit a one-time property set instead;
            // process_attrs defers it past the element's children lines.
            // `escape_js_string` serializes the parsed value as a
            // double-quoted JS literal (quote/backslash/control-safe,
            // independent of the JSX quote style). Mirrors jsx.ts.
            // `<textarea value="…">`: same dead-attribute class — see jsx.ts.
            // What the runtime guard may refuse is set through it, not baked.
            if ((tag == "select" || tag == "textarea") && html_attr_name == "value")
                || (tag == "input" && html_attr_name == "indeterminate")
                || literal_needs_guard(html_attr_name, &js_text(s.value))
            {
                let line = attr_setter(html_attr_name, var_name, &escape_js_string(&js_text(s.value)), tag, tb, false);
                tb.bind_lines.push(line);
                return String::new();
            }
            format!(" {}=\"{}\"", html_attr_name, escape_html_attr(&js_text(s.value)))
        }
        Some(JSXAttributeValue::ExpressionContainer(c)) => {
            match jsx_expr_as_expression(&c.expression) {
                Some(expr) => emit_attr_expression(expr, html_attr_name, var_name, tag, tb, ctx),
                None => String::new(),
            }
        }
        _ => String::new(),
    }
}

// ─── Template children processing ────────────────────────────────────────────

fn flatten_children<'a>(
    children: &'a [JSXChild<'a>],
    tpl_components: bool,
) -> Vec<FlatChild<'a>> {
    let mut flat: Vec<FlatChild<'a>> = Vec::new();
    let mut elem_idx = 0usize;
    fn add_children<'a>(
        kids: &'a [JSXChild<'a>],
        flat: &mut Vec<FlatChild<'a>>,
        elem_idx: &mut usize,
        tpl_components: bool,
    ) {
        for child in kids {
            match child {
                JSXChild::Text(text) => {
                    let cleaned = clean_jsx_text(text.value.as_str());
                    if !cleaned.is_empty() {
                        push_text(flat, escape_html_text(&cleaned));
                    }
                }
                JSXChild::Element(el) => {
                    // A component child is MOUNTED into the clone, not baked —
                    // so it does not consume an element index (the ref walks
                    // address baked elements).
                    if tpl_components && is_absorbable_component_child(el) {
                        flat.push(FlatChild::Component(el));
                    } else {
                        flat.push(FlatChild::Element(el, *elem_idx));
                        *elem_idx += 1;
                    }
                }
                JSXChild::ExpressionContainer(c) => {
                    if let Some(expr) = jsx_expr_as_expression(&c.expression) {
                        // Mirrors the JS backend: a LITERAL expression child
                        // bakes into the template like plain JSX text (see
                        // jsx.ts `literalChildText` for the rationale + the
                        // numeric-literal predicate both backends share).
                        if let Some(lit) = literal_child_text(unwrap_type_layers(expr)) {
                            if !lit.is_empty() {
                                push_text(flat, escape_literal_text(&lit));
                            }
                        } else {
                            flat.push(FlatChild::Expression(expr));
                        }
                    }
                }
                JSXChild::Fragment(frag) => {
                    add_children(&frag.children, flat, elem_idx, tpl_components);
                }
                _ => {}
            }
        }
    }
    add_children(children, &mut flat, &mut elem_idx, tpl_components);
    flat
}

/// Append template text (already escaped), merging into a preceding text
/// entry: the parser produces ONE text node for adjacent texts and later
/// placeholder refs are child-index walks, so the flat list counts NODES.
fn push_text(flat: &mut Vec<FlatChild<'_>>, html: String) {
    if let Some(FlatChild::Text(prev)) = flat.last_mut() {
        prev.push_str(&html);
    } else {
        flat.push(FlatChild::Text(html));
    }
}

/// Compile-time text of a LITERAL expression child, or `None`. See jsx.ts
/// `literalChildText` — the predicate is identical by construction.
fn literal_child_text(expr: &Expression<'_>) -> Option<String> {
    match expr {
        Expression::StringLiteral(s) => Some(js_text(s.value).into_owned()),
        Expression::NumericLiteral(n) => n.raw.as_ref().and_then(|r| bakeable_number_raw(r.as_str())),
        Expression::NullLiteral(_) => Some(String::new()),
        Expression::BooleanLiteral(_) => Some(String::new()),
        Expression::Identifier(id) if id.name == "undefined" => Some(String::new()),
        Expression::TemplateLiteral(t) if t.expressions.is_empty() => t
            .quasis
            .first()
            .and_then(|q| q.value.cooked.as_ref().map(|c| js_text(*c).into_owned())),
        _ => None,
    }
}

fn bakeable_number_raw(raw: &str) -> Option<String> {
    let (int, frac) = match raw.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (raw, None),
    };
    let int_ok = int == "0"
        || (!int.is_empty()
            && !int.starts_with('0')
            && int.chars().all(|c| c.is_ascii_digit()));
    if !int_ok {
        return None;
    }
    if let Some(f) = frac {
        if f.is_empty() || !f.chars().all(|c| c.is_ascii_digit()) || f.ends_with('0') {
            return None;
        }
    }
    let digits = int.len() + frac.map_or(0, |f| f.len());
    if digits <= 15 { Some(raw.to_string()) } else { None }
}

/// Unconditional twin of `escape_html_text` for a JS string literal, where `&`
/// is always data.
fn escape_literal_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            // Line terminators as entities — the emitted JS string escapes only
            // `\\` and `"`; see jsx.ts `escapeLiteralText`.
            '\n' => out.push_str("&#10;"),
            '\r' => out.push_str("&#13;"),
            '\u{2028}' => out.push_str("&#8232;"),
            '\u{2029}' => out.push_str("&#8233;"),
            c => out.push(c),
        }
    }
    out
}

fn analyze_children(flat: &[FlatChild]) -> (bool, bool) {
    // `useMixed` triggers placeholder-based positional mounting (each
    // dynamic child gets a `<!>` comment slot in the template that
    // `replaceChild`-replaces at mount). It must fire whenever ≥2 of
    // {element, text, expression} are interleaved — otherwise dynamic
    // text nodes added via `appendChild` land after all static template
    // content, breaking source-order rendering for shapes like
    // `<p>foo {x()} bar</p>` (rendered "foo  barX" instead of
    // "foo X bar"). Mirrors `analyzeChildren` in
    // `packages/core/compiler/src/jsx.ts:1132-1147` — the JS rule was
    // updated by Phase B2's whitespace tests; this Rust port previously
    // used `has_elem && has_non_elem` which only fires when AT LEAST
    // ONE element child coexists with a text/expression — broken for
    // pure text+expression mixes (`<div>hello{name()}</div>`).
    let has_elem = flat.iter().any(|c| matches!(c, FlatChild::Element(_, _)));
    let has_text = flat.iter().any(|c| matches!(c, FlatChild::Text(_)));
    let expr_count = flat
        .iter()
        .filter(|c| matches!(c, FlatChild::Expression(_)))
        .count();
    // A component child does NOT count toward MIXED, because it can no longer be
    // in a position where it would have to: `process_children` bails the whole
    // element unless the components form a TRAILING run preceded only by baked
    // elements (`absorbs_component_children`), and in that shape appending in
    // source order already lands every component after all baked content. That
    // is also the whole win — the `<!>` placeholder variant measured 4.24ms
    // against the append variant's 3.94ms, because 2,046 placeholder comments
    // get cloned and then removed, AND it emitted a template containing a
    // comment, which hydration refuses to adopt.
    let present = (has_elem as u8) + (has_text as u8) + ((expr_count > 0) as u8);
    (present > 1, expr_count > 1)
}

fn emit_reactive_text_child(
    expr_text: &str,
    expr_node: &Expression,
    var_name: &str,
    parent_ref: &str,
    child_node_idx: usize,
    needs_placeholder: bool,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> String {
    let t_var = tb.next_text_var();
    // Sole-dynamic-text-child fast path (mirrors jsx.ts byte-for-byte): a
    // single-space text node is BAKED into the template HTML and grabbed
    // via `.firstChild` — saves a createTextNode+appendChild pair per
    // template instantiation (per ROW under <For>). Whitespace-only text
    // survives innerHTML parsing in every element context (incl. table
    // foster-parenting, which exempts whitespace), and every binding path
    // writes the initial value synchronously at bind time, so the space
    // never renders. Mixed-content keeps comment+replaceChild — adjacent
    // baked text runs would merge during parsing.
    if needs_placeholder {
        let p_var = tb.hoist_placeholder_ref(parent_ref, child_node_idx);
        // MIXED CONTENT (mirrors jsx.ts). The inlined `createTextNode +
        // replaceChild` this used to emit is right for a CLONE and wrong for an
        // ADOPTED container, where the placeholder ref resolves to the live
        // `<!--$-->` opening the range that already holds this slot's
        // server-rendered text — so it replaced the OPEN MARKER and the value
        // rendered twice. `_textSlot` is the same clone-vs-marked-range
        // discrimination `_mountSlot` already does, and it ADOPTS the text.
        ctx.needs_text_slot_import = true;
        tb.bind_lines
            .push(format!("const {} = _textSlot({}, {})", t_var, parent_ref, p_var));
    } else {
        // Pristine-clone capture — phase 1 (see TemplateBuilder header).
        // Sole-text child, so the canonical walk is child 0 of `var_name` — no
        // sibling hops, so the indexed-getter cutoff can never apply here.
        let canonical = canonical_walk(&tb.canonical_base(var_name), 0, true);
        let (expr, _) = tb.chain_from_captured(&canonical);
        tb.capture_ref(t_var.clone(), &expr, canonical);
    }
    // Bare signals opt in here too: `{count}` emits the same `_bindText` as `{count()}`.
    let direct_ref = try_direct_signal_ref(expr_node, true, ctx);
    if let Some((signal_name, is_member, receiver)) = direct_ref {
        tb.needs_bind_text = true;
        let d = tb.next_disp();
        // Receiver goes in its OWN 4th slot: a receiver can itself be callable
        // (`Date.now()` passes `Date`), so sharing slot 3 with the thunk would
        // be ambiguous at runtime. Mirrors the JS twin.
        let caller_arg = if let Some(recv) = receiver {
            format!(", undefined, {}", recv)
        } else if is_member {
            format!(", () => {}()", signal_name)
        } else {
            String::new()
        };
        tb.bind_lines.push(format!(
            "const {} = _bindText({}, {}{})",
            d, signal_name, t_var, caller_arg
        ));
    } else if let Some((obj, key)) = prop_member_read(expr_node, ctx) {
        // PROP read — mirrors jsx.ts: bind by descriptor so an `_rpd` getter's
        // direct tier is reachable; `_bindProp` falls back to the polymorphic
        // tracked path for any other getter.
        tb.needs_bind_prop = true;
        let d = tb.next_disp();
        tb.bind_lines.push(format!(
            "const {} = _bindProp({}, \"{}\", {}, {})",
            d, obj, key, t_var, parent_ref
        ));
    } else if let Some(sel) = try_direct_selector_ternary(expr_node, ctx) {
        // Selector-ternary auto-promotion for text children — companion
        // to className path (PR #898). See `try_direct_selector_ternary`.
        // `_setText` is the raw `.data` write, reported to devtools (#4446).
        let d = tb.next_disp();
        tb.needs_set_text = true;
        tb.bind_lines.push(format!(
            "const {} = {}.subscribe({}, (m) => _setText({}, (m ? {} : {})))",
            d, sel.selector_ref, sel.key_expr, t_var, sel.consequent, sel.alternate
        ));
    } else if let Some(sig_method) = try_direct_signal_method_call(expr_node, ctx) {
        // Signal-method-call auto-promotion. See `try_direct_signal_method_call`.
        tb.needs_bind_direct = true;
        tb.needs_set_text = true;
        let d = tb.next_disp();
        tb.bind_lines.push(format!(
            "const {} = _bindDirect({}, (v) => _setText({}, v{}))",
            d, sig_method.signal_ref, t_var, sig_method.method_call
        ));
    } else {
        // General reactive text child — polymorphic (text fast path for
        // primitives, MOUNT for a VNode/VNode[] value). Mirrors JS. See the
        // jsx.ts comment for the perf trade-off (the single-signal `_bindText`
        // fast path is text-FIRST — the runtime upgrades it to a subtree
        // mount on the first VNode-shaped value).
        tb.needs_bind_poly = true;
        let d = tb.next_disp();
        tb.bind_lines.push(format!(
            "const {} = bindPolymorphicText(() => ({}), {}, {})",
            d, expr_text, t_var, parent_ref
        ));
    }
    if needs_placeholder {
        "<!>".to_string()
    } else {
        " ".to_string()
    }
}

/// The fused-text bind — mirrors jsx.ts `emitFusedTextChild`: the sole-text
/// pristine-clone capture plus the polymorphic binder.
fn emit_fused_text_child(
    fused: &str,
    var_name: &str,
    parent_ref: &str,
    tb: &mut TemplateBuilder,
) -> String {
    let t_var = tb.next_text_var();
    let canonical = canonical_walk(&tb.canonical_base(var_name), 0, true);
    let (expr, _) = tb.chain_from_captured(&canonical);
    tb.capture_ref(t_var.clone(), &expr, canonical);
    tb.needs_bind_poly = true;
    let d = tb.next_disp();
    tb.bind_lines.push(format!(
        "const {} = bindPolymorphicText(() => ({}), {}, {})",
        d, fused, t_var, parent_ref
    ));
    " ".to_string()
}

fn emit_static_text_child(
    expr_text: &str,
    expr_node: &Expression,
    var_name: &str,
    parent_ref: &str,
    child_node_idx: usize,
    needs_placeholder: bool,
    tb: &mut TemplateBuilder,
) -> String {
    if needs_placeholder {
        let p_var = tb.hoist_placeholder_ref(parent_ref, child_node_idx);
        // Mixed-content static child — `_setChildAt` mounts a VNode/VNode[]
        // value at the placeholder position, else replaces it with a text
        // node (the historical shape). Mirrors JS.
        tb.needs_set_child_at = true;
        tb.push_static_setter(
            format!("_setChildAt({}, {}, {})", parent_ref, p_var, expr_text),
            !is_plain_child_expr(expr_node),
        );
        "<!>".to_string()
    } else {
        // Sole static child — `_setChild` mounts a VNode/VNode[] value into the
        // element, else sets textContent exactly as before. Mirrors JS.
        tb.needs_set_child = true;
        tb.push_static_setter(
            format!("_setChild({}, {})", var_name, expr_text),
            !is_plain_child_expr(expr_node),
        );
        String::new()
    }
}

// Strength-reduce children[N]/childNodes[N] to a firstChild/nextSibling walk.
// The live HTMLCollection/NodeList indexed getter is measurably slower than
// direct pointer reads (~3.8% on create-heavy mounts; SolidJS emits the walk
// form for the same reason). children[] (element collection, skips text) maps to
// firstElementChild/nextElementSibling; childNodes[] (node list) maps to
// firstChild/nextSibling. Falls back to indexed past 8 hops. MUST stay byte-for-
// byte identical to jsx.ts:childNodeAccessor (native-equivalence tests enforce).
/// The fully-expanded pointer walk to child `idx` of `base` — the stable
/// IDENTITY of that node, used as the memo key regardless of which shorter
/// expression is ultimately emitted for it. `base` must already be canonical.
/// Mirrors `jsx.ts:canonicalWalk`.
fn canonical_walk(base: &str, idx: usize, mixed: bool) -> String {
    // COMPACT key: one `/c<idx>` (childNodes walk) or `/e<idx>` (element walk)
    // segment per tree level. The fully-expanded dotted walk grew by one
    // segment per SIBLING, so building, hashing and prefix-splitting it cost
    // O(position) per child and O(n^2) per template (an 800-row literal table
    // compiled in 14ms). `chain_from_captured` renders the dotted form only for
    // the part it actually emits.
    format!("{}/{}{}", base, if mixed { 'c' } else { 'e' }, idx)
}

/// Append the dotted walk for `levels` (outermost LAST — they were collected
/// while climbing) to `out`; returns the sibling hops it added.
fn render_levels(out: &mut String, levels: &[(bool, usize)]) -> usize {
    let mut hops = 0;
    for &(mixed, k) in levels.iter().rev() {
        out.push_str(if mixed { ".firstChild" } else { ".firstElementChild" });
        let next = if mixed { ".nextSibling" } else { ".nextElementSibling" };
        for _ in 0..k {
            out.push_str(next);
        }
        hops += k;
    }
    hops
}

/// Build the shortest expression for child `idx` of `parent_ref`, chaining off
/// an already-captured phase-1 const when one is closer than the parent.
/// Mirrors `jsx.ts:childNodeAccessor` — see the long note there for why this is
/// safe (every chained expression is emitted into phase 1, before any mutation).
fn child_node_accessor_tb(
    tb: &mut TemplateBuilder,
    parent_ref: &str,
    idx: usize,
    mixed: bool,
) -> String {
    let base = tb.canonical_base(parent_ref);
    let canonical = canonical_walk(&base, idx, mixed);
    let (expr, hops) = tb.chain_from_captured(&canonical);
    if hops > 8 {
        // The live HTMLCollection/NodeList indexed getter is measurably slower
        // than direct pointer reads (~3.8% on create-heavy mounts; SolidJS emits
        // the walk form for the same reason) — but past 8 hops the chained reads
        // outweigh the getter overhead.
        let indexed = if mixed {
            format!("{}.childNodes[{}]", parent_ref, idx)
        } else {
            format!("{}.children[{}]", parent_ref, idx)
        };
        tb.canonical_of.insert(indexed.clone(), canonical);
        return indexed;
    }
    // The compact key never equals an emitted expression, so always record it.
    tb.canonical_of.insert(expr.clone(), canonical);
    expr
}

/// `sole`: this child is the element's SOLE meaningful JSX child by the SSR
/// emit's own predicate (`ssr_sole_child`) — the construct for which
/// runtime-server elides the `<!--$-->` range markers (`_escSole`). Derived
/// from the UNFLATTENED children, never the flat list: `{null}{acc}` and
/// `<>{acc}</>` render no node for the sibling, so the flat list reads them as
/// sole while SSR marks them. Mirrors jsx.ts `processOneChild` byte-for-byte:
/// it decides the `sole` flag handed to `_mountSlot` and whether a lone
/// reactive text may take the `firstChild` fast form.
/// A `_cond` arm (see `emit_cond_child`). Mirrors jsx.ts `condArm`.
enum CondArm {
    /// Encoded text: `null`, a literal thunk, or a static HTML string literal.
    Text(String),
    /// The branch JSX, preserved as a walked hole and emitted as a thunk.
    Hole(Span),
}

/// Mirrors jsx.ts `condArm`.
fn cond_arm(raw: &Expression, ctx: &mut Ctx) -> Option<CondArm> {
    let b = unwrap_type_layers(raw);
    match b {
        Expression::Identifier(id) => {
            if id.name == "undefined" {
                Some(CondArm::Text("null".to_string()))
            } else {
                None
            }
        }
        Expression::NullLiteral(_) | Expression::BooleanLiteral(_) => Some(CondArm::Text("null".to_string())),
        Expression::StringLiteral(_) | Expression::NumericLiteral(_) => {
            Some(CondArm::Text(format!("() => {}", ctx.slice(b.span()))))
        }
        Expression::JSXElement(el) => {
            if !cond_el_pure(el, ctx) {
                return None;
            }
            match static_branch_html(el, ctx) {
                Some(h) => Some(CondArm::Text(h)),
                None => Some(CondArm::Hole(b.span())),
            }
        }
        Expression::JSXFragment(frag) => {
            if !cond_children_pure(&frag.children, ctx) {
                return None;
            }
            Some(CondArm::Hole(b.span()))
        }
        _ => None,
    }
}

/// Mirrors jsx.ts `condJsxPure` for an element.
fn cond_el_pure(el: &JSXElement, ctx: &mut Ctx) -> bool {
    // A member tag (`<ui.Panel/>`) is a property read made while building.
    if matches!(el.opening_element.name, JSXElementName::MemberExpression(_)) {
        return false;
    }
    for attr in &el.opening_element.attributes {
        let a = match attr {
            JSXAttributeItem::Attribute(a) => a,
            JSXAttributeItem::SpreadAttribute(_) => return false,
        };
        match &a.value {
            None | Some(JSXAttributeValue::StringLiteral(_)) => {}
            Some(JSXAttributeValue::Element(e)) => {
                if !cond_el_pure(e, ctx) {
                    return false;
                }
            }
            Some(JSXAttributeValue::Fragment(f)) => {
                if !cond_children_pure(&f.children, ctx) {
                    return false;
                }
            }
            Some(JSXAttributeValue::ExpressionContainer(c)) => {
                if let Some(e) = jsx_expr_as_expression(&c.expression) {
                    let name = jsx_attr_name(&a.name);
                    let always_eager = name == "key" || name == "ref" || is_event_handler(&name);
                    if !cond_value_pure(e, always_eager, ctx) {
                        return false;
                    }
                }
            }
        }
    }
    cond_children_pure(&el.children, ctx)
}

/// Mirrors jsx.ts `condValuePure`: a value the emitter defers (`should_wrap`)
/// is read later, in its own binding; anything else is evaluated when the
/// branch is built and must pass `cond_static_expr`.
fn cond_value_pure(e: &Expression, always_eager: bool, ctx: &mut Ctx) -> bool {
    let raw_jsx = matches!(e, Expression::JSXElement(_) | Expression::JSXFragment(_));
    if !always_eager && !raw_jsx && should_wrap(e, ctx) {
        return true;
    }
    cond_static_expr(e, ctx)
}

/// Mirrors jsx.ts `condStaticExpr`: the conservative eager rule. Literals,
/// template literals and operators over allowed operands (not `in` /
/// `instanceof` / `delete`), identifiers `is_dynamic` does not classify as
/// reactive, function literals, array and object literals of allowed parts,
/// and `cond_el_pure` JSX. Any member access, call, `new`, `await`, tagged
/// template, optional chain or spread refuses.
fn cond_static_expr(raw: &Expression, ctx: &mut Ctx) -> bool {
    let n = unwrap_type_layers(raw);
    match n {
        Expression::StringLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::BigIntLiteral(_)
        | Expression::RegExpLiteral(_)
        | Expression::ArrowFunctionExpression(_)
        | Expression::FunctionExpression(_) => true,
        Expression::Identifier(_) => !is_dynamic(n, ctx),
        Expression::TemplateLiteral(t) => t.expressions.iter().all(|e| cond_static_expr(e, ctx)),
        Expression::UnaryExpression(u) => u.operator != UnaryOperator::Delete && cond_static_expr(&u.argument, ctx),
        Expression::BinaryExpression(b) => {
            b.operator != BinaryOperator::In
                && b.operator != BinaryOperator::Instanceof
                && cond_static_expr(&b.left, ctx)
                && cond_static_expr(&b.right, ctx)
        }
        Expression::LogicalExpression(l) => cond_static_expr(&l.left, ctx) && cond_static_expr(&l.right, ctx),
        Expression::ConditionalExpression(c) => {
            cond_static_expr(&c.test, ctx) && cond_static_expr(&c.consequent, ctx) && cond_static_expr(&c.alternate, ctx)
        }
        Expression::ArrayExpression(a) => a.elements.iter().all(|el| match el {
            ArrayExpressionElement::SpreadElement(_) => false,
            _ => el.as_expression().map_or(true, |e| cond_static_expr(e, ctx)),
        }),
        Expression::ObjectExpression(o) => o.properties.iter().all(|p| match p {
            ObjectPropertyKind::SpreadProperty(_) => false,
            ObjectPropertyKind::ObjectProperty(prop) => {
                (!prop.computed || prop.key.as_expression().is_some_and(|k| cond_static_expr(k, ctx)))
                    && cond_static_expr(&prop.value, ctx)
            }
        }),
        Expression::JSXElement(el) => cond_el_pure(el, ctx),
        Expression::JSXFragment(f) => cond_children_pure(&f.children, ctx),
        _ => false,
    }
}

/// Mirrors jsx.ts `condJsxPure`'s child loop.
fn cond_children_pure(children: &[JSXChild], ctx: &mut Ctx) -> bool {
    for c in children {
        match c {
            JSXChild::Spread(_) => return false,
            JSXChild::Element(e) => {
                if !cond_el_pure(e, ctx) {
                    return false;
                }
            }
            JSXChild::Fragment(f) => {
                if !cond_children_pure(&f.children, ctx) {
                    return false;
                }
            }
            JSXChild::ExpressionContainer(c) => {
                if let Some(e) = jsx_expr_as_expression(&c.expression) {
                    if !cond_value_pure(e, false, ctx) {
                        return false;
                    }
                }
            }
            _ => {}
        }
    }
    true
}

/// Mirrors jsx.ts `isStaticDomJsx`.
fn is_static_dom_jsx(el: &JSXElement) -> bool {
    if is_component_element(el) {
        return false;
    }
    for attr in &el.opening_element.attributes {
        let a = match attr {
            JSXAttributeItem::Attribute(a) => a,
            JSXAttributeItem::SpreadAttribute(_) => return false,
        };
        match &a.value {
            None | Some(JSXAttributeValue::StringLiteral(_)) => {}
            _ => return false,
        }
        let name = jsx_attr_name(&a.name);
        if name == "key" || name == "ref" || name == "dangerouslySetInnerHTML" || is_event_handler(&name) {
            return false;
        }
    }
    for c in &el.children {
        match c {
            JSXChild::Text(_) => {}
            JSXChild::Element(e) => {
                if !is_static_dom_jsx(e) {
                    return false;
                }
            }
            _ => return false,
        }
    }
    true
}

/// Mirrors jsx.ts `staticBranchHtml`.
fn static_branch_html(el: &JSXElement, ctx: &mut Ctx) -> Option<String> {
    if ctx.wrapped_jsx_depth > 0 || is_self_closing(el) || root_flag(el, ctx) != 0 {
        return None;
    }
    if !is_static_dom_jsx(el) {
        return None;
    }
    // The template emitter's own eligibility (`try_template_emit`): raw-text
    // elements, void elements with children and property-only attributes are
    // refused there, so they are not baked here either. Mirrors jsx.ts.
    if template_element_count(el, true, ctx.templatize_component_children, in_foreign_content(el, ctx), Some(ctx)) < 1 {
        return None;
    }
    let mut holes: Vec<Span> = Vec::new();
    let call = build_template_call(el, ctx, &mut holes, false)?;
    let inner = call.strip_prefix("_tpl(")?.strip_suffix(", () => null)")?;
    if !inner.starts_with('"') || !inner.ends_with('"') {
        return None;
    }
    Some(inner.to_string())
}

/// The `_cond` arm whose JSX sits at `start..end` inside a conditional child of
/// this template (see `emit_cond_child`), searched like
/// `find_jsx_child_expr_by_span`.
fn find_cond_arm_by_span<'a>(children: &'a [JSXChild<'a>], start: u32, end: u32) -> Option<&'a Expression<'a>> {
    for child in children {
        match child {
            JSXChild::ExpressionContainer(c) => {
                if let Some(e) = jsx_expr_as_expression(&c.expression) {
                    let mut body = unwrap_type_layers(e);
                    if let Expression::ArrowFunctionExpression(arrow) = body {
                        if arrow.params.items.is_empty() && arrow.params.rest.is_none() {
                            if let Some(b) = arrow.get_expression() {
                                body = unwrap_type_layers(b);
                            }
                        }
                    }
                    let arms: [Option<&Expression>; 2] = match body {
                        Expression::ConditionalExpression(ce) => [Some(&ce.consequent), Some(&ce.alternate)],
                        Expression::LogicalExpression(le) if le.operator == LogicalOperator::And => {
                            [Some(&le.right), None]
                        }
                        _ => [None, None],
                    };
                    for arm in arms.into_iter().flatten() {
                        let u = unwrap_type_layers(arm);
                        if u.span().start == start && u.span().end == end {
                            return Some(u);
                        }
                    }
                }
            }
            JSXChild::Element(c) => {
                if let Some(found) = find_cond_arm_by_span(&c.children, start, end) {
                    return Some(found);
                }
            }
            JSXChild::Fragment(frag) => {
                if let Some(found) = find_cond_arm_by_span(&frag.children, start, end) {
                    return Some(found);
                }
            }
            _ => {}
        }
    }
    None
}

/// A conditional child as a `_cond` branch primitive. Mirrors jsx.ts
/// `emitCondChild` byte-for-byte (see there for the encodings).
fn emit_cond_child(
    expr: &Expression,
    parent_ref: &str,
    child_node_idx: usize,
    sole: bool,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> bool {
    let (test, cons, alt): (&Expression, &Expression, Option<&Expression>) = match expr {
        Expression::ConditionalExpression(ce) => (&ce.test, &ce.consequent, Some(&ce.alternate)),
        Expression::LogicalExpression(le) if le.operator == LogicalOperator::And => (&le.left, &le.right, None),
        _ => return false,
    };
    if !is_dynamic(test, ctx) || contains_jsx_in_expr(test) {
        return false;
    }
    let a = match cond_arm(cons, ctx) {
        Some(a) => a,
        None => return false,
    };
    let b = match alt {
        None => CondArm::Text("0".to_string()),
        Some(alt) => match cond_arm(alt, ctx) {
            Some(b) => b,
            None => return false,
        },
    };
    let t = unwrap_type_layers(test);
    let mut receiver = String::new();
    let test_arg = match try_direct_signal_ref(t, true, ctx) {
        Some((r, is_member, recv)) if !is_member || recv.is_some() => {
            if let Some(rv) = recv {
                receiver = rv;
            }
            r
        }
        _ => format!("() => ({})", slice_expr(t, ctx)),
    };
    let mut arm_arg = |arm: CondArm, expr: &Expression, tb: &mut TemplateBuilder| -> String {
        match arm {
            CondArm::Text(t) => t,
            CondArm::Hole(sp) => {
                ctx.cond_arms.insert(sp.start);
                let hole = format!("() => ({})", tb.register_hole(sp));
                tb.take_early(hole, Part::Expr(expr), true, ctx)
            }
        }
    };
    let a_arg = arm_arg(a, cons, tb);
    let b_arg = arm_arg(b, alt.unwrap_or(cons), tb);
    tb.needs_cond = true;
    let placeholder = tb.hoist_placeholder_ref(parent_ref, child_node_idx);
    let d = tb.next_disp();
    let tail = if !receiver.is_empty() {
        format!(", {}, {}", if sole { 1 } else { 0 }, receiver)
    } else if sole {
        ", 1".to_string()
    } else {
        String::new()
    };
    tb.bind_lines.push(format!(
        "const {} = _cond({}, {}, {}, {}, {}{})",
        d, test_arg, a_arg, b_arg, parent_ref, placeholder, tail
    ));
    true
}

fn process_one_child(
    child: &FlatChild,
    var_name: &str,
    parent_ref: &str,
    use_mixed: bool,
    use_multi_expr: bool,
    child_node_idx: usize,
    sole: bool,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> Option<String> {
    // Emitted only for the sole shape, so every other slot's emit is
    // byte-identical to before (mirrors jsx.ts `soleArg`).
    let sole_arg = if sole { ", true" } else { "" };
    match child {
        FlatChild::Text(html) => Some(html.clone()),
        FlatChild::Component(comp) => {
            // The component's own source range is PRESERVED as a hole rather
            // than sliced. Slicing would emit the raw text and silently drop
            // every transformation the walk applies inside it — `_rp` wrapping
            // on its props (so a signal-driven prop freezes) and any nested
            // `_tpl`. That cost 6 of 26
            // `ui-showcase-regression` specs when the JS emit sliced. The hole
            // is walked by `try_template_emit` and spliced back in by the
            // bracketed replacement.
            let d = tb.next_disp();
            let vnode = tb.register_hole(comp.span());
            let vnode = tb.take_early(vnode, Part::Element(comp), false, ctx);
            // Always the APPEND path. A component only reaches here in the
            // `[element*][component+]` shape (`process_children` bails every
            // other one), where nothing baked follows it — so appending in
            // source order is already the right position and no placeholder
            // comment is needed. The `<!>` + `_mountSlot` variant this replaces
            // was correct but unadoptable: a template containing a comment is
            // refused by `templateSignature`, so the subtree cloned and swapped.
            tb.needs_mount_child = true;
            tb.bind_lines
                .push(format!("const {} = _mountChild({}, {}, null)", d, vnode, parent_ref));
            Some(String::new())
        }
        FlatChild::Element(el, elem_idx) => {
            let child_accessor = if use_mixed {
                child_node_accessor_tb(tb, parent_ref, child_node_idx, true)
            } else {
                child_node_accessor_tb(tb, parent_ref, *elem_idx, false)
            };
            process_element(el, &child_accessor, tb, ctx)
        }
        FlatChild::Expression(raw_expr) => {
            // Mirrors jsx.ts: a lone text expression SSR does NOT treat as sole
            // arrives MARKED and needs the `_textSlot` placeholder form.
            let needs_placeholder = use_mixed || use_multi_expr || !sole;
            // PZ-05 fix: TS type-only layers (`as T` / `satisfies T` / `!`)
            // and parens are value-transparent — unwrap BEFORE classification
            // so `{(() => x()) as never}` classifies (and emits) identically
            // to `{() => x()}`. Pre-fix the wrapped accessor fell through to
            // the STATIC bake arm and stringified the function SOURCE into
            // the DOM. Mirrors the JS backend's processOneChild exactly.
            let expr = unwrap_type_layers(raw_expr);
            let was_type_wrapped = !std::ptr::eq(expr as *const _, *raw_expr as *const _);
            let (expr_text, is_reactive) = unwrap_accessor(expr, ctx);
            // An expression child that BUILDS JSX is a PRESERVED hole, walked in
            // place by `try_template_emit` like an absorbed component child —
            // never a source slice the walk cannot see. A function child IS the
            // slot's accessor and is preserved whole. Mirrors jsx.ts
            // `processOneChild` (`holdsJsx` / `holeArg`) and `client_walks_hole`.
            // A hole in SVG/MathML content is preserved and walked too, but its
            // JSX keeps the h() path (`h_path_holes`), as `wrap_walked` keeps an
            // h()-path child's. Mirrors jsx.ts `hPathHoles`.
            let walk = contains_jsx_in_expr(expr);
            if walk && ctx.foreign_holes.contains(&raw_expr.span().start) {
                ctx.h_path_holes.insert(expr.span().start);
            }
            let is_fn_child = matches!(
                expr,
                Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
            );
            let hole_arg = |tb: &mut TemplateBuilder, accessor: bool| -> String {
                let h = tb.register_hole(expr.span());
                if accessor && !is_fn_child {
                    format!("() => ({})", h)
                } else if matches!(expr, Expression::SequenceExpression(_)) {
                    // The hole is an argument, so a comma expression keeps its brackets (see `slice_expr`).
                    format!("({})", h)
                } else {
                    h
                }
            };
            let is_element_valued_ident = matches!(
                expr,
                Expression::Identifier(id) if ctx.element_vars.contains(id.name.as_str())
            );
            if (!walk && is_children_expression(expr, &expr_text)) || is_element_valued_ident {
                tb.needs_mount_slot = true;
                let placeholder = tb.hoist_placeholder_ref(parent_ref, child_node_idx);
                let d = tb.next_disp();
                // Mirrors the JS backend: a DYNAMIC children expression is
                // wrapped in an accessor via the same `should_wrap` the h()/SSR
                // emit uses, so the client carries the same number of reactive
                // levels as the server markup (see jsx.ts for the failure).
                let slot_arg = if is_children_expression(expr, &expr_text) && should_wrap(expr, ctx) {
                    format!("() => ({})", expr_text)
                } else {
                    tb.take_early(expr_text.clone(), Part::Expr(expr), false, ctx)
                };
                tb.bind_lines.push(format!(
                    "const {} = _mountSlot({}, {}, {}{})",
                    d, slot_arg, parent_ref, placeholder, sole_arg
                ));
                return Some("<!>".to_string());
            }
            // PZ-02 fix: a call to an in-file JSX-returning helper
            // (`{cell(x)}`, incl. the accessor form `{() => cell(x)}`) must
            // MOUNT via `_mountSlot`, not bind as reactive TEXT — pre-fix it
            // emitted `_bind(() => { __t0.data = cell(x) })`, stringifying
            // the returned VNode to "[object Object]". Always wrapped in an
            // accessor so args reading signals re-render the slot. Mirrors
            // the JS backend exactly; cross-file callees are NOT routed.
            if is_jsx_helper_call(expr, ctx) {
                tb.needs_mount_slot = true;
                let placeholder = tb.hoist_placeholder_ref(parent_ref, child_node_idx);
                let d = tb.next_disp();
                let slot_arg = if walk {
                    let hole = hole_arg(tb, true);
                    tb.take_early(hole, Part::Expr(expr), true, ctx)
                } else {
                    format!("() => ({})", expr_text)
                };
                tb.bind_lines.push(format!(
                    "const {} = _mountSlot({}, {}, {}{})",
                    d, slot_arg, parent_ref, placeholder, sole_arg
                ));
                return Some("<!>".to_string());
            }
            // Element-conditional / inline-JSX child (`{cond() ? <A/> : <B/>}`,
            // `{n() && <List/>}`, `.map(x => <li/>)`): route through `_mountSlot`
            // so the wrapper keeps the `_tpl` fast path. `_mountSlot` →
            // `mountChild` → `mountReactive` handles a reactive element-returning
            // accessor (disposal + swap on signal change). Reactive bodies are
            // re-wrapped into an accessor; a static element-conditional is passed
            // bare (mounts once). Direct JSX element/fragment children
            // (`{<span/>}`) are excluded — they keep the static-hoist path (the
            // count gate bails the template upstream) — but the TYPE-WRAPPED
            // form (`{(<span/>) as never}`) reaches here and routes through
            // `_mountSlot` on the unwrapped slice (PZ-05).
            let expr_is_direct_jsx =
                matches!(expr, Expression::JSXElement(_) | Expression::JSXFragment(_));
            if contains_jsx_in_expr(expr) && (!expr_is_direct_jsx || was_type_wrapped) {
                // `{() => (T ? A : B)}`, the documented reactive idiom, is the
                // same conditional: its body is lowered when it is exactly one.
                // Mirrors jsx.ts `condExpr`.
                let cond_expr: &Expression = match expr {
                    Expression::ArrowFunctionExpression(arrow)
                        if !arrow.r#async && arrow.params.items.is_empty() && arrow.params.rest.is_none() =>
                    {
                        match arrow.get_expression() {
                            Some(body) => unwrap_type_layers(body),
                            None => expr,
                        }
                    }
                    _ => expr,
                };
                if is_reactive
                    && !ctx.foreign_holes.contains(&raw_expr.span().start)
                    && emit_cond_child(cond_expr, parent_ref, child_node_idx, sole, tb, ctx)
                {
                    return Some("<!>".to_string());
                }
                tb.needs_mount_slot = true;
                let placeholder = tb.hoist_placeholder_ref(parent_ref, child_node_idx);
                let d = tb.next_disp();
                let slot_arg = if walk {
                    hole_arg(tb, is_reactive)
                } else if is_reactive {
                    format!("() => ({})", expr_text)
                } else {
                    expr_text.clone()
                };
                let slot_arg = tb.take_early(slot_arg, Part::Expr(expr), is_reactive, ctx);
                tb.bind_lines.push(format!(
                    "const {} = _mountSlot({}, {}, {}{})",
                    d, slot_arg, parent_ref, placeholder, sole_arg
                ));
                return Some("<!>".to_string());
            }
            let cx_sp = expr.span();
            if is_reactive {
                ctx.lens(
                    cx_sp.start,
                    cx_sp.end,
                    "reactive",
                    "live — this text re-renders whenever its signals change".to_string(),
                );
                Some(emit_reactive_text_child(
                    &expr_text,
                    expr,
                    var_name,
                    parent_ref,
                    child_node_idx,
                    needs_placeholder,
                    tb,
                    ctx,
                ))
            } else {
                ctx.lens(
                    cx_sp.start,
                    cx_sp.end,
                    "static-text",
                    "baked once into the DOM — never re-renders (no signal read here)".to_string(),
                );
                let expr_text = tb.take_early(expr_text, Part::Expr(expr), false, ctx);
                Some(emit_static_text_child(
                    &expr_text,
                    expr,
                    var_name,
                    parent_ref,
                    child_node_idx,
                    needs_placeholder,
                    tb,
                ))
            }
        }
    }
}

fn process_children(
    el: &JSXElement,
    var_name: &str,
    accessor: &str,
    tb: &mut TemplateBuilder,
    ctx: &mut Ctx,
) -> Option<(String, bool)> {
    // Text fusion (see `fuse_text_children`): ONE accessor child in the
    // sole-dynamic-text form — `' '` baked, `.firstChild` bound. Mirrors JS.
    let fused = fuse_text_children(el, ctx, false, &mut |text, expr, ctx| {
        tb.take_early(text, Part::Expr(expr), false, ctx)
    });
    if let Some(fused) = fused {
        let parent_ref = if accessor == "__root" { "__root" } else { var_name };
        let html = emit_fused_text_child(&fused, var_name, parent_ref, tb);
        return Some((html, false));
    }
    // All-static mix: the sole static child shape — empty element, one
    // `_setChild`. Mirrors JS.
    let fused_static = fuse_text_children(el, ctx, true, &mut |text, expr, ctx| {
        tb.take_early(text, Part::Expr(expr), false, ctx)
    });
    if let Some(fused) = fused_static {
        tb.needs_set_child = true;
        // `_fuse` returns an accessor when a part may be a function. Mirrors JS.
        let may_bind = el.children.iter().any(|c| match c {
            JSXChild::ExpressionContainer(container) => jsx_expr_as_expression(&container.expression)
                .map_or(false, |e| !is_plain_child_expr(e)),
            _ => false,
        });
        tb.push_static_setter(format!("_setChild({}, {})", var_name, fused), may_bind);
        return Some((String::new(), false));
    }
    let flat = flatten_children(&el.children, ctx.templatize_component_children);
    let has_component = flat.iter().any(|c| matches!(c, FlatChild::Component(_)));
    // Re-derived from the SAME predicate on the SAME input the prescan used, so
    // this can only fire if the two ever disagree — in which case bailing is the
    // safe outcome, not the emit of a shape the prescan did not price.
    if has_component && !absorbs_component_children(&el.children) {
        return None;
    }
    let (use_mixed, use_multi_expr) = analyze_children(&flat);
    // The SSR emit's sole-child verdict, on the element's UNFLATTENED JSX
    // children — the one predicate both emits must share (mirrors jsx.ts).
    let ssr_sole_expr: Option<&Expression> =
        ssr_sole_child(el).and_then(|i| match &el.children[i] {
            JSXChild::ExpressionContainer(c) => jsx_expr_as_expression(&c.expression),
            _ => None,
        });
    let parent_ref = if accessor == "__root" {
        "__root"
    } else {
        var_name
    };
    let mut html = String::new();
    let mut child_node_idx = 0;
    for child in &flat {
        let sole = match (child, ssr_sole_expr) {
            (FlatChild::Expression(e), Some(se)) => std::ptr::eq(*e, se),
            _ => false,
        };
        let child_html = process_one_child(
            child,
            var_name,
            parent_ref,
            use_mixed,
            use_multi_expr,
            child_node_idx,
            sole,
            tb,
            ctx,
        )?;
        html.push_str(&child_html);
        child_node_idx += 1;
    }
    // MOUNT HOLE — mirrors jsx.ts:processChildren. This element's TRAILING
    // children are absorbed COMPONENTs taking the append path, so the template
    // ends short and the rest is filled at mount by `_mountChild` calls;
    // declaring it lets hydration adopt the element instead of rejecting its
    // server range as extra elements. The hole needs no extent marker and adds
    // no SSR bytes — it always runs to the element's own closing tag — and the
    // count of baked children before it is read off the template by the runtime
    // rather than stated here.
    let is_hole = !use_mixed && has_component;
    Some((html, is_hole))
}

// ─── Component props detection ──────────────────────────────────────────────

fn maybe_register_component_props_fn(func: &oxc_ast::ast::Function, ctx: &mut Ctx) {
    // Taken unconditionally so a pending declarator name never leaks.
    let decl_name = ctx.fold_decl_name.take();
    if func.params.items.is_empty() {
        return;
    }
    let first = &func.params.items[0];
    if let BindingPattern::BindingIdentifier(id) = &first.pattern {
        if func.body.is_some() {
            if function_contains_jsx(func) {
                register_props_name(ctx, id.name.as_str());
                let capitalized = if func.is_function_declaration() {
                    func.id.as_ref().is_some_and(|i| is_capitalized(i.name.as_str()))
                } else {
                    decl_name.is_some()
                };
                if capitalized {
                    let mut c = BindingWriteCounter { name: id.name.as_str(), count: 0 };
                    c.visit_function(func, oxc_syntax::scope::ScopeFlags::empty());
                    if c.count == 1 {
                        register_fold_props_name(ctx, id.name.as_str());
                    }
                }
            }
        }
    }
}

fn maybe_register_component_props_arrow(arrow: &ArrowFunctionExpression, ctx: &mut Ctx) {
    let decl_name = ctx.fold_decl_name.take();
    if arrow.params.items.is_empty() {
        return;
    }
    let first = &arrow.params.items[0];
    if let BindingPattern::BindingIdentifier(id) = &first.pattern {
        if arrow_contains_jsx(arrow) {
            register_props_name(ctx, id.name.as_str());
            if decl_name.is_some() {
                let mut c = BindingWriteCounter { name: id.name.as_str(), count: 0 };
                c.visit_arrow_function_expression(arrow);
                if c.count == 1 {
                    register_fold_props_name(ctx, id.name.as_str());
                }
            }
        }
    }
}

/// A capitalized `const X = (…) => …` / `const X = function (…) {…}`
/// declarator marks its initializer as a component for the static-prop fold.
/// Mirrors jsx.ts `isCapitalizedComponent`'s declarator arm.
fn set_fold_decl_name(declarator: &VariableDeclarator, init: &Expression, ctx: &mut Ctx) {
    ctx.fold_decl_name = None;
    if !matches!(init, Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)) {
        return;
    }
    if let BindingPattern::BindingIdentifier(id) = &declarator.id {
        if is_capitalized(id.name.as_str()) {
            ctx.fold_decl_name = Some(id.name.to_string());
        }
    }
}

/// Enter a function body: a COMPONENT nested in a callback (`test('…', () => {
/// function Page() {…} })`) starts at callback depth 0, so its `signal()` /
/// prop-derived consts are tracked exactly as at module level. Returns the depth
/// the caller restores on leaving. Mirrors the JS `outerCallbackDepth` reset in
/// `walkNode`.
fn enter_component_body(is_component: bool, ctx: &mut Ctx) -> u32 {
    let outer = ctx.callback_depth;
    if is_component {
        ctx.callback_depth = 0;
    }
    outer
}

/// `function Card(…) {…}` — a capitalized function declaration (jsx.ts
/// `isCapitalizedComponent`'s declaration arm).
fn is_capitalized_fn_decl(func: &oxc_ast::ast::Function) -> bool {
    func.id.as_ref().is_some_and(|i| is_capitalized(i.name.as_str()))
}

fn is_capitalized(name: &str) -> bool {
    name.as_bytes().first().is_some_and(|b| b.is_ascii_uppercase())
}

/// Counts how often `name` is BOUND or WRITTEN inside a function, nested
/// functions included. Mirrors jsx.ts `countBindingsAndWrites`: a props param
/// is fold-eligible only when the count is exactly 1 (the param itself).
struct BindingWriteCounter<'n> {
    name: &'n str,
    count: u32,
}

impl<'a, 'n> Visit<'a> for BindingWriteCounter<'n> {
    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        if it.name.as_str() == self.name {
            self.count += 1;
        }
    }
    fn visit_simple_assignment_target(&mut self, it: &SimpleAssignmentTarget<'a>) {
        if plain::simple_target_identifier(it).is_some_and(|id| id.name.as_str() == self.name) {
            self.count += 1;
        }
        oxc_ast_visit::walk::walk_simple_assignment_target(self, it);
    }
    fn visit_assignment_target_property_identifier(
        &mut self,
        it: &AssignmentTargetPropertyIdentifier<'a>,
    ) {
        if it.binding.name.as_str() == self.name {
            self.count += 1;
        }
        oxc_ast_visit::walk::walk_assignment_target_property_identifier(self, it);
    }
}

fn register_fold_props_name(ctx: &mut Ctx, name: &str) {
    if ctx.fold_props.insert(name.to_string()) {
        ctx.prop_derived_log.push(ScopeLog::Fold(name.to_string()));
    }
}

/// Static-prop fold emit (mirrors jsx.ts `foldPropEmit`): `_pp(props, "k")`
/// for an exact pass-through, `_pk(…) ? (e) : _rp(() => e)` for an expression
/// built only from fold-eligible `props.k` reads, primitive literals and
/// operators that cannot run user code on primitives.
fn fold_prop_emit(expr: &Expression, inner: &str, ctx: &mut Ctx) -> Option<String> {
    if ctx.fold_props.is_empty() {
        return None;
    }
    fn member_key(e: &Expression, fold: &FxHashSet<String>) -> Option<String> {
        if let Expression::StaticMemberExpression(m) = e {
            if m.optional {
                return None;
            }
            if let Expression::Identifier(obj) = &m.object {
                if fold.contains(obj.name.as_str()) {
                    return Some(format!("{}, \"{}\"", obj.name, m.property.name));
                }
            }
        }
        None
    }
    fn ok(e: &Expression, fold: &FxHashSet<String>, reads: &mut Vec<String>) -> bool {
        let e = unwrap_type_layers(e);
        match e {
            Expression::StringLiteral(_)
            | Expression::NumericLiteral(_)
            | Expression::BooleanLiteral(_)
            | Expression::NullLiteral(_) => true,
            Expression::StaticMemberExpression(_) => match member_key(e, fold) {
                Some(k) => {
                    if !reads.contains(&k) {
                        reads.push(k);
                    }
                    true
                }
                None => false,
            },
            Expression::TemplateLiteral(t) => t.expressions.iter().all(|x| ok(x, fold, reads)),
            Expression::UnaryExpression(u) => {
                u.operator != UnaryOperator::Delete && ok(&u.argument, fold, reads)
            }
            Expression::BinaryExpression(b) => {
                b.operator != BinaryOperator::In
                    && b.operator != BinaryOperator::Instanceof
                    && ok(&b.left, fold, reads)
                    && ok(&b.right, fold, reads)
            }
            Expression::LogicalExpression(l) => ok(&l.left, fold, reads) && ok(&l.right, fold, reads),
            Expression::ConditionalExpression(c) => {
                ok(&c.test, fold, reads) && ok(&c.consequent, fold, reads) && ok(&c.alternate, fold, reads)
            }
            _ => false,
        }
    }
    let top = unwrap_type_layers(expr);
    if let Some(k) = member_key(top, &ctx.fold_props) {
        ctx.needs_pp_import = true;
        return Some(format!("_pp({})", k));
    }
    let mut reads: Vec<String> = Vec::new();
    if !ok(top, &ctx.fold_props, &mut reads) || reads.is_empty() {
        return None;
    }
    ctx.needs_pk_import = true;
    ctx.needs_rp_import = true;
    let conds: Vec<String> = reads.iter().map(|r| format!("_pk({})", r)).collect();
    Some(format!("{} ? ({}) : _rp(() => {})", conds.join(" && "), inner, inner))
}

/// Does a function contain JSX ANYWHERE — params, body, nested functions and
/// callbacks included (`return items.map((i) => <li/>)`, `return { render: ()
/// => <b/> }`)? Mirrors the JS `maybeRegisterComponentProps` `checkJSX` walk,
/// which visits every child. The shape-by-shape statement/expression matcher
/// this replaces missed calls, object literals and more, so a component whose
/// JSX sat in a `.map` callback never had its props registered and a
/// `title={p.x}` there compiled to a one-time read on the native backend only.
fn function_contains_jsx(func: &oxc_ast::ast::Function) -> bool {
    let mut finder = JsxAnywhere { found: false };
    finder.visit_function(func, oxc_syntax::scope::ScopeFlags::empty());
    finder.found
}

fn arrow_contains_jsx(arrow: &ArrowFunctionExpression) -> bool {
    let mut finder = JsxAnywhere { found: false };
    finder.visit_arrow_function_expression(arrow);
    finder.found
}

struct JsxAnywhere {
    found: bool,
}

impl<'a> Visit<'a> for JsxAnywhere {
    fn visit_jsx_element(&mut self, _it: &JSXElement<'a>) {
        self.found = true;
    }
    fn visit_jsx_fragment(&mut self, _it: &JSXFragment<'a>) {
        self.found = true;
    }
}

// ─── Prop-derived variable collection ────────────────────────────────────────

/// Would evaluating this initializer TWICE be observable — does it mint state
/// anywhere, not only at its root? Mirrors `initMintsState` in jsx.ts (see its
/// doc comment for the rule): a stateful call (`is_stateful_call_expr`), a
/// `new` other than a value constructor, a class expression, a write (`=`,
/// `++`, `delete`) or an `await` / `yield`, at any depth,
/// including the body of a function the evaluation can invoke (a call / `new`
/// callee or argument) — a function that is only created runs nothing.
/// A generic `Visit` walk, so it reaches every node kind the JS child walk does.
fn init_mints_state(init: &Expression) -> bool {
    struct StateFinder {
        found: bool,
        // Can evaluating the initializer run the function about to be visited?
        // Only as a call / `new` callee or argument (through parentheses and
        // type layers) — the JS twin's `invocable` flag.
        invocable: bool,
    }
    impl<'a> Visit<'a> for StateFinder {
        fn visit_expression(&mut self, it: &Expression<'a>) {
            if self.found {
                return;
            }
            match it {
                // Decided in `visit_function` / `visit_arrow_function_expression`,
                // which also see class and object methods and declarations.
                Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => {
                    oxc_ast_visit::walk::walk_expression(self, it);
                }
                Expression::ParenthesizedExpression(_)
                | Expression::TSAsExpression(_)
                | Expression::TSSatisfiesExpression(_)
                | Expression::TSNonNullExpression(_)
                | Expression::TSTypeAssertion(_) => {
                    oxc_ast_visit::walk::walk_expression(self, it);
                }
                _ => {
                    let effectful = match it {
                        Expression::NewExpression(n) => !is_value_constructor(&n.callee),
                        Expression::ClassExpression(_)
                        | Expression::AssignmentExpression(_)
                        | Expression::UpdateExpression(_)
                        | Expression::AwaitExpression(_)
                        | Expression::YieldExpression(_) => true,
                        Expression::UnaryExpression(u) => u.operator == UnaryOperator::Delete,
                        _ => false,
                    };
                    if effectful {
                        self.found = true;
                        return;
                    }
                    self.invocable = false;
                    oxc_ast_visit::walk::walk_expression(self, it);
                }
            }
            self.invocable = false;
        }
        fn visit_function(&mut self, it: &Function<'a>, flags: oxc_syntax::scope::ScopeFlags) {
            if self.found || !self.invocable {
                return;
            }
            self.invocable = false;
            oxc_ast_visit::walk::walk_function(self, it, flags);
        }
        fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
            if self.found || !self.invocable {
                return;
            }
            self.invocable = false;
            oxc_ast_visit::walk::walk_arrow_function_expression(self, it);
        }
        // Calls are visited here, not in `visit_expression`, so a call inside an
        // optional chain (`a?.useX()`, a ChainElement) is classified too.
        fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
            if self.found {
                return;
            }
            let stateful = match &it.callee {
                Expression::Identifier(id) => is_stateful_call(id.name.as_str()),
                Expression::StaticMemberExpression(m) => {
                    is_factory_convention_name(m.property.name.as_str())
                }
                _ => false,
            };
            if stateful {
                self.found = true;
                return;
            }
            self.invocable = true;
            self.visit_expression(&it.callee);
            for arg in &it.arguments {
                // A spread's operand is not itself an argument (JS twin: the
                // SpreadElement node is not a pass-through layer).
                self.invocable = !matches!(arg, Argument::SpreadElement(_));
                self.visit_argument(arg);
            }
            self.invocable = false;
        }
    }
    let mut finder = StateFinder { found: false, invocable: false };
    finder.visit_expression(init);
    finder.found
}

fn collect_prop_derived(decl: &VariableDeclaration, ctx: &mut Ctx) {
    // Handle splitProps regardless of kind
    for declarator in &decl.declarations {
        if let BindingPattern::ArrayPattern(arr) = &declarator.id {
            if let Some(Expression::CallExpression(call)) = &declarator.init {
                if let Expression::Identifier(callee) = &call.callee {
                    if callee.name.as_str() == "splitProps" {
                        for el in arr.elements.iter().flatten() {
                            if let BindingPattern::BindingIdentifier(id) = el {
                                register_props_name(ctx, id.name.as_str());
                            }
                        }
                    }
                }
            }
        }
    }

    // Element-valued bindings (const OR let, any scope): initializer is
    // DIRECTLY a JSX element/fragment, optionally parenthesized. Captured
    // before the const-only / callback-depth gates below — a stored element
    // used as a bare child must mount in every scope. Mirrors the JS
    // backend's `elementVars` collection exactly (1:1).
    for declarator in &decl.declarations {
        if let BindingPattern::BindingIdentifier(id) = &declarator.id {
            if let Some(init) = &declarator.init {
                let mut e = init;
                while let Expression::ParenthesizedExpression(p) = e {
                    e = &p.expression;
                }
                if matches!(e, Expression::JSXElement(_) | Expression::JSXFragment(_)) {
                    ctx.element_vars.insert(id.name.to_string());
                } else if is_jsx_collection_init(e) {
                    // Array-of-JSX or map-of-JSX const — mount it (renders
                    // arrays) instead of text-coercing the VNode[] to
                    // "[object Object]". Mirrors the JS backend.
                    ctx.element_vars.insert(id.name.to_string());
                }
            }
        }
    }

    // PZ-02: track JSX-returning function bindings (const-only — a `let` can
    // be reassigned to a non-JSX fn). Mirrors the JS backend's
    // `collectPropDerivedFromDecl` jsx-fn arm exactly.
    if decl.kind == VariableDeclarationKind::Const {
        for declarator in &decl.declarations {
            if let BindingPattern::BindingIdentifier(id) = &declarator.id {
                if let Some(init) = &declarator.init {
                    if is_jsx_fn_init(init) {
                        ctx.jsx_fn_vars.insert(id.name.to_string());
                    }
                }
            }
        }
    }

    if decl.kind != VariableDeclarationKind::Const {
        return;
    }
    if ctx.callback_depth > 0 {
        return;
    }
    for declarator in &decl.declarations {
        if let BindingPattern::BindingIdentifier(id) = &declarator.id {
            if let Some(init) = &declarator.init {
                if is_stateful_call_expr(init) {
                    // Track signal() and computed() declarations for auto-call
                    if is_signal_call_expr(init) && ctx.signal_vars.insert(id.name.to_string()) {
                        ctx.prop_derived_log.push(ScopeLog::Signal(id.name.to_string()));
                    }
                    // Track createSelector() for .subscribe auto-promotion
                    // in className/attr bindings (see try_direct_selector_ternary).
                    if is_selector_call_expr(init) && ctx.selector_vars.insert(id.name.to_string()) {
                        ctx.prop_derived_log.push(ScopeLog::Selector(id.name.to_string()));
                    }
                    continue;
                }
                // A JSX-bearing initializer — JSX ANYWHERE in it, a function
                // body included — is never inlinable, on any path (#4300). The
                // inlined text is the ORIGINAL source, so its JSX would be
                // re-emitted un-lowered (a plain `h()` reading props once, a
                // fresh element per read; under SSR it drifted against shifted
                // offsets). The const's own JSX compiles with live bindings.
                // A full walk, mirroring the JS backend's `containsJsx`.
                if contains_jsx_in_expr(init) {
                    continue;
                }
                // A factory call or `new` ANYWHERE in the initializer (not only
                // at its root, checked above): inlining would mint fresh state
                // per use site. Mirrors the JS backend's `initMintsState`.
                if init_mints_state(init) {
                    continue;
                }
                // A factory call or `new` ANYWHERE in the initializer (not only
                // at its root, checked above): inlining would mint fresh state
                // per use site. Mirrors the JS backend's `initMintsState`.
                if init_mints_state(init) {
                    continue;
                }
                if reads_from_props(init, &ctx.props_names)
                    || references_prop_derived(init, &ctx.prop_derived_vars)
                {
                    let free = collect_alias_free_names(init, ctx);
                    ctx.alias_free_names.insert(init.span().start, free);
                    let prev = ctx
                        .prop_derived_vars
                        .insert(id.name.to_string(), init.span());
                    ctx.prop_derived_log.push(ScopeLog::Alias(id.name.to_string(), prev));
                    // Scoped by the same undo log as the alias itself (JS twin:
                    // `set: 'fn'`): a function initializer in one function must not
                    // let a same-named VALUE initializer in a sibling skip the
                    // staleness bail.
                    let is_fn_init = matches!(
                        init,
                        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
                    );
                    let was_fn_init = ctx.prop_derived_fn_inits.contains(id.name.as_str());
                    if is_fn_init != was_fn_init {
                        ctx.prop_derived_log
                            .push(ScopeLog::FnInit(id.name.to_string(), was_fn_init));
                        if is_fn_init {
                            ctx.prop_derived_fn_inits.insert(id.name.to_string());
                        } else {
                            ctx.prop_derived_fn_inits.remove(id.name.as_str());
                        }
                    }
                }
            }
        }
    }
}

/// Generic "does any expression in this function body satisfy `check`" walk —
/// the registration-side companion to `accesses_props`'s body descent. Mirrors
/// JS `referencesPropDerived` / `readsFromProps`, which descend into function
/// bodies via the generic `forEachChildFast` with NO shadow filtering and NO
/// nested-function skip (membership-only). `check` (e.g. `references_prop_derived`)
/// recurses into deeper expressions — including nested arrows via their own arm —
/// so a prop-derived ref at any depth inside the body registers the const, exactly
/// as JS does (the precise shadow-aware substitution happens later in the inliner).
fn fn_body_any_expr<F: Fn(&Expression) -> bool>(expr: &Expression, check: &F) -> bool {
    let stmts = match expr {
        Expression::ArrowFunctionExpression(a) => match a.get_expression() {
            // Concise arrow — see `fn_body_accesses_props` for why this arm is
            // load-bearing rather than a convenience.
            Some(e) => return check(e),
            None => a.get_function_body().map_or(&[][..], |b| &b.statements),
        },
        Expression::FunctionExpression(f) => match &f.body {
            Some(b) => &b.statements[..],
            None => return false,
        },
        _ => return false,
    };
    stmts.iter().any(|s| stmt_any_expr(s, check))
}

fn stmt_any_expr<F: Fn(&Expression) -> bool>(stmt: &Statement, check: &F) -> bool {
    match stmt {
        Statement::ExpressionStatement(s) => check(&s.expression),
        Statement::ReturnStatement(s) => s.argument.as_ref().map_or(false, |a| check(a)),
        Statement::ThrowStatement(s) => check(&s.argument),
        Statement::VariableDeclaration(d) => d
            .declarations
            .iter()
            .any(|decl| decl.init.as_ref().map_or(false, |i| check(i))),
        Statement::IfStatement(s) => {
            check(&s.test)
                || stmt_any_expr(&s.consequent, check)
                || s.alternate.as_ref().map_or(false, |a| stmt_any_expr(a, check))
        }
        Statement::BlockStatement(b) => b.body.iter().any(|s| stmt_any_expr(s, check)),
        Statement::ForStatement(f) => {
            (match &f.init {
                Some(ForStatementInit::VariableDeclaration(d)) => d
                    .declarations
                    .iter()
                    .any(|decl| decl.init.as_ref().map_or(false, |i| check(i))),
                _ => false,
            }) || f.test.as_ref().map_or(false, |t| check(t))
                || f.update.as_ref().map_or(false, |u| check(u))
                || stmt_any_expr(&f.body, check)
        }
        Statement::ForInStatement(f) => check(&f.right) || stmt_any_expr(&f.body, check),
        Statement::ForOfStatement(f) => check(&f.right) || stmt_any_expr(&f.body, check),
        Statement::WhileStatement(w) => check(&w.test) || stmt_any_expr(&w.body, check),
        Statement::DoWhileStatement(d) => stmt_any_expr(&d.body, check) || check(&d.test),
        Statement::SwitchStatement(s) => {
            check(&s.discriminant)
                || s.cases.iter().any(|case| {
                    case.test.as_ref().map_or(false, |t| check(t))
                        || case.consequent.iter().any(|st| stmt_any_expr(st, check))
                })
        }
        Statement::TryStatement(t) => {
            t.block.body.iter().any(|s| stmt_any_expr(s, check))
                || t
                    .handler
                    .as_ref()
                    .map_or(false, |h| h.body.body.iter().any(|s| stmt_any_expr(s, check)))
                || t
                    .finalizer
                    .as_ref()
                    .map_or(false, |f| f.body.iter().any(|s| stmt_any_expr(s, check)))
        }
        Statement::LabeledStatement(l) => stmt_any_expr(&l.body, check),
        _ => false,
    }
}

/// Does the initializer read `<propsName>.x` anywhere (any depth, nested
/// function bodies included, membership-only — no shadow filtering)? Mirrors
/// the JS backend's `readsFromProps`, which walks every child node. A generic
/// `Visit` walk, not an arm-by-arm match: the enumerated version missed `new`,
/// `await`, tagged templates, sequences and spread arguments, so native left a
/// const the JS backend inlined as a bare captured name.
fn reads_from_props(expr: &Expression, props_names: &FxHashSet<String>) -> bool {
    struct PropsReadFinder<'n> {
        names: &'n FxHashSet<String>,
        found: bool,
    }
    impl<'n> PropsReadFinder<'n> {
        fn is_props(&self, obj: &Expression) -> bool {
            matches!(obj, Expression::Identifier(id) if self.names.contains(id.name.as_str()))
        }
    }
    impl<'a, 'n> Visit<'a> for PropsReadFinder<'n> {
        fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
            if self.is_props(&it.object) {
                self.found = true;
            }
            if !self.found {
                oxc_ast_visit::walk::walk_static_member_expression(self, it);
            }
        }
        fn visit_computed_member_expression(&mut self, it: &ComputedMemberExpression<'a>) {
            if self.is_props(&it.object) {
                self.found = true;
            }
            if !self.found {
                oxc_ast_visit::walk::walk_computed_member_expression(self, it);
            }
        }
        fn visit_private_field_expression(&mut self, it: &PrivateFieldExpression<'a>) {
            if self.is_props(&it.object) {
                self.found = true;
            }
            if !self.found {
                oxc_ast_visit::walk::walk_private_field_expression(self, it);
            }
        }
        // Type-only subtrees are not children in the JS walk (TYPE_ONLY_CHILD_KEYS).
        fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    }
    if props_names.is_empty() {
        return false;
    }
    let mut finder = PropsReadFinder { names: props_names, found: false };
    finder.visit_expression(expr);
    finder.found
}

/// Does the initializer mention a prop-derived name anywhere? Mirrors the JS
/// backend's `referencesPropDerived`: membership-only (NO shadow filtering — a
/// function-valued const whose body rebinds the name still registers; the
/// precise lexical substitution happens at the use site), every identifier
/// except a non-computed member property, at any depth. A generic `Visit`
/// walk for the same reason as `reads_from_props`.
fn references_prop_derived(expr: &Expression, prop_derived: &FxHashMap<String, Span>) -> bool {
    struct RefFinder<'n> {
        vars: &'n FxHashMap<String, Span>,
        found: bool,
    }
    impl<'n> RefFinder<'n> {
        fn hit(&mut self, name: &str) {
            if self.vars.contains_key(name) {
                self.found = true;
            }
        }
    }
    impl<'a, 'n> Visit<'a> for RefFinder<'n> {
        fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
            self.hit(it.name.as_str());
        }
        fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
            self.hit(it.name.as_str());
        }
        fn visit_identifier_name(&mut self, it: &IdentifierName<'a>) {
            self.hit(it.name.as_str());
        }
        fn visit_label_identifier(&mut self, it: &LabelIdentifier<'a>) {
            self.hit(it.name.as_str());
        }
        fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
            // The property name is not a reference.
            self.visit_expression(&it.object);
        }
        fn visit_expression(&mut self, it: &Expression<'a>) {
            if !self.found {
                oxc_ast_visit::walk::walk_expression(self, it);
            }
        }
        // JSX names are `JSXIdentifier`s in the JS AST, never `Identifier`s.
        fn visit_jsx_element_name(&mut self, _: &JSXElementName<'a>) {}
        fn visit_jsx_member_expression(&mut self, _: &JSXMemberExpression<'a>) {}
        // Type-only subtrees are not children in the JS walk (TYPE_ONLY_CHILD_KEYS).
        fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    }
    if prop_derived.is_empty() {
        return false;
    }
    let mut finder = RefFinder { vars: prop_derived, found: false };
    finder.visit_expression(expr);
    finder.found
}

#[cfg(test)]
mod collapse_key_tests {
    use super::*;
    use std::collections::BTreeMap;

    fn m(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    // Oracle values computed from the JS `rocketstyleCollapseKey` (jsx.ts).
    // Any drift here means the Rust key would miss the resolver's site map.
    #[test]
    fn collapse_key_matches_js_oracle() {
        assert_eq!(rocketstyle_collapse_key("Button", &m(&[("state", "primary")]), "Save"), "r7ykck");
        assert_eq!(
            rocketstyle_collapse_key("Button", &m(&[("state", "primary"), ("size", "medium")]), "Save"),
            "1wvmzhu"
        );
        assert_eq!(rocketstyle_collapse_key("Card", &m(&[]), ""), "mzrimv");
        assert_eq!(
            rocketstyle_collapse_key("Box", &m(&[("variant", "a"), ("size", "b"), ("state", "c")]), "Hello World"),
            "1d6hb86"
        );
        // Non-ASCII (BMP) children — exercises the UTF-16 code-unit iteration.
        // "\u{FC}n\u{EF}c\u{F8}d\u{E9}" == "ünïcødé"
        assert_eq!(
            rocketstyle_collapse_key("X", &m(&[("data-x", "1")]), "\u{FC}n\u{EF}c\u{F8}d\u{E9}"),
            "15lz0gt"
        );
    }
}

/// JSON.stringify-equivalent for a string (quotes + escapes control chars the
/// same way JS does) — so the Rust collapse emit is byte-identical to the JS
/// `__rsCollapse(${JSON.stringify(...)}, ...)`.
fn json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        let code = c as u32;
        if c == '"' {
            out.push('\\');
            out.push('"');
        } else if c == '\\' {
            out.push('\\');
            out.push('\\');
        } else if code == 0x08 {
            out.push_str("\\b");
        } else if code == 0x09 {
            out.push_str("\\t");
        } else if code == 0x0A {
            out.push_str("\\n");
        } else if code == 0x0C {
            out.push_str("\\f");
        } else if code == 0x0D {
            out.push_str("\\r");
        } else if code < 0x20 {
            out.push_str(&format!("\\u{:04x}", code));
        } else {
            out.push(c);
        }
    }
    out.push('"');
    out
}

/// FULL-collapse shape detector — byte-for-byte the JS `detectCollapsibleShape`
/// bail catalogue: every attribute a string-literal (no spread, no `{expr}`, no
/// boolean attr), children text-only. Returns sorted props + trimmed text, or
/// None (bail → fallthrough / normal mount).
fn detect_collapsible_shape(
    el: &JSXElement,
) -> Option<(std::collections::BTreeMap<String, String>, String)> {
    let mut props: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
    for attr in &el.opening_element.attributes {
        match attr {
            JSXAttributeItem::Attribute(a) => {
                // Namespaced (`xlink:href`) → bail. The collapse path bakes
                // props into an HTML blob captured from a nested SSR render of
                // the REAL component; a qualified name there is unverified, so
                // it declines DELIBERATELY rather than by a reader accident.
                if is_namespaced_attr_name(&a.name) {
                    return None;
                }
                let name = jsx_attr_name(&a.name).into_owned();
                let v = a.value.as_ref()?; // boolean attr (no value) → bail
                match v {
                    JSXAttributeValue::StringLiteral(lit) => {
                        props.insert(name, js_text(lit.value).into_owned());
                    }
                    _ => return None, // {expr} / dynamic → bail
                }
            }
            JSXAttributeItem::SpreadAttribute(_) => return None, // spread → bail
        }
    }
    let mut children_text = String::new();
    for child in &el.children {
        match child {
            JSXChild::Text(t) => children_text.push_str(t.value.as_str()),
            _ => return None, // element / expression child → bail
        }
    }
    Some((props, children_text.trim().to_string()))
}

/// FULL rocketstyle-collapse — mirror of the JS `tryRocketstyleCollapse`. A
/// candidate component with an all-string-literal-prop, text-only-child shape
/// whose resolver key is present emits `__rsCollapse(html, light, dark,
/// () => __pyrCtx(__pyrUi)().mode === "dark")` (brace-wrapped when rendered as a JSX child).
/// PR-1 scope: full collapse only — a non-full shape keeps the normal mount
/// (the partial / dynamic / element-child fallthrough is a follow-on PR).
fn try_rocketstyle_collapse(el: &JSXElement, ctx: &mut Ctx) -> bool {
    if ctx.collapse.is_none() || ctx.wrapped_jsx_depth > 0 {
        return false;
    }
    let tag = jsx_tag_name(el);
    if tag.is_empty() || is_lower_case(tag) {
        return false;
    }
    let parent_is_jsx = ctx.parent_is_jsx;
    // Candidate gate (shared by full + partial), then full-shape detect. A full
    // shape with an UNRESOLVED key bails outright (a full site has no handlers,
    // so it can never be a partial site); only an ABSENT full shape falls
    // through to the on*-handler partial path — mirroring the JS fallthrough
    // chain `detectCollapsibleShape ? <full> : tryPartialCollapse(...)`.
    let full = {
        let cfg = ctx.collapse.as_ref().unwrap();
        if !cfg.candidates.iter().any(|c| c.as_str() == tag) {
            return false;
        }
        match detect_collapsible_shape(el) {
            Some((props, children_text)) => {
                let key = rocketstyle_collapse_key(tag, &props, &children_text);
                match cfg.sites.get(&key) {
                    Some(site) => {
                        let call = format!(
                            "__rsCollapse({}, {}, {}, () => __pyrCtx(__pyrUi)().mode === \"dark\"{})",
                            json_string(&site.template_html),
                            json_string(&site.light_class),
                            json_string(&site.dark_class),
                            collapse_flag(&site.template_html),
                        );
                        let text = if parent_is_jsx {
                            format!("{{{}}}", call)
                        } else {
                            call
                        };
                        Some((text, site.rule_key.clone(), site.rules.clone()))
                    }
                    None => return false, // full shape, unresolved → bail (never partial)
                }
            }
            None => None, // no full shape → try the on*-handler partial path below
        }
    };
    if let Some((text, rule_key, rules)) = full {
        let span = el.span();
        ctx.replacements.push(Replacement {
            start: span.start,
            end: span.end,
            text,
        });
        ctx.needs_collapse = true;
        if ctx.collapse_rule_keys.insert(rule_key.clone()) {
            ctx.collapse_rules.push((rule_key, rules));
        }
        return true;
    }
    // Fall-through chain (mirrors the JS `tryPartialCollapse || tryDynamicCollapse
    // || tryElementChildCollapse`): on*-handler partial → dynamic-prop ternary →
    // recursively-static element children. `||` short-circuits so each later
    // &mut ctx borrow only happens when the earlier path bailed.
    try_partial_collapse(el, tag, parent_is_jsx, ctx)
        || try_dynamic_collapse(el, tag, parent_is_jsx, ctx)
        || try_element_child_collapse(el, tag, parent_is_jsx, ctx)
}

/// A residual event handler peeled off a partially-collapsible site — mirror of
/// the JS `CollapsibleHandler`. The expression source span (no braces) is
/// re-emitted verbatim into the `__rsCollapseH` handler object.
struct CollapsibleHandler {
    name: String,
    expr_start: u32,
    expr_end: u32,
}

/// on*-handler partial-collapse detector — byte-for-byte mirror of the JS
/// `detectPartialCollapsibleShape`. The EXACT full bail catalogue with ONE
/// relaxation: an `on[A-Z]…` handler in a `{expr}` container is PEELED into
/// `handlers[]` instead of bailing (an event binding never changes the
/// SSR-resolved styler class, so the literal-prop subset still feeds the
/// UNCHANGED key + the resolver's byte-identical template/classes). Every other
/// non-literal shape still bails. Returns None when there are ZERO handlers, so
/// the full-collapse path stays byte-unchanged and the two detectors never both
/// claim the same site (full sites have no handlers; partial sites have ≥1).
fn detect_partial_collapsible_shape(
    el: &JSXElement,
) -> Option<(
    std::collections::BTreeMap<String, String>,
    String,
    Vec<CollapsibleHandler>,
)> {
    let mut props: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
    let mut handlers: Vec<CollapsibleHandler> = Vec::new();
    for attr in &el.opening_element.attributes {
        match attr {
            JSXAttributeItem::Attribute(a) => {
                // Namespaced (`xlink:href`) → bail. The collapse path bakes
                // props into an HTML blob captured from a nested SSR render of
                // the REAL component; a qualified name there is unverified, so
                // it declines DELIBERATELY rather than by a reader accident.
                if is_namespaced_attr_name(&a.name) {
                    return None;
                }
                let name = jsx_attr_name(&a.name).into_owned();
                let v = a.value.as_ref()?; // boolean attr (no value) → bail
                match v {
                    JSXAttributeValue::StringLiteral(lit) => {
                        props.insert(name, js_text(lit.value).into_owned());
                    }
                    JSXAttributeValue::ExpressionContainer(c) => {
                        // ONLY an `on[A-Z]…` handler in a `{expr}` container is
                        // peelable; everything else dynamic is a hard bail.
                        let is_handler = name.as_bytes().len() > 2
                            && name.starts_with("on")
                            && name.as_bytes()[2].is_ascii_uppercase();
                        match (is_handler, jsx_expr_as_expression(&c.expression)) {
                            (true, Some(e)) => {
                                let sp = e.span();
                                handlers.push(CollapsibleHandler {
                                    name,
                                    expr_start: sp.start,
                                    expr_end: sp.end,
                                });
                            }
                            _ => return None, // non-handler {expr} / empty expr → bail
                        }
                    }
                    _ => return None, // other dynamic value → bail
                }
            }
            JSXAttributeItem::SpreadAttribute(_) => return None, // spread → bail
        }
    }
    let mut children_text = String::new();
    for child in &el.children {
        match child {
            JSXChild::Text(t) => children_text.push_str(t.value.as_str()),
            _ => return None, // element / expression child → bail
        }
    }
    // Zero handlers ⇒ FULL-collapse shape; defer to detect_collapsible_shape.
    if handlers.is_empty() {
        return None;
    }
    Some((props, children_text.trim().to_string(), handlers))
}

/// on*-handler partial collapse — mirror of the JS `tryPartialCollapse`. Emits
/// `__rsCollapseH(html, light, dark, () => __pyrCtx(__pyrUi)().mode === "dark", { "onClick":
/// (<sliced expr>), … })`, brace-wrapped when rendered as a JSX child. Each
/// handler expression is re-emitted verbatim from its source span (paren-wrapped
/// so an arrow / sequence expr stays a single argument). Sets BOTH
/// needs_collapse + needs_collapse_h (matching JS — a partial-only module then
/// imports both helpers; the unused `_rsCollapse` tree-shakes out).
fn try_partial_collapse(el: &JSXElement, tag: &str, parent_is_jsx: bool, ctx: &mut Ctx) -> bool {
    let (props, children_text, handlers) = match detect_partial_collapsible_shape(el) {
        Some(s) => s,
        None => return false,
    };
    let key = rocketstyle_collapse_key(tag, &props, &children_text);
    if !ctx.collapse.as_ref().unwrap().sites.contains_key(&key) {
        return false; // not resolved → keep normal rocketstyle mount
    }
    // Auto-called after the site check, like the JS
    // `collapseAttrExprText`; `slice_expr` needs `&mut ctx`, so before the
    // `cfg` borrow below.
    let handler_obj = format!(
        "{{ {} }}",
        handlers
            .iter()
            .map(|h| format!(
                "{}: ({})",
                json_string(&h.name),
                collapse_attr_expr_text(el, h.expr_start, h.expr_end, ctx)
            ))
            .collect::<Vec<_>>()
            .join(", ")
    );
    let (text, rule_key, rules) = {
        let cfg = ctx.collapse.as_ref().unwrap();
        let site = cfg.sites.get(&key).unwrap();
        let call = format!(
            "__rsCollapseH({}, {}, {}, () => __pyrCtx(__pyrUi)().mode === \"dark\", {}{})",
            json_string(&site.template_html),
            json_string(&site.light_class),
            json_string(&site.dark_class),
            handler_obj,
            collapse_flag(&site.template_html),
        );
        let text = if parent_is_jsx {
            format!("{{{}}}", call)
        } else {
            call
        };
        (text, site.rule_key.clone(), site.rules.clone())
    };
    let span = el.span();
    ctx.replacements.push(Replacement {
        start: span.start,
        end: span.end,
        text,
    });
    ctx.needs_collapse = true;
    ctx.needs_collapse_h = true;
    if ctx.collapse_rule_keys.insert(rule_key.clone()) {
        ctx.collapse_rules.push((rule_key, rules));
    }
    true
}

/// Re-emit a collapse site's peeled attribute expression as the component's
/// normal (h()-path) mount would: an `on*` handler the `slice_expr` of
/// `slice_unwrapped_attr_value`, a dynamic prop's ternary test the full
/// `slice_expr` its `_rp(() => …)` wrap would get. A verbatim source slice left
/// `count + 1` in a handler and `() => (active) ? 0 : 1` in the dispatcher
/// (always the truthy variant). Mirrors `collapseAttrExprText` in jsx.ts.
fn collapse_attr_expr_text(el: &JSXElement, start: u32, end: u32, ctx: &mut Ctx) -> String {
    for attr in &el.opening_element.attributes {
        let JSXAttributeItem::Attribute(a) = attr else { continue };
        let Some(JSXAttributeValue::ExpressionContainer(c)) = &a.value else { continue };
        let Some(e) = jsx_expr_as_expression(&c.expression) else { continue };
        let sp = e.span();
        // The whole value is a peeled `on*` handler.
        if sp.start == start && sp.end == end {
            return slice_handler_value(e, ctx);
        }
        if let Expression::ConditionalExpression(ce) = e {
            let tsp = ce.test.span();
            if tsp.start == start && tsp.end == end {
                return slice_expr(&ce.test, ctx);
            }
        }
    }
    ctx.source[start as usize..end as usize].to_string()
}

/// `valueIndex` of a `__rsCollapseDyn` call. The element is built where it is
/// mounted, so a plain condition is taken where the JSX stands, like the plain
/// values of every other late element. Mirrors jsx.ts `collapseIndex`.
fn collapse_index(el: &JSXElement, start: u32, end: u32, ctx: &mut Ctx) -> String {
    let text = collapse_attr_expr_text(el, start, end, ctx);
    let test = el.opening_element.attributes.iter().find_map(|attr| {
        let JSXAttributeItem::Attribute(a) = attr else { return None };
        let Some(JSXAttributeValue::ExpressionContainer(c)) = &a.value else { return None };
        let Some(Expression::ConditionalExpression(ce)) = jsx_expr_as_expression(&c.expression) else { return None };
        let sp = ce.test.span();
        (sp.start == start && sp.end == end).then_some(&ce.test)
    });
    if let Some(test) = test {
        if !is_dynamic(test, ctx) && can_change(test, ctx) && !is_mounted_at_once(el.span.start, ctx) {
            return hand_over("() => __v0 ? 0 : 1", &[text]);
        }
    }
    format!("() => ({}) ? 0 : 1", text)
}

/// A dynamic dimension prop — a ConditionalExpression (ternary) whose both
/// branches are string literals (`state={cond ? 'a' : 'b'}`). Mirror of the JS
/// `DynamicCollapsibleProp`: the cond test span is re-emitted into the runtime
/// dispatcher; the two literal values expand into two resolver lookups.
struct DynamicCollapsibleProp {
    name: String,
    cond_start: u32,
    cond_end: u32,
    value_truthy: String,
    value_falsy: String,
}

/// Dynamic-prop partial-collapse detector — byte-for-byte mirror of the JS
/// `detectDynamicCollapsibleShape`. The full bail catalogue with TWO composed
/// relaxations: an `on[A-Z]…` handler is peeled (like the on*-handler partial),
/// AND exactly ONE prop whose value is a ternary of two string literals is
/// captured as a DynamicCollapsibleProp. Multiple ternaries (2^N axis blow-up)
/// bail; zero ternaries return None so the on*-only + full paths stay
/// byte-unchanged and no detector double-claims a site.
fn detect_dynamic_collapsible_shape(
    el: &JSXElement,
) -> Option<(
    std::collections::BTreeMap<String, String>,
    String,
    Vec<CollapsibleHandler>,
    DynamicCollapsibleProp,
)> {
    let mut props: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
    let mut handlers: Vec<CollapsibleHandler> = Vec::new();
    let mut dynamic_props: Vec<DynamicCollapsibleProp> = Vec::new();
    for attr in &el.opening_element.attributes {
        match attr {
            JSXAttributeItem::Attribute(a) => {
                // Namespaced (`xlink:href`) → bail. The collapse path bakes
                // props into an HTML blob captured from a nested SSR render of
                // the REAL component; a qualified name there is unverified, so
                // it declines DELIBERATELY rather than by a reader accident.
                if is_namespaced_attr_name(&a.name) {
                    return None;
                }
                let name = jsx_attr_name(&a.name).into_owned();
                let v = a.value.as_ref()?; // boolean attr (no value) → bail
                match v {
                    JSXAttributeValue::StringLiteral(lit) => {
                        props.insert(name, js_text(lit.value).into_owned());
                    }
                    JSXAttributeValue::ExpressionContainer(c) => {
                        let expr = match jsx_expr_as_expression(&c.expression) {
                            Some(e) => e,
                            None => return None, // empty {} → bail
                        };
                        let is_handler = name.as_bytes().len() > 2
                            && name.starts_with("on")
                            && name.as_bytes()[2].is_ascii_uppercase();
                        if is_handler {
                            let sp = expr.span();
                            handlers.push(CollapsibleHandler {
                                name,
                                expr_start: sp.start,
                                expr_end: sp.end,
                            });
                            continue;
                        }
                        // A ternary whose BOTH branches are string literals is the
                        // ONE dynamic relaxation; everything else dynamic bails.
                        if let Expression::ConditionalExpression(ce) = expr {
                            if let (
                                Expression::StringLiteral(cons),
                                Expression::StringLiteral(alt),
                            ) = (&ce.consequent, &ce.alternate)
                            {
                                let test_sp = ce.test.span();
                                dynamic_props.push(DynamicCollapsibleProp {
                                    name,
                                    cond_start: test_sp.start,
                                    cond_end: test_sp.end,
                                    value_truthy: js_text(cons.value).into_owned(),
                                    value_falsy: js_text(alt.value).into_owned(),
                                });
                                continue;
                            }
                        }
                        return None; // non-handler non-ternary {expr} → bail
                    }
                    _ => return None, // other dynamic value → bail
                }
            }
            JSXAttributeItem::SpreadAttribute(_) => return None, // spread → bail
        }
    }
    let mut children_text = String::new();
    for child in &el.children {
        match child {
            JSXChild::Text(t) => children_text.push_str(t.value.as_str()),
            _ => return None, // element / expression child → bail
        }
    }
    // Exactly ONE dynamic prop is this path's scope (zero → defer to the other
    // detectors; 2+ → bail, multi-axis combinatorics is a separable scope).
    if dynamic_props.len() != 1 {
        return None;
    }
    Some((
        props,
        children_text.trim().to_string(),
        handlers,
        dynamic_props.into_iter().next().unwrap(),
    ))
}

/// Dynamic-prop collapse — mirror of the JS `tryDynamicCollapse`. Expands the
/// single ternary prop into a truthy + falsy site, requires BOTH resolved with
/// matching templateHtml (one `_tpl` reused across values), builds the stride-2
/// value-major class array `[v0_light, v0_dark, v1_light, v1_dark]` (v0 = truthy
/// / cond→0, v1 = falsy / cond→1), and emits `__rsCollapseDyn(html, classes,
/// () => (cond) ? 0 : 1, () => __pyrCtx(__pyrUi)().mode === "dark")` — or the handler-combined
/// `__rsCollapseDynH(…, handlerObj)`. Unions BOTH values' rule bundles (dedup by
/// ruleKey). Sets ONLY needs_collapse_dyn / needs_collapse_dyn_h (matching JS).
fn try_dynamic_collapse(el: &JSXElement, tag: &str, parent_is_jsx: bool, ctx: &mut Ctx) -> bool {
    let (props, children_text, handlers, dyn_prop) = match detect_dynamic_collapsible_shape(el) {
        Some(s) => s,
        None => return false,
    };
    let has_handlers = !handlers.is_empty();
    // Expand into truthy + falsy props → keys → sites (BTreeMap re-sorts so
    // the inserted dynamic key matches the JS `{...props, [name]: v}` order).
    let mut truthy_props = props.clone();
    truthy_props.insert(dyn_prop.name.clone(), dyn_prop.value_truthy.clone());
    let mut falsy_props = props;
    falsy_props.insert(dyn_prop.name.clone(), dyn_prop.value_falsy.clone());
    let truthy_key = rocketstyle_collapse_key(tag, &truthy_props, &children_text);
    let falsy_key = rocketstyle_collapse_key(tag, &falsy_props, &children_text);
    {
        let cfg = ctx.collapse.as_ref().unwrap();
        let (truthy, falsy) = match (cfg.sites.get(&truthy_key), cfg.sites.get(&falsy_key)) {
            (Some(t), Some(f)) => (t, f),
            _ => return false, // half-resolved → keep normal mount
        };
        if truthy.template_html != falsy.template_html {
            return false; // divergent markup → bail (one _tpl reused for both)
        }
    }
    // Sliced after the site checks (mirrors the JS order), before the `cfg`
    // borrow below — `slice_expr` needs `&mut ctx`.
    let index = collapse_index(el, dyn_prop.cond_start, dyn_prop.cond_end, ctx);
    let handler_obj = if has_handlers {
        format!(
            "{{ {} }}",
            handlers
                .iter()
                .map(|h| format!(
                    "{}: ({})",
                    json_string(&h.name),
                    collapse_attr_expr_text(el, h.expr_start, h.expr_end, ctx)
                ))
                .collect::<Vec<_>>()
                .join(", ")
        )
    } else {
        String::new()
    };
    let (text, rule_bundles) = {
        let cfg = ctx.collapse.as_ref().unwrap();
        let truthy = cfg.sites.get(&truthy_key).unwrap();
        let falsy = cfg.sites.get(&falsy_key).unwrap();
        let classes = format!(
            "[{}]",
            [
                json_string(&truthy.light_class),
                json_string(&truthy.dark_class),
                json_string(&falsy.light_class),
                json_string(&falsy.dark_class),
            ]
            .join(",")
        );
        let call = if has_handlers {
            format!(
                "__rsCollapseDynH({}, {}, {}, () => __pyrCtx(__pyrUi)().mode === \"dark\", {}{})",
                json_string(&truthy.template_html),
                classes,
                index,
                handler_obj,
                collapse_flag(&truthy.template_html),
            )
        } else {
            format!(
                "__rsCollapseDyn({}, {}, {}, () => __pyrCtx(__pyrUi)().mode === \"dark\"{})",
                json_string(&truthy.template_html),
                classes,
                index,
                collapse_flag(&truthy.template_html),
            )
        };
        let text = if parent_is_jsx {
            format!("{{{}}}", call)
        } else {
            call
        };
        let bundles = vec![
            (truthy.rule_key.clone(), truthy.rules.clone()),
            (falsy.rule_key.clone(), falsy.rules.clone()),
        ];
        (text, bundles)
    };
    let span = el.span();
    ctx.replacements.push(Replacement {
        start: span.start,
        end: span.end,
        text,
    });
    if has_handlers {
        ctx.needs_collapse_dyn_h = true;
    } else {
        ctx.needs_collapse_dyn = true;
    }
    for (rule_key, rules) in rule_bundles {
        if ctx.collapse_rule_keys.insert(rule_key.clone()) {
            ctx.collapse_rules.push((rule_key, rules));
        }
    }
    true
}

/// A recursively-static DOM child element — mirror of the JS `StaticChildNode`.
/// Props are a BTreeMap so iteration order matches the JS `Object.keys().sort()`
/// used by `serialize_static_children`.
struct StaticChildNode {
    tag: String,
    props: std::collections::BTreeMap<String, String>,
    children: Vec<StaticChild>,
}

/// A static child slot — either normalized text or a nested static element.
/// Mirror of the JS `StaticChild = string | StaticChildNode`.
enum StaticChild {
    Text(String),
    Element(StaticChildNode),
}

/// Recursively check a single JSX child element for static-bakeability — mirror
/// of the JS `detectStaticElementChild`. Accepts iff, recursively: a lowercase
/// (DOM) tag (NOT a component); every attr a string literal (no spread, boolean,
/// `{expr}`, or `on*` handler — a baked child can't carry a handler); children
/// static text OR recursively-static elements.
fn detect_static_element_child(el: &JSXElement) -> Option<StaticChildNode> {
    let tag = jsx_tag_name(el);
    if tag.is_empty() || !is_lower_case(tag) {
        return None; // component (uppercase) → has its own reactivity → bail
    }
    let mut props: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
    for attr in &el.opening_element.attributes {
        match attr {
            JSXAttributeItem::Attribute(a) => {
                // Namespaced (`xlink:href`) → bail. The collapse path bakes
                // props into an HTML blob captured from a nested SSR render of
                // the REAL component; a qualified name there is unverified, so
                // it declines DELIBERATELY rather than by a reader accident.
                if is_namespaced_attr_name(&a.name) {
                    return None;
                }
                let name = jsx_attr_name(&a.name).into_owned();
                // No handlers on a baked child — a static clone can't carry them.
                if name.as_bytes().len() > 2
                    && name.starts_with("on")
                    && name.as_bytes()[2].is_ascii_uppercase()
                {
                    return None;
                }
                let v = a.value.as_ref()?; // boolean attr → bail
                match v {
                    JSXAttributeValue::StringLiteral(lit) => {
                        props.insert(name, js_text(lit.value).into_owned());
                    }
                    _ => return None, // {expr} / dynamic → bail
                }
            }
            JSXAttributeItem::SpreadAttribute(_) => return None,
        }
    }
    let children = collect_static_children(el)?;
    Some(StaticChildNode {
        tag: tag.to_string(),
        props,
        children,
    })
}

/// Process an element's children into a `StaticChild[]` list, or None if ANY
/// child is non-static — mirror of the JS `collectStaticChildren`. Text is
/// normalized via the SAME `clean_jsx_text` the compiler applies to its own JSX
/// text emit (so a later resolver reconstruction renders byte-identically);
/// empty/whitespace-only normalized text is dropped. Element children recurse;
/// expression containers / fragments / spread children bail.
fn collect_static_children(el: &JSXElement) -> Option<Vec<StaticChild>> {
    let mut out: Vec<StaticChild> = Vec::new();
    for child in &el.children {
        match child {
            JSXChild::Text(t) => {
                let cleaned = clean_jsx_text(t.value.as_str());
                if !cleaned.is_empty() {
                    out.push(StaticChild::Text(cleaned));
                }
            }
            JSXChild::Element(e) => {
                let node = detect_static_element_child(e)?;
                out.push(StaticChild::Element(node));
            }
            _ => return None, // expression container / fragment / spread → bail
        }
    }
    Some(out)
}

/// Deterministic serialization of a static child list — mirror of the JS
/// `serializeStaticChildren`. Distinct subtrees MUST produce distinct strings so
/// element-child collapse keys never collide (and never collide with a text-only
/// full-collapse key, whose childrenText has no C0 structure markers). The C0
/// delimiters are built from byte values (`char::from(N)`) so the SOURCE carries
/// neither a raw control byte (the hygiene gate) nor a `\u` escape (edit tooling
/// mangles those); the runtime-computed key string carries the real C0 chars.
fn serialize_static_children(children: &[StaticChild]) -> String {
    let d_field = char::from(2u8); // U+0002 marker after the t/e tag byte
    let d_tag = char::from(3u8); // U+0003 after the element tag name
    let d_kids = char::from(4u8); // U+0004 after the prop string
    let d_part = char::from(5u8); // U+0005 between sibling parts
    let d_prop = char::from(1u8); // U+0001 between k=v prop pairs
    let mut parts: Vec<String> = Vec::new();
    for c in children {
        match c {
            StaticChild::Text(t) => parts.push(format!("t{}{}", d_field, t)),
            StaticChild::Element(node) => {
                let prop_str = node
                    .props
                    .iter()
                    .map(|(k, v)| format!("{}={}", k, v))
                    .collect::<Vec<_>>()
                    .join(&d_prop.to_string());
                parts.push(format!(
                    "e{}{}{}{}{}{}",
                    d_field,
                    node.tag,
                    d_tag,
                    prop_str,
                    d_kids,
                    serialize_static_children(&node.children)
                ));
            }
        }
    }
    parts.join(&d_part.to_string())
}

/// Element-child collapse detector — mirror of the JS
/// `detectElementChildCollapsibleShape`. The full root-prop bail catalogue (every
/// attr a string literal) with ONE relaxation: element children are allowed WHEN
/// the whole child list is recursively static. Returns None for the text-only
/// case (no element child) so the FULL-collapse path stays byte-unchanged. The
/// `children_key` is `serialize_static_children` fed to the collapse key as the
/// childrenText arg (distinct subtrees → distinct keys).
fn detect_element_child_collapsible_shape(
    el: &JSXElement,
) -> Option<(std::collections::BTreeMap<String, String>, String)> {
    let mut props: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
    for attr in &el.opening_element.attributes {
        match attr {
            JSXAttributeItem::Attribute(a) => {
                // Namespaced (`xlink:href`) → bail. The collapse path bakes
                // props into an HTML blob captured from a nested SSR render of
                // the REAL component; a qualified name there is unverified, so
                // it declines DELIBERATELY rather than by a reader accident.
                if is_namespaced_attr_name(&a.name) {
                    return None;
                }
                let name = jsx_attr_name(&a.name).into_owned();
                let v = a.value.as_ref()?; // boolean attr → bail
                match v {
                    JSXAttributeValue::StringLiteral(lit) => {
                        props.insert(name, js_text(lit.value).into_owned());
                    }
                    _ => return None, // {expr} / handler / dynamic → bail
                }
            }
            JSXAttributeItem::SpreadAttribute(_) => return None,
        }
    }
    let child_tree = collect_static_children(el)?;
    // Must contain ≥1 element child — text-only is the FULL-collapse shape.
    if !child_tree
        .iter()
        .any(|c| matches!(c, StaticChild::Element(_)))
    {
        return None;
    }
    Some((props, serialize_static_children(&child_tree)))
}

/// Element-child collapse — mirror of the JS `tryElementChildCollapse`. The
/// resolver SSR-renders the REAL component WITH its child subtree and bakes the
/// full output HTML, so the emit is the UNCHANGED `__rsCollapse(...)` (no new
/// runtime helper — the cloned template already contains the children). The key
/// uses the serialized child tree so the lookup matches the scan's element-child
/// entry. An unresolved key keeps the normal mount.
fn try_element_child_collapse(
    el: &JSXElement,
    tag: &str,
    parent_is_jsx: bool,
    ctx: &mut Ctx,
) -> bool {
    let (text, rule_key, rules) = {
        let cfg = ctx.collapse.as_ref().unwrap();
        let (props, children_key) = match detect_element_child_collapsible_shape(el) {
            Some(s) => s,
            None => return false,
        };
        let key = rocketstyle_collapse_key(tag, &props, &children_key);
        let site = match cfg.sites.get(&key) {
            Some(s) => s,
            None => return false, // not resolved → keep normal mount
        };
        let call = format!(
            "__rsCollapse({}, {}, {}, () => __pyrCtx(__pyrUi)().mode === \"dark\"{})",
            json_string(&site.template_html),
            json_string(&site.light_class),
            json_string(&site.dark_class),
            collapse_flag(&site.template_html),
        );
        let text = if parent_is_jsx {
            format!("{{{}}}", call)
        } else {
            call
        };
        (text, site.rule_key.clone(), site.rules.clone())
    };
    let span = el.span();
    ctx.replacements.push(Replacement {
        start: span.start,
        end: span.end,
        text,
    });
    ctx.needs_collapse = true;
    if ctx.collapse_rule_keys.insert(rule_key.clone()) {
        ctx.collapse_rules.push((rule_key, rules));
    }
    true
}

impl<'a> Ctx<'a> {
    /// Build the collapse preamble (imports + idempotent injectRules) prepended
    /// when a full `__rsCollapse` was emitted — byte-identical to the JS
    /// `build_result` collapse block (jsx.ts). One `injectRules(rules, ruleKey)`
    /// per distinct rule bundle (deduped upstream by ruleKey). The module
    /// specifiers default to `@pyreon/runtime-dom` / `@pyreon/styler`; the
    /// caller names the context the mode is read from.
    fn collapse_preamble(&self) -> String {
        let cfg = self
            .collapse
            .as_ref()
            .expect("collapse_preamble called without a collapse config");
        let rd = cfg
            .runtime_dom_source
            .as_deref()
            .unwrap_or("@pyreon/runtime-dom");
        let st = cfg.styler_source.as_deref().unwrap_or("@pyreon/styler");
        let inj: String = self
            .collapse_rules
            .iter()
            .map(|(rule_key, rules)| {
                let arr = format!(
                    "[{}]",
                    rules
                        .iter()
                        .map(|r| json_string(r))
                        .collect::<Vec<_>>()
                        .join(",")
                );
                format!("__rsSheet.injectRules({},{});", arr, json_string(rule_key))
            })
            .collect();
        // Only import the helpers actually emitted — keeps bytes per-feature
        // and tree-shakable. needs_collapse (full) gates `_rsCollapse`;
        // needs_collapse_h gates `_rsCollapseH`. Matches the JS rdImports list.
        let mut rd_imports: Vec<&str> = Vec::new();
        if self.needs_collapse {
            rd_imports.push("_rsCollapse as __rsCollapse");
        }
        if self.needs_collapse_h {
            rd_imports.push("_rsCollapseH as __rsCollapseH");
        }
        if self.needs_collapse_dyn {
            rd_imports.push("_rsCollapseDyn as __rsCollapseDyn");
        }
        if self.needs_collapse_dyn_h {
            rd_imports.push("_rsCollapseDynH as __rsCollapseDynH");
        }
        format!(
            "import {{ {} }} from \"{}\";\nimport {{ sheet as __rsSheet }} from \"{}\";\nimport {{ useContext as __pyrCtx }} from \"@pyreon/core\";\nimport {{ {} as __pyrUi }} from \"{}\";\n{}\n",
            rd_imports.join(", "),
            rd,
            st,
            cfg.mode_context.name,
            cfg.mode_context.source,
            inj
        )
    }
}
