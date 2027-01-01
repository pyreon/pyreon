//! Plain Mode pre-pass — the Rust mirror of `src/plain.ts` (`transformPlain`).
//!
//! Byte-identical by contract: the JS implementation is the ORACLE, and the
//! cross-backend differential suite (`plain-native-equivalence.test.ts`)
//! asserts `transform_plain(code)` equals the JS output — code AND warnings —
//! over the whole plain corpus plus a seeded fuzz. Any intentional change
//! lands in BOTH implementations in the same PR, exactly like the JSX
//! transform's native-equivalence discipline.
//!
//! Two implementation notes that keep the mirror honest:
//!
//!  * **Edit ordering.** The JS side uses MagicString. This file's `Magic`
//!    replicates the subset of MagicString semantics `transformPlain`
//!    actually exercises: `appendLeft`/`appendRight` in call order at a
//!    position, Left-inserts before Right-inserts before overwrite content
//!    at the same position, and disjoint overwrite/remove ranges.
//!  * **Set iteration order.** JS `Set` iterates in insertion order and the
//!    total-tracking prologue text depends on it — so frames use
//!    insertion-ordered Vecs with contains-checks, never hash sets.

use std::cell::Cell;
use std::rc::Rc;

use napi_derive::napi;

use oxc_allocator::Allocator;
use oxc_ast::ast::*;
use oxc_ast_visit::{walk, Visit};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType};
use rustc_hash::{FxHashMap, FxHashSet};

use crate::{is_component_tag, CompilerWarning};

const PLAIN_SOURCE: &str = "@pyreon/core/plain";

/// Prefix written before the bare signal `signalOf(x)` lowers to, so the JSX
/// pass never auto-calls it (`is_identity_ref` in lib.rs). Mirrors
/// `SIGNAL_OF_MARK` in plain.ts, whose doc comment states the contract.
pub(crate) const SIGNAL_OF_MARK: &str = "/*@pyreon:signal*/";
const REACTIVITY_SOURCE: &str = "@pyreon/reactivity";

#[napi(object)]
pub struct PlainResult {
    pub code: String,
    pub warnings: Vec<CompilerWarning>,
    /// V3 `mappings` for the rewrite, identical to the JS pre-pass's
    /// magic-string `generateMap({ hires: 'boundary' })`.
    pub map_mappings: String,
    /// Bytes rendered for props defaults (each renders only its own span) — a
    /// work count, so a test can lock that the pass stays linear.
    pub rendered_bytes: u32,
}

/// Mirror of the JS `detectPlain` — pure substring checks (deliberately NOT
/// a regex; over-matching is fine, the parser's real directive check decides).
fn detect_plain(code: &str) -> bool {
    code.contains(PLAIN_SOURCE) || code.contains("'use plain'") || code.contains("\"use plain\"")
}

// ─── Magic: the MagicString subset transformPlain uses ─────────────────────

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Side {
    Left = 0,
    Right = 1,
}

struct Ins {
    pos: u32,
    side: Side,
    seq: u32,
    text: String,
}

struct Del {
    start: u32,
    end: u32,
    /// `Some` = overwrite, `None` = remove.
    text: Option<String>,
}

#[derive(Default)]
struct Magic {
    inserts: Vec<Ins>,
    dels: Vec<Del>,
    seq: u32,
}

impl Magic {
    fn append_left(&mut self, pos: u32, text: String) {
        self.seq += 1;
        self.inserts.push(Ins {
            pos,
            side: Side::Left,
            seq: self.seq,
            text,
        });
    }
    fn append_right(&mut self, pos: u32, text: String) {
        self.seq += 1;
        self.inserts.push(Ins {
            pos,
            side: Side::Right,
            seq: self.seq,
            text,
        });
    }
    fn overwrite(&mut self, start: u32, end: u32, text: String) {
        self.dels.push(Del {
            start,
            end,
            text: Some(text),
        });
    }
    fn remove(&mut self, start: u32, end: u32) {
        self.dels.push(Del {
            start,
            end,
            text: None,
        });
    }
    /// The rewritten text of `[start, end)` alone, with MagicString `slice`
    /// semantics: a Right insert at `start` and a Left insert at `end` belong
    /// to the range. Only the range is rendered.
    fn render_range(&self, src: &str, start: u32, end: u32) -> String {
        let mut ins: Vec<&Ins> = self
            .inserts
            .iter()
            .filter(|i| {
                (i.pos > start && i.pos < end)
                    || (i.pos == start && i.side == Side::Right)
                    || (i.pos == end && i.side == Side::Left)
            })
            .collect();
        ins.sort_by(|a, b| (a.pos, a.side, a.seq).cmp(&(b.pos, b.side, b.seq)));
        let mut dels: Vec<&Del> = self.dels.iter().filter(|d| d.start >= start && d.end <= end).collect();
        dels.sort_by_key(|d| d.start);
        let mut out = String::new();
        let mut cursor = start as usize;
        let mut i = 0usize;
        for d in dels {
            while i < ins.len() && ins[i].pos <= d.start {
                let p = ins[i].pos as usize;
                if p >= cursor {
                    out.push_str(&src[cursor..p]);
                    cursor = p;
                }
                out.push_str(&ins[i].text);
                i += 1;
            }
            if (d.start as usize) >= cursor {
                out.push_str(&src[cursor..d.start as usize]);
            }
            out.push_str(d.text.as_deref().unwrap_or(""));
            cursor = d.end as usize;
            while i < ins.len() && (ins[i].pos as usize) < cursor {
                i += 1;
            }
        }
        while i < ins.len() {
            let p = ins[i].pos as usize;
            if p >= cursor {
                out.push_str(&src[cursor..p]);
                cursor = p;
            }
            out.push_str(&ins[i].text);
            i += 1;
        }
        out.push_str(&src[cursor..end as usize]);
        out
    }
    /// The rewritten source plus its source-map `mappings`. Every piece of
    /// output is either an untouched source range, an insertion (no
    /// segment) or an overwrite/remove (a segment at the range's original
    /// start), exactly as magic-string maps them.
    fn build(mut self, src: &str) -> (String, String) {
        // At one position: Left inserts (call order), then Right inserts
        // (call order), then the chunk content (original or overwrite text).
        self.inserts
            .sort_by(|a, b| (a.pos, a.side, a.seq).cmp(&(b.pos, b.side, b.seq)));
        self.dels.sort_by_key(|d| d.start);
        let mut out = String::with_capacity(src.len() + 64);
        let mut map = crate::sourcemap::MapBuilder::new(src, "");
        let mut cursor: usize = 0;
        let mut i = 0usize;
        for d in &self.dels {
            while i < self.inserts.len() && self.inserts[i].pos <= d.start {
                let p = self.inserts[i].pos as usize;
                if p >= cursor {
                    out.push_str(&src[cursor..p]);
                    cursor = p;
                }
                out.push_str(&self.inserts[i].text);
                map.insert(cursor, &self.inserts[i].text);
                i += 1;
            }
            if (d.start as usize) >= cursor {
                out.push_str(&src[cursor..d.start as usize]);
            }
            let text = d.text.as_deref().unwrap_or("");
            out.push_str(text);
            map.replace(d.start as usize, d.end as usize, text);
            cursor = d.end as usize;
            // transformPlain never inserts strictly INSIDE a removed range;
            // skip any that would land there (mirrors dropped content).
            while i < self.inserts.len() && (self.inserts[i].pos as usize) < cursor {
                i += 1;
            }
        }
        while i < self.inserts.len() {
            let p = self.inserts[i].pos as usize;
            if p >= cursor {
                out.push_str(&src[cursor..p]);
                cursor = p;
            }
            out.push_str(&self.inserts[i].text);
            map.insert(cursor, &self.inserts[i].text);
            i += 1;
        }
        out.push_str(&src[cursor..]);
        (out, map.finish())
    }
}

// ─── Binding + frame models ────────────────────────────────────────────────

#[derive(Clone)]
enum Bind {
    State,
    Store,
    Derived,
    ImportedState,
    Shadow,
    Prop {
        props_var: String,
        key: String,
        default_text: Option<String>,
        /// What its default reads itself: the place in `P::default_tracks`.
        default_tracks: Option<usize>,
        /// Start of the props pattern that declared it (its identity across passes).
        owner: u32,
        /// Where `props_var` resolved when the pattern was declared (None: the
        /// pattern's own, synthetic parameter).
        props_index: Option<usize>,
        /// The free names of the default AS PASTED, with the scope each resolved
        /// to (mirror of JS `defaultReads`).
        default_reads: Vec<DefaultRead>,
    },
}

impl Bind {
    fn is_shadow(&self) -> bool {
        matches!(self, Bind::Shadow)
    }
}

/// Insertion-ordered set (JS `Set` iteration-order parity).
struct OrderedSet<T = String> {
    items: Vec<T>,
}
impl<T: PartialEq> OrderedSet<T> {
    fn new() -> Self {
        OrderedSet { items: Vec::new() }
    }
    fn add(&mut self, item: T) {
        if !self.has(&item) {
            self.items.push(item);
        }
    }
    fn has(&self, item: &T) -> bool {
        self.items.contains(item)
    }
}

/// Mirror of JS `Tracked`: a read as a tracking prologue writes it, or what the
/// default of a prop reads (its place in `P::default_tracks`).
#[derive(Clone, PartialEq)]
enum Tracked {
    Read(String),
    Default(usize),
}

/// Mirror of JS `TrackFrame`.
struct Frame {
    certain: OrderedSet,
    gated: OrderedSet<Tracked>,
    within: OrderedSet,
    func_depth: i32,
    /// Function nesting depth of the code that opened the frame.
    opened_in: i32,
    jsx_depth: i32,
    /// `scopes.len()` when the frame opened — a binding resolved at an index
    /// >= this was declared INSIDE the frame body and must not be hoisted
    /// above its own declaration (TDZ). Mirrors JS `scopeDepth`.
    scope_depth: usize,
    prologue_at: Option<u32>,
    expr_body: Option<(u32, u32)>,
}

/// A name that an open body declares further down than the walk is.
struct Ahead {
    /// Function depth of the body.
    depth: i32,
    /// Start of the statement that used the name first.
    used_at: Cell<Option<u32>>,
}

/// A `var` name that is a state in all of its function, and whether it has to stay `var`.
struct VarState {
    kind: Bind,
    stays: bool,
}

/// Mirror of JS `MarkerCall`.
struct MarkerCall<'b, 'a> {
    from: bool,
    role: Marker,
    call: &'b CallExpression<'a>,
    kind: Option<Bind>,
}

struct FnInfo {
    props_var: Option<String>,
    is_component: bool,
}

struct Emit {
    state: String,
    derived: String,
    effect: String,
    store: String,
}

#[derive(Default)]
struct Used {
    state: bool,
    derived: bool,
    effect: bool,
    store: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Marker {
    State,
    Derived,
    Effect,
    SignalOf,
}

/// The function body shape `walkFunction` abstracts over.
enum FnBody<'b, 'a> {
    Block(&'b FunctionBody<'a>),
    Expr(&'b Expression<'a>),
    None,
}

// ─── The transform ─────────────────────────────────────────────────────────

struct P<'a> {
    src: &'a str,
    ms: Magic,
    warnings: Vec<CompilerWarning>,
    scopes: Vec<FxHashMap<String, Bind>>,
    /// Mirror of JS `ahead`, by scope index and name.
    ahead: FxHashMap<usize, FxHashMap<String, Ahead>>,
    /// Mirror of JS `varStates`.
    var_states: FxHashMap<String, VarState>,
    /// Start of the statement the walk entered last.
    walked_at: u32,
    /// Mirror of JS `usedAbove`.
    used_above: FxHashMap<u32, u32>,
    markers: FxHashMap<String, Marker>,
    emit: Emit,
    used: Used,
    track: Vec<Frame>,
    func_depth: i32,
    cond_depth: i32,
    await_seen: i32,
    exit_seen: i32,
    /// Open JSX expressions (mirror of JS `jsxDepth`).
    jsx_depth: i32,
    /// Inside a member path that is recorded as a whole (mirror of JS `inPath`).
    in_path: bool,
    /// What each props default reads itself (mirror of JS `defaultTracks`).
    default_tracks: Vec<Vec<Tracked>>,
    fn_stack: Vec<FnInfo>,
    saved_track: Vec<(i32, i32)>,
    /// Mirror of JS `readOverride` / `readOverrideDepth` (destructuring defaults).
    read_override: Option<Vec<(String, String)>>,
    read_override_depth: i32,
    /// Reads rewritten so far (a decorator that gained one needs parentheses).
    rewrites: u32,
    /// Bytes of text rendered for props defaults (each renders only its own span).
    rendered_bytes: u32,
    destructure_seq: u32,
    split_props_used: bool,
    split_props_name: String,
    tag_used: bool,
    tag_name: String,
    /// Props patterns kept as written, with the reason (mirror of JS `kept`).
    kept: FxHashMap<u32, String>,
    /// Props patterns found unsafe during this pass (mirror of JS `found`).
    found: FxHashMap<u32, String>,
    /// While a props default is rendered: the names it reads from outside
    /// itself, and the names not yet initialized where JS evaluates it.
    default_sink: Option<DefaultSink>,
    /// The names of bound props defaults: a prefix that is nowhere in the source, and a count.
    default_prefix: String,
    default_count: u32,
    /// Open functions that run later (mirror of JS `lazy`).
    lazy: u32,
    /// The `...rest` local of each replaced props pattern: (scope index, name) → owner.
    rest_owners: FxHashMap<(usize, String), u32>,
    /// The props patterns whose later parameters are being walked (mirror of JS).
    later_params_of: FxHashSet<u32>,
}

fn pos_of(src: &str, offset: u32) -> (u32, u32) {
    let bytes = src.as_bytes();
    let mut line = 1u32;
    let mut line_start = 0u32;
    let end = (offset as usize).min(bytes.len());
    for (i, b) in bytes.iter().enumerate().take(end) {
        if *b == b'\n' {
            line += 1;
            line_start = i as u32 + 1;
        }
    }
    (line, offset - line_start)
}

impl<'a> P<'a> {
    fn warn(&mut self, offset: u32, message: &str) {
        let (line, column) = pos_of(self.src, offset);
        self.warnings.push(CompilerWarning {
            message: format!("[plain] {message}"),
            line,
            column,
            code: "plain-mode".to_string(),
        });
    }

    fn slice(&self, start: u32, end: u32) -> &'a str {
        &self.src[start as usize..end as usize]
    }

    fn lookup(&self, name: &str) -> Option<&Bind> {
        let index = self.scope_index_of(name)?;
        if let Some(later) = self.ahead_of(index, name) {
            if later.used_at.get().is_none() {
                later.used_at.set(Some(self.walked_at));
            }
        }
        self.scopes[index].get(name)
    }

    fn ahead_of(&self, index: usize, name: &str) -> Option<&Ahead> {
        self.ahead.get(&index)?.get(name)
    }

    fn declare_binding(&mut self, name: &str, b: Bind) {
        self.scopes.last_mut().unwrap().insert(name.to_string(), b);
        let top = self.scopes.len() - 1;
        if !self.rest_owners.is_empty() {
            self.rest_owners.remove(&(top, name.to_string()));
        }
        if let Some(names) = self.ahead.get_mut(&top) {
            names.remove(name);
        }
    }

    fn is_marker(&self, name: &str) -> Option<Marker> {
        let m = *self.markers.get(name)?;
        if self.lookup(name).is_some() {
            return None; // shadowed by a closer binding
        }
        Some(m)
    }

    /// Index of the scope that resolves `name`, or None. Mirrors JS `scopeIndexOf`.
    fn scope_index_of(&self, name: &str) -> Option<usize> {
        self.scopes.iter().rposition(|s| s.contains_key(name))
    }

    /// May the prologue hoist a read of `name` at all? A read inside a NESTED
    /// function (a timer / listener / the effect's own cleanup), a binding
    /// DECLARED inside the frame or below it in the body that opens it, and a
    /// read inside JSX are left where they are — see the JS `hoistable` doc.
    fn hoistable(&self, name: &str) -> bool {
        let Some(frame) = self.track.last() else {
            return false;
        };
        self.func_depth == frame.func_depth
            && self.jsx_depth == frame.jsx_depth
            && self.scope_index_of(name).map_or(true, |i| {
                i < frame.scope_depth && self.ahead_of(i, name).map_or(true, |a| a.depth != frame.opened_in)
            })
    }

    /// Mirror of JS `recordRead`: a read of `name`, or of the static member path
    /// that starts with it.
    fn record_read(&mut self, name: &str, path: &[String]) {
        if self.in_path || !self.hoistable(name) {
            return;
        }
        let (mut read, default_tracks) = match self.lookup(name) {
            Some(Bind::Prop { props_var, key, default_tracks, .. }) => (format!("{props_var}.{key}"), *default_tracks),
            _ => (format!("{name}()"), None),
        };
        let certain = self.cond_depth == 0 && self.await_seen == 0 && self.exit_seen == 0;
        let Some(frame) = self.track.last_mut() else {
            return;
        };
        for step in path {
            let steps = if certain { &mut frame.certain } else { &mut frame.within };
            steps.add(read.clone());
            read.push_str(step);
        }
        if certain {
            frame.certain.add(read);
        } else {
            frame.gated.add(Tracked::Read(read));
            if let Some(d) = default_tracks {
                frame.gated.add(Tracked::Default(d));
            }
        }
    }

    /// Mirror of JS `unreached`: the reads a run may miss.
    fn unreached(&self, frame: &Frame) -> Vec<String> {
        let mut reads = OrderedSet { items: frame.gated.items.clone() };
        let mut i = 0;
        while i < reads.items.len() {
            if let Tracked::Default(d) = reads.items[i] {
                self.default_tracks[d].iter().for_each(|t| reads.add(t.clone()));
            }
            i += 1;
        }
        let read = |t| match t {
            Tracked::Read(r) if !frame.certain.has(&r) && !frame.within.has(&r) => Some(r),
            _ => None,
        };
        reads.items.into_iter().filter_map(read).collect()
    }

    /// Mirror of JS `recordPath`: record `object` + `step` when it is a static
    /// member path of deep state that the file declares.
    fn record_path(&mut self, object: &Expression<'a>, step: Option<String>) -> bool {
        let mut path: Vec<String> = Vec::new();
        let mut step = step;
        let mut cur = object;
        loop {
            let Some(s) = step else { return false };
            path.push(s);
            (step, cur) = match cur {
                Expression::StaticMemberExpression(m) => (Self::static_step(m), &m.object),
                Expression::ComputedMemberExpression(m) => (self.computed_step(m), &m.object),
                _ => break,
            };
        }
        let Expression::Identifier(root) = cur else { return false };
        if !matches!(self.lookup(root.name.as_str()), Some(Bind::Store)) {
            return false;
        }
        path.reverse();
        self.record_read(root.name.as_str(), &path);
        true
    }

    /// `.a` as a step of a path; None behind `?.`.
    fn static_step(m: &StaticMemberExpression<'a>) -> Option<String> {
        (!m.optional).then(|| format!(".{}", m.property.name))
    }

    /// `['a']` / `[0]` as a step of a path; None behind `?.` or when the key is not static.
    fn computed_step(&self, m: &ComputedMemberExpression<'a>) -> Option<String> {
        let sp = m.expression.span();
        (!m.optional && matches!(m.expression, Expression::NumericLiteral(_) | Expression::StringLiteral(_)))
            .then(|| format!("[{}]", self.slice(sp.start, sp.end)))
    }

    /// Rewrite a READ of a tracked binding at an identifier (span given).
    /// Mirror of JS `noteDefaultRead`.
    fn note_default_read(&mut self, name: &str, span_start: u32) {
        if !self.later_params_of.is_empty() {
            self.note_later_param_read(name);
        }
        let index = self.scope_index_of(name);
        let Some(sink) = self.default_sink.as_mut() else { return };
        if index.is_some_and(|i| i >= sink.depth) {
            return;
        }
        // A read of a later parameter, or of the pattern's own or a later key
        // or rest, that may run while the default is evaluated: a TDZ error in
        // JS, so the pattern is kept (mirror of JS).
        let now = sink.lazy == self.lazy;
        if now && !sink.held.contains(&span_start) {
            sink.used.add(name.to_string());
        } else {
            sink.later.add(name.to_string());
        }
        if now && sink.tdz.contains(name) {
            let owner = sink.owner;
            self.keep_uninitialized(owner, name);
        }
        // A prop is pasted as `(props_var.key ?? (its default))`: those are the
        // names (its own reads are already flattened — mirror of JS).
        let found: Vec<DefaultRead> = match self.lookup(name) {
            Some(Bind::Prop { props_var, props_index, default_reads, .. }) => {
                let mut v = vec![DefaultRead { name: props_var.clone(), index: *props_index }];
                v.extend(default_reads.iter().cloned());
                v
            }
            _ => vec![DefaultRead { name: name.to_string(), index }],
        };
        if let Some(DefaultSink { reads, .. }) = self.default_sink.as_mut() {
            for r in found {
                if !reads.iter().any(|x| x.name == r.name && x.index == r.index) {
                    reads.push(r);
                }
            }
        }
    }

    fn keep_uninitialized(&mut self, owner: u32, name: &str) {
        self.keep_props_local(owner, &format!("`{name}` is read before it is initialized"), "Declare it before that default");
    }

    /// Mirror of JS `noteLaterParamRead`.
    fn note_later_param_read(&mut self, name: &str) {
        let owner = match self.lookup(name) {
            Some(Bind::Prop { owner, default_text, .. }) => {
                let prefix = self.default_prefix.as_str();
                let bound = !prefix.is_empty() && default_text.as_ref().is_some_and(|t| t.contains(prefix));
                bound.then_some(*owner)
            }
            _ => self.scope_index_of(name).and_then(|i| self.rest_owners.get(&(i, name.to_string())).copied()),
        };
        if let Some(owner) = owner.filter(|o| self.later_params_of.contains(o)) {
            self.keep_props_local(owner, &format!("`{name}` is read in the default of another parameter"), "Read it in the body");
        }
    }

    /// Mirror of JS `keepPropsLocal`.
    fn keep_props_local(&mut self, owner: u32, why: &str, fix: &str) {
        if !self.kept.contains_key(&owner) && !self.found.contains_key(&owner) {
            self.found.insert(owner, kept_message(why, fix));
        }
    }

    /// Mirror of JS `propText`: the text a prop read becomes.
    fn prop_text(&mut self, name: &str, b: &Bind) -> String {
        let Bind::Prop { props_var, key, default_text, owner, props_index, default_reads, .. } = b else {
            return String::new();
        };
        let access = format!("{props_var}.{key}");
        let moved = if self.scope_index_of(props_var) != *props_index {
            Some(props_var.clone())
        } else {
            default_reads.iter().find(|r| self.scope_index_of(&r.name) != r.index).map(|r| r.name.clone())
        };
        if let Some(m) = moved {
            self.keep_props_local(*owner, &format!("`{m}` is re-bound where `{name}` is read"), &format!("Rename that inner `{m}`"));
        }
        let Some(d) = default_text else { return access };
        format!("({access} ?? {d})")
    }

    /// Mirror of JS `notePropWrite`.
    fn note_prop_write(&mut self, name: &str) {
        let owner = match self.lookup(name) {
            Some(Bind::Prop { owner, .. }) => Some(*owner),
            Some(Bind::Shadow) => self.scope_index_of(name).and_then(|i| self.rest_owners.get(&(i, name.to_string())).copied()),
            _ => None,
        };
        if let Some(owner) = owner {
            self.keep_props_local(owner, &format!("`{name}` is written"), "Write a local copy instead");
        }
    }

    /// Mirror of JS `warnPropsKept`.
    fn warn_props_kept(&mut self, at: u32, message: &str) {
        self.warn(at, message);
    }

    /// Mirror of JS `readText`.
    fn read_text(&mut self, name: &str, span_start: u32) -> Option<String> {
        self.note_default_read(name, span_start);
        match self.lookup(name)?.clone() {
            Bind::Shadow => None,
            ref prop @ Bind::Prop { .. } => {
                let read = self.prop_text(name, prop);
                self.record_read(name, &[]);
                Some(read)
            }
            _ => {
                self.record_read(name, &[]);
                Some(format!("{name}()"))
            }
        }
    }

    fn rewrite_read(&mut self, name: &str, span_start: u32, span_end: u32) {
        self.note_default_read(name, span_start);
        let Some(b) = self.lookup(name) else { return };
        if self.func_depth == self.read_override_depth && matches!(b, Bind::State | Bind::Store) {
            let tmp = self
                .read_override
                .as_ref()
                .and_then(|m| m.iter().find(|(n, _)| n == name).map(|(_, t)| t.clone()));
            if let Some(tmp) = tmp {
                self.ms.overwrite(span_start, span_end, tmp);
                return;
            }
        }
        match b.clone() {
            Bind::State | Bind::Store | Bind::Derived | Bind::ImportedState => {
                self.ms.append_left(span_end, "()".to_string());
                self.record_read(name, &[]);
                self.rewrites += 1;
            }
            ref prop @ Bind::Prop { .. } => {
                let text = self.prop_text(name, prop);
                self.ms.overwrite(span_start, span_end, text);
                self.record_read(name, &[]);
                self.rewrites += 1;
            }
            Bind::Shadow => {}
        }
    }
}

// ─── Pattern-name collection + hoisting scans ──────────────────────────────

fn collect_pattern_names(pat: &BindingPattern, into: &mut FxHashSet<String>) {
    match pat {
        BindingPattern::BindingIdentifier(id) => {
            into.insert(id.name.to_string());
        }
        BindingPattern::ObjectPattern(o) => {
            for p in &o.properties {
                collect_pattern_names(&p.value, into);
            }
            if let Some(rest) = &o.rest {
                collect_pattern_names(&rest.argument, into);
            }
        }
        BindingPattern::ArrayPattern(a) => {
            for el in a.elements.iter().flatten() {
                collect_pattern_names(el, into);
            }
            if let Some(rest) = &a.rest {
                collect_pattern_names(&rest.argument, into);
            }
        }
        BindingPattern::AssignmentPattern(ap) => {
            collect_pattern_names(&ap.left, into);
        }
    }
}

/// Names an ASSIGNMENT destructuring target binds (`({ a } = …)`).
fn collect_assignment_target_names(target: &AssignmentTarget, into: &mut FxHashSet<String>) {
    fn from_maybe_default(t: &AssignmentTargetMaybeDefault, into: &mut FxHashSet<String>) {
        match t {
            AssignmentTargetMaybeDefault::AssignmentTargetWithDefault(d) => {
                from_target(&d.binding, into)
            }
            _ => {
                if let Some(t) = t.as_assignment_target() {
                    from_target(t, into)
                }
            }
        }
    }
    fn from_target(t: &AssignmentTarget, into: &mut FxHashSet<String>) {
        match t {
            AssignmentTarget::AssignmentTargetIdentifier(id) => {
                into.insert(id.name.to_string());
            }
            AssignmentTarget::ObjectAssignmentTarget(o) => {
                for p in &o.properties {
                    match p {
                        AssignmentTargetProperty::AssignmentTargetPropertyIdentifier(pi) => {
                            into.insert(pi.binding.name.to_string());
                        }
                        AssignmentTargetProperty::AssignmentTargetPropertyProperty(pp) => {
                            from_maybe_default(&pp.binding, into);
                        }
                    }
                }
                if let Some(rest) = &o.rest {
                    from_target(&rest.target, into);
                }
            }
            AssignmentTarget::ArrayAssignmentTarget(a) => {
                for el in a.elements.iter().flatten() {
                    from_maybe_default(el, into);
                }
                if let Some(rest) = &a.rest {
                    from_target(&rest.target, into);
                }
            }
            // A wrapped target (`[count!] = …`) writes its name.
            _ => {
                if let Some(id) = target_identifier(t) {
                    into.insert(id.name.to_string());
                }
            }
        }
    }
    from_target(target, into)
}

/// Module-scope declared names (collision scan). Mirrors `collectDeclaredNames`.
fn collect_declared_names(stmt: &Statement, into: &mut FxHashSet<String>) {
    match stmt {
        Statement::VariableDeclaration(decl) => {
            for d in &decl.declarations {
                collect_pattern_names(&d.id, into);
            }
        }
        Statement::FunctionDeclaration(f) => {
            if let Some(id) = &f.id {
                into.insert(id.name.to_string());
            }
        }
        Statement::ClassDeclaration(c) => {
            if let Some(id) = &c.id {
                into.insert(id.name.to_string());
            }
        }
        Statement::ImportDeclaration(imp) => {
            if let Some(specs) = &imp.specifiers {
                for spec in specs {
                    let local = match spec {
                        ImportDeclarationSpecifier::ImportSpecifier(s) => &s.local,
                        ImportDeclarationSpecifier::ImportDefaultSpecifier(s) => &s.local,
                        ImportDeclarationSpecifier::ImportNamespaceSpecifier(s) => &s.local,
                    };
                    into.insert(local.name.to_string());
                }
            }
        }
        Statement::ExportDeclaration(e) => {
            collect_declaration_names(&e.declaration, into);
        }
        Statement::ExportDefaultDeclaration(e) => match &e.declaration {
            ExportDefaultDeclarationKind::FunctionDeclaration(f) => {
                if let Some(id) = &f.id {
                    into.insert(id.name.to_string());
                }
            }
            ExportDefaultDeclarationKind::ClassDeclaration(c) => {
                if let Some(id) = &c.id {
                    into.insert(id.name.to_string());
                }
            }
            _ => {}
        },
        _ => {}
    }
}

fn collect_declaration_names(decl: &Declaration, into: &mut FxHashSet<String>) {
    match decl {
        Declaration::VariableDeclaration(v) => {
            for d in &v.declarations {
                collect_pattern_names(&d.id, into);
            }
        }
        Declaration::FunctionDeclaration(f) => {
            if let Some(id) = &f.id {
                into.insert(id.name.to_string());
            }
        }
        Declaration::ClassDeclaration(c) => {
            if let Some(id) = &c.id {
                into.insert(id.name.to_string());
            }
        }
        _ => {}
    }
}

/// Mirror of JS `HoistedVar`.
struct HoistedVar<'s, 'a> {
    d: &'s VariableDeclarator<'a>,
    is_nested: bool,
    is_loop_target: bool,
    within: Lists<'s, 'a>,
}

/// The statement lists around a hoisted `var`, from the body inwards.
type Lists<'s, 'a> = Vec<Rc<Vec<&'s Statement<'a>>>>;

/// The `var` declarators a body hoists. Mirrors the JS `hoistedVars`:
/// statement containers and the declaration in a loop's head — never into
/// expressions, never into nested functions.
fn hoisted_vars<'s, 'a: 's>(stmts: impl IntoIterator<Item = &'s Statement<'a>>) -> Vec<HoistedVar<'s, 'a>> {
    fn declared<'s, 'a>(v: &'s VariableDeclaration<'a>, is_nested: bool, is_loop_target: bool, within: &Lists<'s, 'a>, out: &mut Vec<HoistedVar<'s, 'a>>) {
        // Only `var` leaves a block: Plain Mode files are ES modules, always
        // strict, where a function binds in its nearest block (`enter_body`).
        if v.kind == VariableDeclarationKind::Var {
            out.extend(v.declarations.iter().map(|d| HoistedVar { d, is_nested, is_loop_target, within: within.clone() }));
        }
    }
    fn list<'s, 'a>(stmts: Vec<&'s Statement<'a>>, within: &Lists<'s, 'a>, out: &mut Vec<HoistedVar<'s, 'a>>) {
        let mut inner = within.clone();
        let stmts = Rc::new(stmts);
        inner.push(Rc::clone(&stmts));
        for s in stmts.iter() {
            visit(s, true, &inner, out);
        }
    }
    fn target<'s, 'a>(left: &'s ForStatementLeft<'a>, within: &Lists<'s, 'a>, out: &mut Vec<HoistedVar<'s, 'a>>) {
        if let ForStatementLeft::VariableDeclaration(v) = left {
            declared(v, true, true, within, out);
        }
    }
    fn visit<'s, 'a>(s: &'s Statement<'a>, is_nested: bool, within: &Lists<'s, 'a>, out: &mut Vec<HoistedVar<'s, 'a>>) {
        match s {
            Statement::VariableDeclaration(v) => declared(v, is_nested, false, within, out),
            Statement::BlockStatement(b) => list(b.body.iter().collect(), within, out),
            Statement::IfStatement(i) => {
                visit(&i.consequent, true, within, out);
                if let Some(alt) = &i.alternate {
                    visit(alt, true, within, out);
                }
            }
            Statement::TryStatement(t) => {
                list(t.block.body.iter().collect(), within, out);
                if let Some(h) = &t.handler {
                    list(h.body.body.iter().collect(), within, out);
                }
                if let Some(f) = &t.finalizer {
                    list(f.body.iter().collect(), within, out);
                }
            }
            Statement::SwitchStatement(sw) => list(sw.cases.iter().flat_map(|c| c.consequent.iter()).collect(), within, out),
            Statement::ForStatement(f) => {
                if let Some(ForStatementInit::VariableDeclaration(v)) = &f.init {
                    declared(v, true, false, within, out);
                }
                visit(&f.body, true, within, out);
            }
            Statement::ForInStatement(f) => {
                target(&f.left, within, out);
                visit(&f.body, true, within, out);
            }
            Statement::ForOfStatement(f) => {
                target(&f.left, within, out);
                visit(&f.body, true, within, out);
            }
            Statement::WhileStatement(w) => visit(&w.body, true, within, out),
            Statement::DoWhileStatement(d) => visit(&d.body, true, within, out),
            Statement::LabeledStatement(l) => visit(&l.body, true, within, out),
            _ => {}
        }
    }
    let stmts: Rc<Vec<&'s Statement<'a>>> = Rc::new(stmts.into_iter().collect());
    let within = vec![Rc::clone(&stmts)];
    let mut out = Vec::new();
    for s in stmts.iter() {
        visit(s, false, &within, &mut out);
    }
    out
}

/// The names of `hoisted_vars`.
fn hoist_scan<'s, 'a: 's>(stmts: impl IntoIterator<Item = &'s Statement<'a>>, into: &mut FxHashSet<String>) {
    for v in hoisted_vars(stmts) {
        collect_pattern_names(&v.d.id, into);
    }
}

fn pattern_binds(pattern: &BindingPattern, name: &str) -> bool {
    let mut names = FxHashSet::default();
    collect_pattern_names(pattern, &mut names);
    names.contains(name)
}

// ─── Query visitors (Visit-trait walks mirroring the JS generic walks) ─────

/// Does any declaration ANYWHERE inside (nested functions included) bind
/// `name`? Mirrors `declaresNameDeep` (FunctionDeclaration/ClassDeclaration
/// ids + VariableDeclaration patterns; full descent).
struct DeclaresName<'q> {
    name: &'q str,
    found: bool,
}
impl<'a, 'q> Visit<'a> for DeclaresName<'q> {
    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        if self.found {
            return;
        }
        let mut names = FxHashSet::default();
        for d in &it.declarations {
            collect_pattern_names(&d.id, &mut names);
        }
        if names.contains(self.name) {
            self.found = true;
            return;
        }
        walk::walk_variable_declaration(self, it);
    }
    fn visit_function(&mut self, it: &Function<'a>, flags: oxc_syntax::scope::ScopeFlags) {
        if self.found {
            return;
        }
        if it.r#type == FunctionType::FunctionDeclaration {
            if let Some(id) = &it.id {
                if id.name == self.name {
                    self.found = true;
                    return;
                }
            }
        }
        // A parameter binds it too (a bodyless declaration binds nothing).
        if matches!(it.r#type, FunctionType::FunctionDeclaration | FunctionType::FunctionExpression)
            && params_bind(&it.params, self.name)
        {
            self.found = true;
            return;
        }
        walk::walk_function(self, it, flags);
    }
    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        if self.found {
            return;
        }
        if params_bind(&it.params, self.name) {
            self.found = true;
            return;
        }
        walk::walk_arrow_function_expression(self, it);
    }
    fn visit_catch_clause(&mut self, it: &CatchClause<'a>) {
        if self.found {
            return;
        }
        if let Some(p) = &it.param {
            let mut names = FxHashSet::default();
            collect_pattern_names(&p.pattern, &mut names);
            if names.contains(self.name) {
                self.found = true;
                return;
            }
        }
        walk::walk_catch_clause(self, it);
    }
    fn visit_class(&mut self, it: &Class<'a>) {
        if self.found {
            return;
        }
        if it.r#type == ClassType::ClassDeclaration {
            if let Some(id) = &it.id {
                if id.name == self.name {
                    self.found = true;
                    return;
                }
            }
        }
        walk::walk_class(self, it);
    }
}

fn params_bind(params: &FormalParameters, name: &str) -> bool {
    let mut names = FxHashSet::default();
    for p in &params.items {
        collect_pattern_names(&p.pattern, &mut names);
    }
    if let Some(rest) = &params.rest {
        collect_pattern_names(&rest.rest.argument, &mut names);
    }
    names.contains(name)
}

fn declares_name_deep_in(stmts: &[Statement], name: &str) -> bool {
    let mut v = DeclaresName { name, found: false };
    for s in stmts {
        v.visit_statement(s);
        if v.found {
            return true;
        }
    }
    false
}
fn declares_name_deep_block(body: &FunctionBody, name: &str) -> bool {
    declares_name_deep_in(&body.statements, name)
}
fn declares_name_deep_expr(expr: &Expression, name: &str) -> bool {
    let mut v = DeclaresName { name, found: false };
    v.visit_expression(expr);
    v.found
}

/// Mirrors `statementContainsReturn`: a ReturnStatement anywhere in the
/// statement, stopping at EVERY function boundary (decls, exprs, arrows).
struct ReturnFinder {
    found: bool,
}
impl<'a> Visit<'a> for ReturnFinder {
    fn visit_return_statement(&mut self, _it: &ReturnStatement<'a>) {
        self.found = true;
    }
    fn visit_function(&mut self, _it: &Function<'a>, _flags: oxc_syntax::scope::ScopeFlags) {}
    fn visit_arrow_function_expression(&mut self, _it: &ArrowFunctionExpression<'a>) {}
}
fn stmt_contains_return(s: &Statement) -> bool {
    let mut v = ReturnFinder { found: false };
    v.visit_statement(s);
    v.found
}

/// Mirrors `containsJsxReturn`: JSX anywhere in the function body, stopping
/// at FunctionDeclaration/FunctionExpression but NOT at arrows (the JS walk
/// descends into arrow bodies — deliberate parity).
struct JsxReturnFinder {
    found: bool,
}
impl<'a> Visit<'a> for JsxReturnFinder {
    fn visit_jsx_element(&mut self, _it: &JSXElement<'a>) {
        self.found = true;
    }
    fn visit_jsx_fragment(&mut self, _it: &JSXFragment<'a>) {
        self.found = true;
    }
    fn visit_function(&mut self, _it: &Function<'a>, _flags: oxc_syntax::scope::ScopeFlags) {}
}
fn contains_jsx_return(body: &FnBody) -> bool {
    let mut v = JsxReturnFinder { found: false };
    match body {
        FnBody::Block(b) => {
            for s in &b.statements {
                v.visit_statement(s);
                if v.found {
                    return true;
                }
            }
        }
        FnBody::Expr(e) => v.visit_expression(e),
        FnBody::None => {}
    }
    v.found
}

/// What a props default evaluates, outside the functions in it: those run later
/// (mirror of JS `evaluates` with its three type sets).
#[derive(Default)]
struct Evaluated {
    elements: bool,
    awaits: bool,
    runs_code: bool,
}
impl<'a> Visit<'a> for Evaluated {
    fn visit_function(&mut self, _it: &Function<'a>, _flags: oxc_syntax::scope::ScopeFlags) {}
    fn visit_arrow_function_expression(&mut self, _it: &ArrowFunctionExpression<'a>) {}
    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        self.elements = true;
        walk::walk_jsx_element(self, it);
    }
    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        self.elements = true;
        walk::walk_jsx_fragment(self, it);
    }
    fn visit_await_expression(&mut self, it: &AwaitExpression<'a>) {
        self.awaits = true;
        walk::walk_await_expression(self, it);
    }
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        self.runs_code = true;
        walk::walk_call_expression(self, it);
    }
    fn visit_new_expression(&mut self, it: &NewExpression<'a>) {
        self.runs_code = true;
        walk::walk_new_expression(self, it);
    }
    fn visit_tagged_template_expression(&mut self, it: &TaggedTemplateExpression<'a>) {
        self.runs_code = true;
        walk::walk_tagged_template_expression(self, it);
    }
    fn visit_import_expression(&mut self, it: &ImportExpression<'a>) {
        self.runs_code = true;
        walk::walk_import_expression(self, it);
    }
    fn visit_assignment_expression(&mut self, it: &AssignmentExpression<'a>) {
        self.runs_code = true;
        walk::walk_assignment_expression(self, it);
    }
    fn visit_update_expression(&mut self, it: &UpdateExpression<'a>) {
        self.runs_code = true;
        walk::walk_update_expression(self, it);
    }
}

/// Mirror of JS `onlyReads`.
fn only_reads(e: &Expression) -> bool {
    match unwrap_type_layers(e) {
        Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BigIntLiteral(_)
        | Expression::StringLiteral(_)
        | Expression::ImportMeta(_) => true,
        Expression::Identifier(id) => id.name != "arguments",
        Expression::TemplateLiteral(t) => t.expressions.iter().all(only_reads),
        Expression::UnaryExpression(u) => u.operator != UnaryOperator::Delete && only_reads(&u.argument),
        Expression::BinaryExpression(b) => only_reads(&b.left) && only_reads(&b.right),
        Expression::LogicalExpression(l) => only_reads(&l.left) && only_reads(&l.right),
        Expression::ConditionalExpression(c) => {
            only_reads(&c.test) && only_reads(&c.consequent) && only_reads(&c.alternate)
        }
        Expression::StaticMemberExpression(m) => only_reads(&m.object),
        Expression::ComputedMemberExpression(m) => only_reads(&m.object) && only_reads(&m.expression),
        Expression::PrivateFieldExpression(m) => only_reads(&m.object),
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::CallExpression(_) => false,
            ChainElement::StaticMemberExpression(m) => only_reads(&m.object),
            ChainElement::ComputedMemberExpression(m) => only_reads(&m.object) && only_reads(&m.expression),
            ChainElement::PrivateFieldExpression(m) => only_reads(&m.object),
            ChainElement::TSNonNullExpression(x) => only_reads(&x.expression),
        },
        _ => false,
    }
}

/// Mirror of JS `isReadyMade`.
fn is_ready_made(e: &Expression) -> bool {
    match unwrap_type_layers(e) {
        Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BigIntLiteral(_)
        | Expression::StringLiteral(_)
        | Expression::RegExpLiteral(_)
        | Expression::ArrowFunctionExpression(_)
        | Expression::FunctionExpression(_) => true,
        Expression::ArrayExpression(a) => a.elements.iter().all(|el| el.as_expression().is_some_and(is_ready_made)),
        Expression::ObjectExpression(o) => o.properties.iter().all(|p| match p {
            ObjectPropertyKind::ObjectProperty(p) => !p.computed && is_ready_made(&p.value),
            ObjectPropertyKind::SpreadProperty(_) => false,
        }),
        _ => false,
    }
}

/// How a props default is bound that is more than a read (mirror of JS `BoundDefault`).
struct BoundDefault {
    name: String,
    read: String,
    open: String,
    close: &'static str,
    runs: bool,
}

/// Mirrors `mentionsReactive`: does the expression mention a non-shadow
/// binding, or a `props.*` member of the current component? The JS generic
/// walk visits property-name Identifiers too (`obj.loading` mentions a state
/// named `loading`) — `visit_identifier_name` preserves that quirk. TS type
/// positions are skipped, as the JS walk skips `typeAnnotation` keys.
struct ReactiveMention<'q, 'p> {
    scopes: &'q [FxHashMap<String, Bind>],
    props_var: Option<&'p str>,
    found: bool,
}
impl<'q, 'p> ReactiveMention<'q, 'p> {
    fn check(&mut self, name: &str) {
        for scope in self.scopes.iter().rev() {
            if let Some(b) = scope.get(name) {
                if !b.is_shadow() {
                    self.found = true;
                }
                return;
            }
        }
    }
}
impl<'a, 'q, 'p> Visit<'a> for ReactiveMention<'q, 'p> {
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.check(it.name.as_str());
    }
    fn visit_identifier_name(&mut self, it: &IdentifierName<'a>) {
        self.check(it.name.as_str());
    }
    fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        if let (Some(pv), Expression::Identifier(obj)) = (self.props_var, &it.object) {
            if obj.name == pv {
                self.found = true;
                return;
            }
        }
        walk::walk_static_member_expression(self, it);
    }
    fn visit_computed_member_expression(&mut self, it: &ComputedMemberExpression<'a>) {
        if let (Some(pv), Expression::Identifier(obj)) = (self.props_var, &it.object) {
            if obj.name == pv {
                self.found = true;
                return;
            }
        }
        walk::walk_computed_member_expression(self, it);
    }
    fn visit_ts_type_annotation(&mut self, _it: &TSTypeAnnotation<'a>) {}
    fn visit_ts_as_expression(&mut self, it: &TSAsExpression<'a>) {
        self.visit_expression(&it.expression);
    }
    fn visit_ts_satisfies_expression(&mut self, it: &TSSatisfiesExpression<'a>) {
        self.visit_expression(&it.expression);
    }
    fn visit_ts_instantiation_expression(&mut self, it: &TSInstantiationExpression<'a>) {
        self.visit_expression(&it.expression);
    }
}

/// A free name of a props default as pasted (mirror of JS `DefaultRead`).
#[derive(Clone)]
struct DefaultRead {
    name: String,
    index: Option<usize>,
}

/// Mirror of the JS `defaultSink` record.
struct DefaultSink {
    reads: Vec<DefaultRead>,
    used: OrderedSet,
    later: OrderedSet,
    depth: usize,
    tdz: FxHashSet<String>,
    /// The functions and names of `held_by`, by the start of their span.
    held: FxHashSet<u32>,
    lazy: u32,
    owner: u32,
}

/// Mirror of JS `heldBy`: the functions and names a default only holds.
fn held_by(node: &Expression, into: &mut FxHashSet<u32>) {
    match unwrap_ts(node) {
        n @ (Expression::Identifier(_) | Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)) => {
            into.insert(n.span().start);
        }
        Expression::ArrayExpression(a) => a.elements.iter().filter_map(|el| el.as_expression()).for_each(|e| held_by(e, into)),
        Expression::ObjectExpression(o) => {
            for p in &o.properties {
                if let ObjectPropertyKind::ObjectProperty(p) = p {
                    held_by(&p.value, into);
                }
            }
        }
        Expression::ConditionalExpression(c) => {
            held_by(&c.consequent, into);
            held_by(&c.alternate, into);
        }
        Expression::LogicalExpression(l) => {
            held_by(&l.left, into);
            held_by(&l.right, into);
        }
        Expression::JSXElement(el) => held_by_element(el, into),
        Expression::JSXFragment(f) => held_by_children(&f.children, into),
        _ => {}
    }
}
fn held_by_element(el: &JSXElement, into: &mut FxHashSet<u32>) {
    if let JSXElementName::Identifier(_) | JSXElementName::IdentifierReference(_) = &el.opening_element.name {
        into.insert(el.opening_element.name.span().start);
    }
    for attr in &el.opening_element.attributes {
        let JSXAttributeItem::Attribute(a) = attr else { continue };
        match &a.value {
            Some(JSXAttributeValue::ExpressionContainer(c)) => c.expression.as_expression().into_iter().for_each(|e| held_by(e, into)),
            Some(JSXAttributeValue::Element(el)) => held_by_element(el, into),
            Some(JSXAttributeValue::Fragment(f)) => held_by_children(&f.children, into),
            _ => {}
        }
    }
    held_by_children(&el.children, into);
}
fn held_by_children(children: &[JSXChild], into: &mut FxHashSet<u32>) {
    for child in children {
        match child {
            JSXChild::ExpressionContainer(c) => c.expression.as_expression().into_iter().for_each(|e| held_by(e, into)),
            JSXChild::Element(el) => held_by_element(el, into),
            JSXChild::Fragment(f) => held_by_children(&f.children, into),
            _ => {}
        }
    }
}

/// The warning for a props pattern kept as written (mirror of JS `keptMessage`).
fn kept_message(why: &str, fix: &str) -> String {
    format!("{why}: props destructuring kept, read once, not live. {fix}.")
}

/// The names `enter_body` binds: the body's `var`s, and what its own level
/// declares (mirror of JS `bodyNames`).
fn body_names<'s, 'a: 's>(stmts: impl IntoIterator<Item = &'s Statement<'a>> + Clone) -> FxHashSet<String> {
    let mut names = FxHashSet::default();
    hoist_scan(stmts.clone(), &mut names);
    for st in stmts {
        match st {
            Statement::ImportDeclaration(_) => {}
            Statement::TSEnumDeclaration(e) => {
                names.insert(e.id.name.to_string());
            }
            Statement::ExportDeclaration(x) => match &x.declaration {
                Declaration::TSEnumDeclaration(e) => {
                    names.insert(e.id.name.to_string());
                }
                d => collect_declaration_names(d, &mut names),
            },
            _ => collect_declared_names(st, &mut names),
        }
    }
    names
}

// ─── TS/paren unwrap ───────────────────────────────────────────────────────

fn unwrap_ts<'b, 'a>(mut e: &'b Expression<'a>) -> &'b Expression<'a> {
    loop {
        match e {
            Expression::TSAsExpression(x) => e = &x.expression,
            Expression::TSSatisfiesExpression(x) => e = &x.expression,
            Expression::TSNonNullExpression(x) => e = &x.expression,
            Expression::TSInstantiationExpression(x) => e = &x.expression,
            Expression::ParenthesizedExpression(x) => e = &x.expression,
            _ => return e,
        }
    }
}

/// Mirror of JS `unwrapTypeLayers`.
fn unwrap_type_layers<'b, 'a>(mut e: &'b Expression<'a>) -> &'b Expression<'a> {
    loop {
        match e {
            Expression::ParenthesizedExpression(x) => e = &x.expression,
            Expression::TSAsExpression(x) => e = &x.expression,
            Expression::TSSatisfiesExpression(x) => e = &x.expression,
            Expression::TSNonNullExpression(x) => e = &x.expression,
            Expression::TSTypeAssertion(x) => e = &x.expression,
            _ => return e,
        }
    }
}

/// The identifier an assignment target writes, seen through every wrapper
/// TypeScript allows on a target (`as`, `!`, `satisfies`, `<T>`) and
/// parentheses, in any nesting (mirror of JS `targetIdentifier`). Every write
/// site (`=`, compound, `++` / `--`, destructuring, for-in / for-of) asks this
/// one function, so a wrapped name is the same write as a bare one.
fn target_identifier<'b, 'a>(t: &'b AssignmentTarget<'a>) -> Option<&'b IdentifierReference<'a>> {
    t.as_simple_assignment_target().and_then(simple_target_identifier)
}

pub(crate) fn simple_target_identifier<'b, 'a>(t: &'b SimpleAssignmentTarget<'a>) -> Option<&'b IdentifierReference<'a>> {
    let mut e = match t {
        SimpleAssignmentTarget::AssignmentTargetIdentifier(id) => return Some(id),
        SimpleAssignmentTarget::TSAsExpression(x) => &x.expression,
        SimpleAssignmentTarget::TSSatisfiesExpression(x) => &x.expression,
        SimpleAssignmentTarget::TSNonNullExpression(x) => &x.expression,
        SimpleAssignmentTarget::TSTypeAssertion(x) => &x.expression,
        _ => return None,
    };
    loop {
        match e {
            Expression::TSAsExpression(x) => e = &x.expression,
            Expression::TSSatisfiesExpression(x) => e = &x.expression,
            Expression::TSNonNullExpression(x) => e = &x.expression,
            Expression::TSTypeAssertion(x) => e = &x.expression,
            Expression::ParenthesizedExpression(x) => e = &x.expression,
            Expression::Identifier(id) => return Some(id),
            _ => return None,
        }
    }
}

fn is_pascal_case(name: &str) -> bool {
    name.chars().next().is_some_and(|c| c.is_ascii_uppercase())
}

// ─── Component detection + props pattern ───────────────────────────────────

/// Mirror of JS `PropsPattern` / `analyzePropsPattern`.
struct PropsShape {
    entries: Vec<(String, String, Option<String>)>, // (key path, local, defaultText)
    rest: Option<String>,
    top_keys: Vec<String>,
}

enum PropsPattern {
    Complex,
    Simple(PropsShape),
}

fn analyze_props_visit(src: &str, pat: &ObjectPattern, prefix: &str, out: &mut PropsShape) -> bool {
    for p in &pat.properties {
        if p.computed {
            return false;
        }
        let PropertyKey::StaticIdentifier(k) = &p.key else {
            return false;
        };
        if prefix.is_empty() {
            out.top_keys.push(k.name.to_string());
        }
        let key = format!("{prefix}{}", k.name);
        match &p.value {
            BindingPattern::BindingIdentifier(id) => {
                out.entries.push((key, id.name.to_string(), None));
            }
            BindingPattern::AssignmentPattern(ap) => {
                let BindingPattern::BindingIdentifier(id) = &ap.left else {
                    return false;
                };
                let right = ap.right.span();
                out.entries.push((
                    key,
                    id.name.to_string(),
                    Some(format!("({})", &src[right.start as usize..right.end as usize])),
                ));
            }
            BindingPattern::ObjectPattern(inner) => {
                if !analyze_props_visit(src, inner, &format!("{key}."), out) {
                    return false;
                }
            }
            _ => return false,
        }
    }
    if let Some(rest) = &pat.rest {
        if !prefix.is_empty() {
            return false;
        }
        let BindingPattern::BindingIdentifier(id) = &rest.argument else {
            return false;
        };
        out.rest = Some(id.name.to_string());
    }
    true
}

fn analyze_simple_props_pattern(src: &str, pat: &ObjectPattern) -> PropsPattern {
    let mut out = PropsShape {
        entries: Vec::new(),
        rest: None,
        top_keys: Vec::new(),
    };
    if analyze_props_visit(src, pat, "", &mut out) {
        PropsPattern::Simple(out)
    } else {
        PropsPattern::Complex
    }
}

impl<'a> P<'a> {
    fn rest_init(&mut self, props_var: &str, shape: &PropsShape) -> String {
        self.split_props_used = true;
        let keys: Vec<String> = shape.top_keys.iter().map(|k| format!("'{k}'")).collect();
        format!("{}({props_var}, [{}])[1]", self.split_props_name, keys.join(", "))
    }
    /// Mirror of JS `bindDefault`.
    fn bind_default(&mut self, e: &Expression<'a>, evaluated: &Evaluated) -> BoundDefault {
        if self.default_prefix.is_empty() {
            self.default_prefix.push_str("__default");
            while self.src.contains(&self.default_prefix) {
                self.default_prefix.push('_');
            }
        }
        let name = format!("{}{}", self.default_prefix, self.default_count);
        self.default_count += 1;
        if is_ready_made(e) {
            return BoundDefault { read: name.clone(), name, open: String::new(), close: "", runs: false };
        }
        let read = format!("{name}()");
        if evaluated.elements {
            return BoundDefault { name, read, open: "() => (".to_string(), close: ")", runs: false };
        }
        self.used.derived = true;
        let open = format!("{}(() => (", self.emit.derived);
        BoundDefault { name, read, open, close: "))", runs: evaluated.runs_code }
    }

    /// Mirror of JS `declarePropsPattern`: declares the pattern's names and
    /// returns the statements that take its place in the component.
    fn declare_props_shape(
        &mut self,
        shape: &PropsShape,
        props_var: &str,
        pat: &ObjectPattern<'a>,
        owner: u32,
        mut tdz: FxHashSet<String>,
        body: Option<&FunctionBody<'a>>,
    ) -> Vec<String> {
        struct Defaulted<'b, 'a> {
            local: String,
            key: String,
            expr: &'b Expression<'a>,
            /// Its place in `self.default_tracks`.
            tracks: usize,
            bound: Option<BoundDefault>,
            awaits: bool,
            tdz: FxHashSet<String>,
        }
        let mut defaults = Vec::new();
        collect_props_defaults(pat, &mut defaults);
        let mut defaults = defaults.into_iter();
        let mut defaulted: Vec<Defaulted> = Vec::new();
        let props_index = self.scope_index_of(props_var);
        for (key, local, source_text) in &shape.entries {
            let expr = source_text.as_ref().and_then(|_| defaults.next());
            let mut awaits = false;
            let bound = expr.filter(|e| !only_reads(e)).map(|e| {
                let mut evaluated = Evaluated::default();
                evaluated.visit_expression(e);
                awaits = evaluated.awaits;
                self.bind_default(e, &evaluated)
            });
            self.declare_binding(
                local,
                Bind::Prop {
                    props_var: props_var.to_string(),
                    key: key.clone(),
                    default_text: bound.as_ref().map(|b| b.read.clone()).or_else(|| source_text.clone()),
                    default_tracks: expr.map(|_| self.default_tracks.len()),
                    owner,
                    props_index,
                    default_reads: Vec::new(),
                },
            );
            if let Some(expr) = expr {
                defaulted.push(Defaulted { local: local.clone(), key: key.clone(), expr, tracks: self.default_tracks.len(), bound, awaits, tdz: tdz.clone() });
                self.default_tracks.push(Vec::new());
            }
            tdz.remove(local);
        }
        let mut declared: Vec<String> = Vec::new();
        let mut running: Vec<String> = Vec::new();
        if let Some(rest) = &shape.rest {
            self.declare_binding(rest, Bind::Shadow);
            self.rest_owners.insert((self.scopes.len() - 1, rest.to_string()), owner);
            declared.push(format!("{rest} = {}", self.rest_init(props_var, shape)));
        }
        let in_body = body.map(|b| body_names(b.statements.iter())).unwrap_or_default();
        // A default's reads are rewritten (law 1), with every prop of the
        // pattern in scope, on a scratch copy (mirror of JS `rewrittenText`):
        // first the defaults a read repeats, then the bound ones.
        let mut later_of: FxHashMap<String, OrderedSet> = FxHashMap::default();
        let mut ran: Vec<(FxHashSet<String>, OrderedSet)> = Vec::new();
        let (bound, repeated): (Vec<_>, Vec<_>) = defaulted.into_iter().partition(|d| d.bound.is_some());
        for d in repeated.into_iter().chain(bound) {
            let mut held = FxHashSet::default();
            held_by(d.expr, &mut held);
            let sink = DefaultSink {
                reads: Vec::new(),
                used: OrderedSet::new(),
                later: OrderedSet::new(),
                depth: self.scopes.len(),
                tdz: d.tdz,
                held,
                lazy: self.lazy,
                owner,
            };
            let saved = self.default_sink.replace(sink);
            self.open_frame(self.func_depth, None, None);
            self.cond_depth += 1;
            let text = self.rewritten_text(d.expr);
            self.cond_depth -= 1;
            self.default_tracks[d.tracks] = self.track.pop().map(|f| f.gated.items).unwrap_or_default();
            let Some(sink) = std::mem::replace(&mut self.default_sink, saved) else { continue };
            let reads = sink.reads;
            ran.push((sink.tdz, sink.used));
            later_of.insert(d.local.clone(), sink.later);
            if let Some(b) = &d.bound {
                if let Some(moved) = reads.iter().map(|r| &r.name).find(|n| in_body.contains(*n)) {
                    let why = format!("`{moved}` is re-bound where `{}` is read", d.local);
                    self.keep_props_local(owner, &why, &format!("Rename that inner `{moved}`"));
                }
                if d.awaits {
                    let why = format!("the default of `{}` is awaited", d.local);
                    self.keep_props_local(owner, &why, "Await the value in a statement of its own");
                }
                declared.push(format!("{} = {}{text}{}", b.name, b.open, b.close));
                if b.runs && !d.key.contains('.') {
                    running.push(format!("'{}' in {props_var} || {}", d.key, b.read));
                }
            } else if let Some(Bind::Prop { default_text, default_reads, .. }) =
                self.scopes.last_mut().and_then(|s| s.get_mut(d.local.as_str()))
            {
                *default_text = Some(format!("({text})"));
                *default_reads = reads;
            }
        }
        // What another default holds may run too (mirror of JS).
        for (tdz, mut used) in ran {
            let mut i = 0;
            while i < used.items.len() {
                if let Some(later) = later_of.get(&used.items[i]) {
                    for read in &later.items {
                        if tdz.contains(read) {
                            self.keep_uninitialized(owner, read);
                        }
                        used.add(read.clone());
                    }
                }
                i += 1;
            }
        }
        if declared.is_empty() {
            return Vec::new();
        }
        let mut statements = vec![format!("const {}", declared.join(", "))];
        statements.append(&mut running);
        statements
    }

    /// Mirror of JS `propsLocalReason`.
    fn props_local_reason(&self, shape: &PropsShape, owner: u32, body: &FnBody<'_, 'a>) -> Option<String> {
        if let Some(r) = self.kept.get(&owner) {
            return Some(r.clone());
        }
        let mut vars = FxHashSet::default();
        if let FnBody::Block(b) = body {
            hoist_scan(b.statements.iter(), &mut vars);
        }
        let local = shape
            .entries
            .iter()
            .find(|(_, l, _)| vars.contains(l))
            .map(|(_, l, _)| l.clone())
            .or_else(|| shape.rest.clone().filter(|r| vars.contains(r)));
        local.map(|l| kept_message(&format!("`{l}` is re-declared with `var`"), "Rename the `var`"))
    }

    /// The text of `expr` with its reads rewritten, leaving the output untouched.
    fn rewritten_text(&mut self, expr: &Expression<'a>) -> String {
        let scratch = Magic { inserts: Vec::new(), dels: Vec::new(), seq: 0 };
        let saved = std::mem::replace(&mut self.ms, scratch);
        self.walk_expr(expr, true);
        let scratch = std::mem::replace(&mut self.ms, saved);
        // Only the default's own span is rendered (a whole-file render per
        // default made the pass quadratic). Mirror of JS `ms.slice`.
        let sp = expr.span();
        let out = scratch.render_range(self.src, sp.start, sp.end);
        self.rendered_bytes += out.len() as u32;
        out
    }
}

/// The default expressions of a simple props pattern, in the order
/// `analyze_props_visit` records its entries.
fn collect_props_defaults<'b, 'a>(pat: &'b ObjectPattern<'a>, out: &mut Vec<&'b Expression<'a>>) {
    for p in &pat.properties {
        match &p.value {
            BindingPattern::AssignmentPattern(ap) => out.push(&ap.right),
            BindingPattern::ObjectPattern(inner) => collect_props_defaults(inner, out),
            _ => {}
        }
    }
}

impl<'a> P<'a> {
    fn declare_pattern_as_shadow(&mut self, pat: &BindingPattern<'a>) {
        let mut names = FxHashSet::default();
        collect_pattern_names(pat, &mut names);
        for n in names {
            self.declare_binding(&n, Bind::Shadow);
        }
    }

    /// Default values in params/patterns are expressions — walk them. The
    /// TOP-level param default lives on `FormalParameter.initializer` in oxc
    /// (ESTree wraps the pattern in AssignmentPattern instead); the JS walk
    /// order — top default first, then inner pattern defaults — is preserved
    /// by `walk_formal_param_defaults`.
    fn walk_pattern_defaults(&mut self, pat: &BindingPattern<'a>) {
        match pat {
            BindingPattern::AssignmentPattern(ap) => {
                self.walk_expr(&ap.right, true);
                self.walk_pattern_defaults(&ap.left);
            }
            BindingPattern::ObjectPattern(o) => {
                for p in &o.properties {
                    if p.computed {
                        if let Some(key) = p.key.as_expression() {
                            self.walk_expr(key, true);
                        }
                    }
                    self.walk_pattern_defaults(&p.value);
                }
                if let Some(rest) = &o.rest {
                    self.walk_pattern_defaults(&rest.argument);
                }
            }
            BindingPattern::ArrayPattern(a) => {
                for el in a.elements.iter().flatten() {
                    self.walk_pattern_defaults(el);
                }
                if let Some(rest) = &a.rest {
                    self.walk_pattern_defaults(&rest.argument);
                }
            }
            BindingPattern::BindingIdentifier(_) => {}
        }
    }

    /// The READS inside an assignment pattern — defaults, computed keys, a
    /// member target's object — never the names it writes. Mirrors the
    /// assignment-pattern arms of JS `walkParamDefaults`.
    fn walk_target_reads(&mut self, t: &AssignmentTarget<'a>) {
        match t {
            AssignmentTarget::ArrayAssignmentTarget(a) => {
                for el in a.elements.iter().flatten() {
                    self.walk_target_maybe_default(el);
                }
                if let Some(rest) = &a.rest {
                    self.walk_target_reads(&rest.target);
                }
            }
            AssignmentTarget::ObjectAssignmentTarget(o) => {
                for p in &o.properties {
                    match p {
                        AssignmentTargetProperty::AssignmentTargetPropertyIdentifier(pi) => {
                            if let Some(init) = &pi.init {
                                self.walk_expr(init, true);
                            }
                        }
                        AssignmentTargetProperty::AssignmentTargetPropertyProperty(pp) => {
                            if pp.computed {
                                if let Some(key) = pp.name.as_expression() {
                                    self.walk_expr(key, true);
                                }
                            }
                            self.walk_target_maybe_default(&pp.binding);
                        }
                    }
                }
                if let Some(rest) = &o.rest {
                    self.walk_target_reads(&rest.target);
                }
            }
            AssignmentTarget::StaticMemberExpression(m) => self.walk_expr(&m.object, true),
            AssignmentTarget::ComputedMemberExpression(m) => {
                self.walk_expr(&m.object, true);
                self.walk_expr(&m.expression, true);
            }
            AssignmentTarget::PrivateFieldExpression(m) => self.walk_expr(&m.object, true),
            _ => {}
        }
    }

    fn walk_target_maybe_default(&mut self, t: &AssignmentTargetMaybeDefault<'a>) {
        if let AssignmentTargetMaybeDefault::AssignmentTargetWithDefault(d) = t {
            self.walk_expr(&d.init, true);
            self.walk_target_reads(&d.binding);
        } else if let Some(at) = t.as_assignment_target() {
            self.walk_target_reads(at);
        }
    }

    /// Mirror of JS `walkDecorators`: one that gained a call is parenthesized.
    fn walk_decorators(&mut self, decorators: &oxc_allocator::Vec<'a, Decorator<'a>>) {
        for d in decorators {
            let e = &d.expression;
            let before = self.rewrites;
            self.walk_expr(e, true);
            if self.rewrites > before
                && !matches!(e, Expression::Identifier(_) | Expression::ParenthesizedExpression(_))
            {
                let sp = e.span();
                self.ms.append_right(sp.start, "(".to_string());
                self.ms.append_left(sp.end, ")".to_string());
            }
        }
    }

    /// Mirror of JS `findVarStates`. The scope of a function's parameters is the current one.
    fn find_var_states(&mut self, stmts: &[Statement<'a>], has_params: bool) {
        self.var_states = FxHashMap::default();
        let vars = hoisted_vars(stmts);
        let mut seen: FxHashSet<&str> = FxHashSet::default();
        for first in &vars {
            let (Some(kind), BindingPattern::BindingIdentifier(id)) = (self.hoisted_kind(first), &first.d.id) else {
                continue;
            };
            let name = id.name.as_str();
            if !seen.insert(name) {
                continue;
            }
            let all: Vec<_> = vars.iter().filter(|v| pattern_binds(&v.d.id, name)).collect();
            let same = |v: &HoistedVar<'_, 'a>| {
                self.hoisted_kind(v).is_some_and(|k| std::mem::discriminant(&k) == std::mem::discriminant(&kind))
            };
            let is_other = (has_params && self.scopes.last().is_some_and(|s| s.contains_key(name)))
                || stmts
                    .iter()
                    .any(|st| matches!(st, Statement::FunctionDeclaration(f) if f.body.is_some() && f.id.as_ref().is_some_and(|i| i.name == name)))
                || all.iter().any(|v| (v.d.init.is_some() || v.is_loop_target) && !same(v));
            if is_other {
                self.warn(
                    first.d.span.start,
                    &format!("`{name}` is declared with `var` here, and as something else in the same function: outside its block it is not this state. Declare it with `let`, under a name of its own."),
                );
            } else {
                let stays = all.len() > 1 || first.is_nested;
                self.var_states.insert(name.to_string(), VarState { kind, stays });
            }
        }
    }

    /// Mirror of JS `hoistedKind`.
    fn hoisted_kind(&self, v: &HoistedVar<'_, 'a>) -> Option<Bind> {
        let marker = self.marker_call(v.d)?;
        let name = match &marker.call.callee {
            Expression::Identifier(id) => id.name.as_str(),
            Expression::StaticMemberExpression(m) => match &m.object {
                Expression::Identifier(obj) => obj.name.as_str(),
                _ => return None,
            },
            _ => return None,
        };
        if v.within.iter().any(|stmts| body_names(stmts.iter().copied()).contains(name)) {
            return None;
        }
        marker.kind
    }

    fn var_state(&self, id: &BindingPattern<'a>) -> Option<&VarState> {
        match id {
            BindingPattern::BindingIdentifier(id) => self.var_states.get(id.name.as_str()),
            _ => None,
        }
    }

    /// Mirror of JS `enterBody`: declare everything a body binds before any of
    /// it runs. EVERY statement list is walked after this one step.
    fn enter_body<'s>(&mut self, stmts: impl IntoIterator<Item = &'s Statement<'a>> + Clone)
    where
        'a: 's,
    {
        for n in &body_names(stmts.clone()) {
            self.declare_binding(n, Bind::Shadow);
        }
        // Only now what each one is: a local named `state` hides the marker.
        let mut below = FxHashSet::default();
        for st in stmts.clone() {
            let decl = match st {
                Statement::VariableDeclaration(v) => Some(v),
                Statement::ExportDeclaration(e) => match &e.declaration {
                    Declaration::VariableDeclaration(v) => Some(v),
                    Declaration::ClassDeclaration(_) => {
                        collect_declaration_names(&e.declaration, &mut below);
                        None
                    }
                    _ => None,
                },
                Statement::ClassDeclaration(_) => {
                    collect_declared_names(st, &mut below);
                    None
                }
                _ => None,
            };
            for d in decl.iter().flat_map(|v| &v.declarations) {
                collect_pattern_names(&d.id, &mut below);
                let kind = self.marker_call(d).and_then(|m| m.kind);
                if let (Some(kind), BindingPattern::BindingIdentifier(id)) = (kind, &d.id) {
                    self.declare_binding(id.name.as_str(), kind);
                }
            }
        }
        if !self.var_states.is_empty() {
            for v in hoisted_vars(stmts) {
                if let (Some(kind), BindingPattern::BindingIdentifier(id)) = (self.var_state(&v.d.id).map(|s| s.kind.clone()), &v.d.id) {
                    self.declare_binding(id.name.as_str(), kind);
                }
            }
        }
        let depth = self.func_depth;
        let names = below.into_iter().map(|n| (n, Ahead { depth, used_at: Cell::new(None) }));
        self.ahead.entry(self.scopes.len() - 1).or_default().extend(names);
    }

    /// Mirror of JS `usedAt`.
    fn used_at(&self, name: &str) -> Option<u32> {
        self.ahead_of(self.scopes.len() - 1, name)?.used_at.get()
    }

    /// Mirror of JS `noteUsedAbove`.
    fn note_used_above(&mut self, start: u32, names: &FxHashSet<String>) {
        if let Some(at) = names.iter().filter_map(|n| self.used_at(n)).min() {
            self.used_above.insert(start, at);
        }
    }

    /// A class declaration's name, bound where the walk comes to it.
    fn declare_class(&mut self, c: &Class<'a>) {
        if let Some(id) = &c.id {
            self.note_used_above(c.span.start, &FxHashSet::from_iter([id.name.to_string()]));
            self.declare_binding(id.name.as_str(), Bind::Shadow);
        }
    }

    /// Mirror of JS `walkBody`: a block-like body in a scope of its own.
    fn walk_body(&mut self, stmts: &[Statement<'a>]) {
        self.scopes.push(FxHashMap::default());
        self.enter_body(stmts.iter());
        for st in stmts {
            self.walk_stmt(st);
        }
        self.scopes.pop();
    }

    fn walk_formal_param_defaults(&mut self, param: &FormalParameter<'a>) {
        if let Some(init) = &param.initializer {
            self.walk_expr(init, true);
        }
        self.walk_pattern_defaults(&param.pattern);
    }

    fn walk_function_decl(&mut self, f: &Function<'a>, component_name: Option<&str>) {
        // A body-less declaration (`declare function`, an overload signature)
        // binds its name (the caller did) and has nothing to rewrite.
        if f.r#type == FunctionType::TSDeclareFunction {
            return;
        }
        let body = match &f.body {
            Some(b) => FnBody::Block(b),
            None => FnBody::None,
        };
        // A named function expression binds its own name inside itself.
        let own = if f.r#type == FunctionType::FunctionExpression { f.id.as_ref() } else { None };
        self.walk_function_core(f.span.start, &f.params, body, f.generator, f.r#async, component_name, own.map(|id| id.name.as_str()));
    }

    fn walk_arrow(&mut self, f: &ArrowFunctionExpression<'a>) {
        match &f.body {
            ArrowFunctionBody::FunctionBody(b) => {
                self.walk_function_core(f.span.start, &f.params, FnBody::Block(b), false, f.r#async, None, None)
            }
            other => match other.as_expression() {
                Some(e) => self.walk_function_core(f.span.start, &f.params, FnBody::Expr(e), false, f.r#async, None, None),
                None => self.walk_function_core(f.span.start, &f.params, FnBody::None, false, f.r#async, None, None),
            },
        }
    }

    fn walk_function_core(
        &mut self,
        start: u32,
        params: &FormalParameters<'a>,
        body: FnBody<'_, 'a>,
        generator: bool,
        is_async: bool,
        component_name: Option<&str>,
        own_name: Option<&str>,
    ) {
        let is_component = (component_name.is_some_and(is_pascal_case)
            || contains_jsx_return(&body))
            && !generator;

        // Parameter decorators run where the function is DEFINED, outside its scope.
        for p in &params.items {
            self.walk_decorators(&p.decorators);
        }
        if let Some(rest) = &params.rest {
            self.walk_decorators(&rest.decorators);
        }
        // A function that a default only holds runs later; any other one in it
        // may be called there and then (mirror of JS).
        let deferred = u32::from(self.default_sink.as_ref().is_some_and(|s| s.held.contains(&start)));
        self.lazy += deferred;
        self.func_depth += 1;
        self.scopes.push(FxHashMap::default());
        let saved_cond = self.cond_depth;
        let saved_await = self.await_seen;
        let saved_exit = self.exit_seen;
        self.cond_depth = 0;

        // A named function expression's own name (mirror of JS `walkFunction`).
        if let Some(n) = own_name {
            self.declare_binding(n, Bind::Shadow);
        }
        // The parameters' scope: a default sees the parameters and the outer
        // scopes, never the body's own `var` / function names (they bind in the
        // body's scope, pushed after the parameters below).
        let hoisted = match &body {
            FnBody::Block(b) => body_names(b.statements.iter()),
            _ => FxHashSet::default(),
        };

        // Every parameter is in scope for every default (mirror of JS).
        for p in &params.items {
            self.declare_pattern_as_shadow(&p.pattern);
        }
        if let Some(rest) = &params.rest {
            self.declare_pattern_as_shadow(&rest.rest.argument);
        }
        // Params: possibly the props-destructure rewrite; everything else shadows.
        let mut props_var: Option<String> = None;
        let items = &params.items;
        if is_component && !items.is_empty() {
            let param0 = &items[0];
            let p0 = &param0.pattern;
            // A top-level param DEFAULT (`({ a } = {})`) is an ESTree
            // AssignmentPattern — never the props-rewrite shape.
            let has_default = param0.initializer.is_some();
            match p0 {
                BindingPattern::ObjectPattern(op) if !has_default => {
                    let analyzed = analyze_simple_props_pattern(self.src, op);
                    let kept_reason = match &analyzed {
                        PropsPattern::Simple(entries) => self.props_local_reason(entries, p0.span().start, &body),
                        PropsPattern::Complex => None,
                    };
                    match analyzed {
                        PropsPattern::Simple(_) if kept_reason.is_some() => {
                            // Kept as written: an ordinary parameter (mirror of JS).
                            self.warn_props_kept(p0.span().start, kept_reason.as_deref().unwrap_or_default());
                            self.walk_formal_param_defaults(param0);
                            self.declare_pattern_as_shadow(p0);
                        }
                        PropsPattern::Complex => {
                            self.warn(
                                p0.span().start,
                                "complex props destructuring (rest / nested / computed) is not rewritten — it captures values ONCE and loses reactivity. Take `props` and read properties directly.",
                            );
                            self.declare_pattern_as_shadow(p0);
                        }
                        PropsPattern::Simple(entries) => {
                            let mut names = FxHashSet::default();
                            collect_pattern_names(p0, &mut names);
                            for other in items.iter().skip(1) {
                                collect_pattern_names(&other.pattern, &mut names);
                            }
                            if let Some(rest) = &params.rest {
                                collect_pattern_names(&rest.rest.argument, &mut names);
                            }
                            // The first of props, __props, __props2, … bound
                            // nowhere in the function and in no enclosing
                            // scope (see the JS comment).
                            let mut pv = String::from("props");
                            let mut i = 1;
                            while names.contains(&pv)
                                || hoisted.contains(&pv)
                                || self.scope_index_of(&pv).is_some()
                                || match &body {
                                    FnBody::Block(b) => declares_name_deep_block(b, &pv),
                                    FnBody::Expr(e) => declares_name_deep_expr(e, &pv),
                                    FnBody::None => false,
                                }
                            {
                                pv = if i == 1 { String::from("__props") } else { format!("__props{i}") };
                                i += 1;
                            }
                            let pv = pv.as_str();
                            let ann_start = param0.type_annotation.as_ref().map(|t| t.span().start);
                            let p0span = p0.span();
                            self.ms.overwrite(
                                p0span.start,
                                ann_start.unwrap_or(p0span.end),
                                pv.to_string(),
                            );
                            // Declared, so a pasted read that it would re-bind is seen.
                            self.declare_binding(pv, Bind::Shadow);
                            let block = match &body {
                                FnBody::Block(b) => Some(*b),
                                _ => None,
                            };
                            let setup = self.declare_props_shape(&entries, pv, op, p0.span().start, names, block).join("; ");
                            if !setup.is_empty() {
                                match &body {
                                    FnBody::Block(b) => {
                                        self.ms.append_right(b.span.start + 1, format!(" {setup};"));
                                    }
                                    FnBody::Expr(e) => {
                                        let sp = e.span();
                                        self.ms.append_right(sp.start, format!("{{ {setup}; return ("));
                                        self.ms.append_left(sp.end, ") }".to_string());
                                    }
                                    FnBody::None => {}
                                }
                            }
                            props_var = Some(pv.to_string());
                        }
                    }
                }
                BindingPattern::BindingIdentifier(id) if !has_default => {
                    props_var = Some(id.name.to_string());
                    self.declare_binding(id.name.as_str(), Bind::Shadow);
                }
                _ => {
                    // Non-object, non-identifier (or defaulted) first param:
                    // ordinary shadow.
                    self.walk_formal_param_defaults(param0);
                    self.declare_pattern_as_shadow(p0);
                }
            }
            let owner = p0.span().start;
            self.later_params_of.insert(owner);
            for other in items.iter().skip(1) {
                self.walk_formal_param_defaults(other);
                self.declare_pattern_as_shadow(&other.pattern);
            }
            if let Some(rest) = &params.rest {
                self.walk_pattern_defaults(&rest.rest.argument);
                self.declare_pattern_as_shadow(&rest.rest.argument);
            }
            self.later_params_of.remove(&owner);
        } else {
            for p in items {
                self.walk_formal_param_defaults(p);
                self.declare_pattern_as_shadow(&p.pattern);
            }
            if let Some(rest) = &params.rest {
                self.walk_pattern_defaults(&rest.rest.argument);
                self.declare_pattern_as_shadow(&rest.rest.argument);
            }
        }

        self.fn_stack.push(FnInfo {
            props_var,
            is_component,
        });
        let outer_vars = std::mem::take(&mut self.var_states);
        if let FnBody::Block(b) = &body {
            self.find_var_states(&b.statements, true);
        }
        self.scopes.push(FxHashMap::default());
        if let FnBody::Block(b) = &body {
            self.enter_body(b.statements.iter());
        }

        match &body {
            FnBody::Block(b) => {
                for stmt in &b.statements {
                    self.walk_stmt(stmt);
                }
                // Tail detection runs AFTER the walk so component-BODY state
                // is in scope when the `if` tests are classified. Never for an
                // ASYNC component (mirrors plain.ts): its body runs once, and a
                // tail containing `await` cannot move into a plain closure.
                let wrap_from = if is_component && !is_async {
                    self.find_reactive_tail(b)
                } else {
                    None
                };
                if let Some(from) = wrap_from {
                    self.ms.append_left(from, "return () => {\n".to_string());
                    self.ms.append_right(b.span.end - 1, "\n}\n".to_string());
                }
            }
            FnBody::Expr(e) => self.walk_expr(e, true),
            FnBody::None => {}
        }

        self.fn_stack.pop();
        self.var_states = outer_vars;
        self.scopes.pop();
        self.scopes.pop();
        self.func_depth -= 1;
        self.lazy -= deferred;
        self.cond_depth = saved_cond;
        self.await_seen = saved_await;
        self.exit_seen = saved_exit;
    }

    /// Component tail wrap: mirrors `findReactiveTail`.
    fn find_reactive_tail(&mut self, body: &FunctionBody<'a>) -> Option<u32> {
        let stmts = &body.statements;
        for (i, s) in stmts.iter().enumerate() {
            let Statement::IfStatement(ifs) = s else {
                continue;
            };
            if !stmt_contains_return(s) {
                continue;
            }
            if !self.mentions_reactive(&ifs.test) {
                continue;
            }
            let has_var_state = |t: &Statement<'a>| hoisted_vars([t]).iter().any(|v| self.var_state(&v.d.id).is_some());
            let bad = stmts[i..].iter().any(|t| has_var_state(t) || match t {
                Statement::FunctionDeclaration(_) => true,
                Statement::VariableDeclaration(v) => {
                    v.kind == VariableDeclarationKind::Var || self.used_before(v.span.start, s.span().start)
                }
                Statement::ClassDeclaration(c) => self.used_before(c.span.start, s.span().start),
                _ => false,
            });
            if bad {
                self.warn(
                    s.span().start,
                    "a reactive early return could not be made live: the statement tail declares a hoisted `function`/`var`, or a name that is used above the conditional. Move those above it, or the branch is evaluated ONCE.",
                );
                return None;
            }
            return Some(s.span().start);
        }
        None
    }

    /// Was the declaration at `start` used by a statement above `at`?
    fn used_before(&self, start: u32, at: u32) -> bool {
        self.used_above.get(&start).is_some_and(|used| *used < at)
    }

    fn mentions_reactive(&self, expr: &Expression<'a>) -> bool {
        let props_var = self.fn_stack.last().and_then(|f| f.props_var.as_deref());
        let mut v = ReactiveMention {
            scopes: &self.scopes,
            props_var,
            found: false,
        };
        v.visit_expression(expr);
        v.found
    }

    // ─── Tracked-callback machinery (effect / derived) ─────────────────────

    fn walk_tracked_callback_fn(&mut self, f: &Function<'a>) {
        let (prologue_at, expr_body) = match &f.body {
            Some(b) => (Some(b.span.start + 1), None),
            None => (None, None),
        };
        self.open_tracked_frame(prologue_at, expr_body);
        self.walk_function_decl(f, None);
        self.close_tracked_frame();
    }

    fn walk_tracked_callback_arrow(&mut self, f: &ArrowFunctionExpression<'a>) {
        match &f.body {
            ArrowFunctionBody::FunctionBody(b) => {
                self.open_tracked_frame(Some(b.span.start + 1), None);
            }
            other => {
                let expr_span = other.as_expression().map(|e| e.span());
                self.open_tracked_frame(None, expr_span.map(|s| (s.start, s.end)));
            }
        }
        self.walk_arrow(f);
        self.close_tracked_frame();
    }

    fn open_frame(&mut self, func_depth: i32, prologue_at: Option<u32>, expr_body: Option<(u32, u32)>) {
        self.track.push(Frame {
            certain: OrderedSet::new(),
            gated: OrderedSet::new(),
            within: OrderedSet::new(),
            func_depth,
            opened_in: self.func_depth,
            jsx_depth: self.jsx_depth,
            scope_depth: self.scopes.len(),
            prologue_at,
            expr_body,
        });
    }

    fn open_tracked_frame(&mut self, prologue_at: Option<u32>, expr_body: Option<(u32, u32)>) {
        self.open_frame(self.func_depth + 1, prologue_at, expr_body);
        self.saved_track.push((self.await_seen, self.exit_seen));
        self.await_seen = 0;
        self.exit_seen = 0;
    }

    fn close_tracked_frame(&mut self) {
        let (a, e) = self.saved_track.pop().unwrap();
        self.await_seen = a;
        self.exit_seen = e;
        self.emit_prologue("", "");
    }

    /// Mirror of JS `emitPrologue`: close the frame and write its prologue, each
    /// read on its own. `open` / `close` go around an expression body that needs
    /// none.
    fn emit_prologue(&mut self, open: &str, close: &str) {
        let Some(frame) = self.track.pop() else { return };
        let prologue: String = self.unreached(&frame).iter().map(|read| format!(" try {{ {read} }} catch {{}}")).collect();
        if let Some(at) = frame.prologue_at {
            if !prologue.is_empty() {
                self.ms.append_right(at, prologue);
            }
        } else if let Some((start, end)) = frame.expr_body {
            if prologue.is_empty() {
                self.ms.append_left(start, open.to_string());
                self.ms.append_left(end, close.to_string());
            } else {
                self.ms.append_left(start, format!("{{{prologue} return ("));
                self.ms.append_left(end, ") }".to_string());
            }
        }
    }
}

// ─── Statement walking ─────────────────────────────────────────────────────

impl<'a> P<'a> {
    fn walk_stmt(&mut self, stmt: &Statement<'a>) {
        self.walked_at = stmt.span().start;
        match stmt {
            Statement::ExpressionStatement(s) => {
                // (directives never appear in oxc's body — no 'use plain' check needed)
                self.walk_expr(&s.expression, false);
            }
            Statement::VariableDeclaration(decl) => self.walk_variable_declaration(decl, false),
            Statement::FunctionDeclaration(f) => {
                let name = f.id.as_ref().map(|id| id.name.to_string());
                if let Some(n) = &name {
                    self.declare_binding(n, Bind::Shadow);
                }
                self.walk_function_decl(f, name.as_deref());
            }
            Statement::ClassDeclaration(c) => {
                self.declare_class(c);
                self.walk_class(c);
            }
            Statement::ReturnStatement(r) => {
                if let Some(arg) = &r.argument {
                    self.walk_expr(arg, true);
                }
            }
            Statement::IfStatement(s) => {
                self.walk_expr(&s.test, true);
                self.cond_depth += 1;
                self.walk_stmt(&s.consequent);
                if let Some(alt) = &s.alternate {
                    self.walk_stmt(alt);
                }
                self.cond_depth -= 1;
                if self.cond_depth == 0 && !self.track.is_empty() && stmt_contains_return(stmt) {
                    self.exit_seen += 1;
                }
            }
            Statement::BlockStatement(b) => self.walk_body(&b.body),
            Statement::ForStatement(f) => {
                self.scopes.push(FxHashMap::default());
                if let Some(init) = &f.init {
                    match init {
                        ForStatementInit::VariableDeclaration(v) => {
                            self.walk_variable_declaration(v, true)
                        }
                        _ => {
                            if let Some(e) = init.as_expression() {
                                self.walk_expr(e, false);
                            }
                        }
                    }
                }
                if let Some(test) = &f.test {
                    self.walk_expr(test, true);
                }
                self.cond_depth += 1;
                if let Some(update) = &f.update {
                    self.walk_expr(update, false);
                }
                self.walk_stmt(&f.body);
                self.cond_depth -= 1;
                self.scopes.pop();
            }
            Statement::ForOfStatement(f) => {
                self.walk_for_in_of(&f.left, &f.right, &f.body, "of");
            }
            Statement::ForInStatement(f) => {
                self.walk_for_in_of(&f.left, &f.right, &f.body, "in");
            }
            Statement::WhileStatement(w) => {
                self.walk_expr(&w.test, true);
                self.cond_depth += 1;
                self.walk_stmt(&w.body);
                self.cond_depth -= 1;
            }
            Statement::DoWhileStatement(d) => {
                self.walk_expr(&d.test, true);
                self.cond_depth += 1;
                self.walk_stmt(&d.body);
                self.cond_depth -= 1;
            }
            Statement::SwitchStatement(sw) => {
                self.walk_expr(&sw.discriminant, true);
                self.cond_depth += 1;
                self.scopes.push(FxHashMap::default());
                self.enter_body(sw.cases.iter().flat_map(|c| c.consequent.iter()));
                for case in &sw.cases {
                    if let Some(test) = &case.test {
                        self.walk_expr(test, true);
                    }
                    for s in &case.consequent {
                        self.walk_stmt(s);
                    }
                }
                self.scopes.pop();
                self.cond_depth -= 1;
            }
            Statement::TryStatement(t) => {
                self.cond_depth += 1;
                self.walk_body(&t.block.body);
                if let Some(h) = &t.handler {
                    self.scopes.push(FxHashMap::default());
                    if let Some(param) = &h.param {
                        self.declare_pattern_as_shadow(&param.pattern);
                        self.walk_pattern_defaults(&param.pattern);
                    }
                    // (JS walkStmt(handler.body) gives the block its own scope)
                    self.walk_body(&h.body.body);
                    self.scopes.pop();
                }
                if let Some(f) = &t.finalizer {
                    self.walk_body(&f.body);
                }
                self.cond_depth -= 1;
            }
            Statement::ThrowStatement(t) => self.walk_expr(&t.argument, true),
            Statement::LabeledStatement(l) => self.walk_stmt(&l.body),
            Statement::ExportDeclaration(e) => {
                self.walk_declaration(&e.declaration);
            }
            Statement::ExportDefaultDeclaration(e) => match &e.declaration {
                ExportDefaultDeclarationKind::FunctionDeclaration(f) => {
                    let name = f.id.as_ref().map(|id| id.name.to_string());
                    if let Some(n) = &name {
                        self.declare_binding(n, Bind::Shadow);
                    }
                    self.walk_function_decl(f, name.as_deref());
                }
                ExportDefaultDeclarationKind::ClassDeclaration(c) => {
                    if let Some(id) = &c.id {
                        self.declare_binding(id.name.as_str(), Bind::Shadow);
                    }
                    self.walk_class(c);
                }
                _ => {
                    if let Some(expr) = e.declaration.as_expression() {
                        self.walk_expr(expr, true);
                    }
                }
            },
            Statement::TSExportAssignment(e) => self.walk_expr(&e.expression, true),
            _ => {}
        }
    }

    fn walk_declaration(&mut self, decl: &Declaration<'a>) {
        match decl {
            Declaration::VariableDeclaration(v) => self.walk_variable_declaration(v, false),
            Declaration::FunctionDeclaration(f) => {
                let name = f.id.as_ref().map(|id| id.name.to_string());
                if let Some(n) = &name {
                    self.declare_binding(n, Bind::Shadow);
                }
                self.walk_function_decl(f, name.as_deref());
            }
            Declaration::ClassDeclaration(c) => {
                self.declare_class(c);
                self.walk_class(c);
            }
            _ => {}
        }
    }

    fn walk_for_in_of(
        &mut self,
        left: &ForStatementLeft<'a>,
        right: &Expression<'a>,
        body: &Statement<'a>,
        _kind: &str,
    ) {
        self.scopes.push(FxHashMap::default());
        match left {
            ForStatementLeft::VariableDeclaration(v) => {
                for d in &v.declarations {
                    self.declare_pattern_as_shadow(&d.id);
                    self.walk_pattern_defaults(&d.id);
                }
            }
            other => {
                if let Some(t) = other.as_assignment_target() {
                    if let Some(id) = target_identifier(t) {
                        self.note_prop_write(id.name.as_str());
                        let warnable = matches!(
                            self.lookup(id.name.as_str()),
                            Some(Bind::State) | Some(Bind::Store) | Some(Bind::Derived)
                        );
                        if warnable {
                            let msg = format!(
                                "`for ({} of …)` writes plain state per iteration — not rewritten. Use a local loop variable and assign once.",
                                id.name
                            );
                            self.warn(id.span.start, &msg);
                        }
                    } else {
                        let mut names = Vec::new();
                        collect_assignment_target_names_ordered(t, &mut names);
                        for n in &names {
                            self.note_prop_write(n);
                        }
                        self.walk_target_reads(t);
                    }
                }
            }
        }
        self.walk_expr(right, true);
        self.cond_depth += 1;
        self.walk_stmt(body);
        self.cond_depth -= 1;
        self.scopes.pop();
    }

    /// Every part of a class (mirror of JS `walkClass`): decorators, the
    /// `extends` expression, and each element's decorators, computed key and
    /// value (methods, fields, `accessor` fields, abstract members, static blocks).
    fn walk_class(&mut self, cls: &Class<'a>) {
        self.walk_decorators(&cls.decorators);
        // A named class expression binds its own name inside itself (not in its
        // decorators). Mirror of JS `walkClass`.
        let own = if cls.r#type == ClassType::ClassExpression { cls.id.as_ref() } else { None };
        if let Some(id) = own {
            self.scopes.push(FxHashMap::default());
            self.declare_binding(id.name.as_str(), Bind::Shadow);
        }
        if let Some(h) = &cls.heritage {
            self.walk_expr(&h.expression, true);
        }
        for el in &cls.body.body {
            match el {
                ClassElement::StaticBlock(b) => {
                    let outer_vars = std::mem::take(&mut self.var_states);
                    self.find_var_states(&b.body, false);
                    self.walk_body(&b.body);
                    self.var_states = outer_vars;
                }
                ClassElement::MethodDefinition(m) => {
                    self.walk_decorators(&m.decorators);
                    if m.computed {
                        if let Some(key) = m.key.as_expression() {
                            self.walk_expr(key, true);
                        }
                    }
                    self.walk_function_decl(&m.value, None);
                }
                ClassElement::PropertyDefinition(p) => {
                    self.walk_decorators(&p.decorators);
                    if p.computed {
                        if let Some(key) = p.key.as_expression() {
                            self.walk_expr(key, true);
                        }
                    }
                    if let Some(value) = &p.value {
                        self.walk_expr(value, true);
                    }
                }
                ClassElement::AccessorProperty(p) => {
                    self.walk_decorators(&p.decorators);
                    if p.computed {
                        if let Some(key) = p.key.as_expression() {
                            self.walk_expr(key, true);
                        }
                    }
                    if let Some(value) = &p.value {
                        self.walk_expr(value, true);
                    }
                }
                ClassElement::TSIndexSignature(_) => {}
            }
        }
        if own.is_some() {
            self.scopes.pop();
        }
    }

    /// Mirror of JS `markerCall`: the marker call that a declarator is
    /// initialized with, and what it makes of the name.
    fn marker_call<'b>(&self, d: &'b VariableDeclarator<'a>) -> Option<MarkerCall<'b, 'a>> {
        let Expression::CallExpression(call) = unwrap_ts(d.init.as_ref()?) else {
            return None;
        };
        if !matches!(d.id, BindingPattern::BindingIdentifier(_)) {
            return None;
        }
        match &call.callee {
            Expression::Identifier(id) => {
                let role = self.is_marker(id.name.as_str())?;
                let kind = match role {
                    Marker::Derived => Bind::Derived,
                    Marker::State => match call.arguments.first().and_then(|a| a.as_expression()).map(unwrap_ts) {
                        Some(Expression::ObjectExpression(_) | Expression::ArrayExpression(_)) => Bind::Store,
                        _ => Bind::State,
                    },
                    _ => return None,
                };
                Some(MarkerCall { from: false, role, call, kind: Some(kind) })
            }
            Expression::StaticMemberExpression(m) => {
                let Expression::Identifier(obj) = &m.object else {
                    return None;
                };
                let role = self.is_marker(obj.name.as_str())?;
                match (m.property.name.as_str(), role) {
                    ("raw", Marker::State) => Some(MarkerCall { from: false, role, call, kind: Some(Bind::State) }),
                    ("from", Marker::State | Marker::Derived) => {
                        let one = call.arguments.len() == 1 && call.arguments[0].as_expression().is_some();
                        let kind = if role == Marker::State { Bind::State } else { Bind::Derived };
                        Some(MarkerCall { from: true, role, call, kind: one.then_some(kind) })
                    }
                    _ => None,
                }
            }
            _ => None,
        }
    }

    fn walk_variable_declaration(&mut self, stmt: &VariableDeclaration<'a>, in_for_head: bool) {
        let decls = &stmt.declarations;
        let mut all_markers = !decls.is_empty();
        let is_var = stmt.kind == VariableDeclarationKind::Var;
        let stays_var = is_var && decls.iter().any(|d| self.var_state(&d.id).is_some_and(|s| s.stays));
        let mut names = FxHashSet::default();
        for d in decls {
            collect_pattern_names(&d.id, &mut names);
        }
        self.note_used_above(stmt.span.start, &names);

        for d in decls {
            if let (Some(MarkerCall { from, role, call, kind }), BindingPattern::BindingIdentifier(id)) = (self.marker_call(d), &d.id) {
                match kind {
                    // `state.from(sig)` / `derived.from(sig)` — mirror of plain.ts.
                    Some(kind) if from => {
                        if let Some(arg) = call.arguments[0].as_expression() {
                            let a = arg.span();
                            self.ms.remove(call.span.start, a.start);
                            self.ms.remove(a.end, call.span.end);
                            self.walk_expr(arg, true);
                        }
                        self.declare_binding(id.name.as_str(), kind);
                        continue;
                    }
                    None => {
                        let name = if role == Marker::State { "state" } else { "derived" };
                        self.warn(call.span.start, &format!("{name}.from() takes exactly one signal argument."));
                    }
                    Some(kind) if role == Marker::State => {
                        self.used.state = true;
                        let callee = call.callee.span();
                        if matches!(kind, Bind::Store) {
                            // DEEP state: `signal(createStore(<literal>))`.
                            self.used.store = true;
                            let text = format!("{}({}", self.emit.state, self.emit.store);
                            self.ms.overwrite(callee.start, callee.end, text);
                            self.ms.append_left(call.span.end, ")".to_string());
                        } else {
                            let text = self.emit.state.clone();
                            self.ms.overwrite(callee.start, callee.end, text);
                        }
                        for arg in &call.arguments {
                            self.walk_argument(arg);
                        }
                        self.declare_binding(id.name.as_str(), kind);
                        continue;
                    }
                    Some(kind) => {
                        self.used.derived = true;
                        let callee = call.callee.span();
                        let text = self.emit.derived.clone();
                        self.ms.overwrite(callee.start, callee.end, text);
                        if let Some(arg) = call.arguments.first().and_then(|a| a.as_expression()) {
                            match unwrap_ts(arg) {
                                Expression::ArrowFunctionExpression(a) => self.walk_tracked_callback_arrow(a),
                                Expression::FunctionExpression(f) => self.walk_tracked_callback_fn(f),
                                _ => {
                                    let span = arg.span();
                                    self.open_frame(self.func_depth, None, Some((span.start, span.end)));
                                    self.walk_expr(arg, true);
                                    self.ms.append_left(span.start, "() => ".to_string());
                                    self.emit_prologue("(", ")");
                                }
                            }
                        }
                        self.declare_binding(id.name.as_str(), kind);
                        continue;
                    }
                }
            }

            all_markers = false;
            // `var n` beside `var n = state(0)` declares nothing new.
            if d.init.is_none() && is_var && self.var_state(&d.id).is_some() {
                continue;
            }

            // Body-level `const { a, b } = props` inside a component → live reads.
            let fn_info_props: Option<(String, bool)> = self
                .fn_stack
                .last()
                .map(|f| (f.props_var.clone().unwrap_or_default(), f.is_component));
            if let Some((props_var, is_component)) = fn_info_props {
                if is_component && !props_var.is_empty() && decls.len() == 1 {
                    if let (
                        BindingPattern::ObjectPattern(op),
                        Some(Expression::Identifier(init_id)),
                    ) = (&d.id, d.init.as_ref())
                    {
                        if init_id.name == props_var.as_str() {
                            let pattern = analyze_simple_props_pattern(self.src, op);
                            let above = match &pattern {
                                PropsPattern::Simple(shape) => {
                                    let mut locals = shape.entries.iter().map(|(_, local, _)| local).chain(shape.rest.iter());
                                    locals.find(|n| self.used_at(n).is_some())
                                }
                                PropsPattern::Complex => None,
                            };
                            let kept_reason = match above {
                                Some(n) => Some(kept_message(&format!("`{n}` is used above its declaration"), "Move the destructuring up")),
                                None => self.kept.get(&op.span.start).cloned(),
                            };
                            match pattern {
                                PropsPattern::Simple(_) if kept_reason.is_some() => {
                                    self.warn_props_kept(op.span.start, kept_reason.as_deref().unwrap_or_default());
                                }
                                PropsPattern::Simple(entries) => {
                                    let mut setup =
                                        self.declare_props_shape(&entries, &props_var, op, op.span.start, names.clone(), None);
                                    // A `for` head has room for the declaration alone.
                                    if in_for_head {
                                        setup.truncate(1);
                                    }
                                    let text = setup.join("; ");
                                    // Up to the declaration, so that the statement keeps its own `;` (mirror of JS).
                                    if text.is_empty() {
                                        self.ms.remove(stmt.span.start, d.span.end);
                                    } else {
                                        self.ms.overwrite(stmt.span.start, d.span.end, text);
                                    }
                                    continue;
                                }
                                PropsPattern::Complex => {
                                    self.warn(
                                        d.id.span().start,
                                        "complex props destructuring (rest / nested / computed) is not rewritten — it captures values ONCE and loses reactivity. Read properties off `props` directly.",
                                    );
                                }
                            }
                        }
                    }
                }
            }

            // Ordinary declaration: init is an expression, id shadows, and the
            // pattern's own defaults and computed keys are reads (mirror of JS).
            if let Some(init) = &d.init {
                self.walk_expr(init, true);
            }
            self.declare_pattern_as_shadow(&d.id);
            self.walk_pattern_defaults(&d.id);
        }

        // `let x = state(0)` → `const` — only when every declarator was a marker,
        // and never for a `var` that is read outside its block or stands twice.
        if all_markers && stmt.kind != VariableDeclarationKind::Const && !stays_var {
            let kind_len = match stmt.kind {
                VariableDeclarationKind::Var | VariableDeclarationKind::Let => 3,
                _ => 5,
            };
            self.ms.overwrite(
                stmt.span.start,
                stmt.span.start + kind_len,
                "const".to_string(),
            );
        }
    }
}

// ─── Expression walking ────────────────────────────────────────────────────

impl<'a> P<'a> {
    fn walk_argument(&mut self, arg: &Argument<'a>) {
        match arg {
            Argument::SpreadElement(s) => self.walk_expr(&s.argument, true),
            _ => {
                if let Some(e) = arg.as_expression() {
                    self.walk_expr(e, true);
                }
            }
        }
    }

    fn walk_expr(&mut self, node: &Expression<'a>, value_used: bool) {
        match node {
            Expression::Identifier(id) => {
                self.rewrite_read(id.name.as_str(), id.span.start, id.span.end);
            }
            Expression::BooleanLiteral(_)
            | Expression::NullLiteral(_)
            | Expression::NumericLiteral(_)
            | Expression::BigIntLiteral(_)
            | Expression::RegExpLiteral(_)
            | Expression::StringLiteral(_)
            | Expression::ThisExpression(_)
            | Expression::Super(_)
            | Expression::ImportMeta(_)
            | Expression::NewTarget(_) => {}
            Expression::ParenthesizedExpression(p) => self.walk_expr(&p.expression, value_used),
            Expression::TSAsExpression(x) => self.walk_expr(&x.expression, value_used),
            Expression::TSSatisfiesExpression(x) => self.walk_expr(&x.expression, value_used),
            Expression::TSNonNullExpression(x) => self.walk_expr(&x.expression, value_used),
            Expression::TSTypeAssertion(x) => self.walk_expr(&x.expression, value_used),
            Expression::TSInstantiationExpression(x) => self.walk_expr(&x.expression, value_used),
            Expression::ChainExpression(c) => match &c.expression {
                ChainElement::CallExpression(call) => self.handle_call(call, value_used),
                ChainElement::StaticMemberExpression(m) => self.walk_static_member(m),
                ChainElement::ComputedMemberExpression(m) => self.walk_computed_member(m),
                ChainElement::PrivateFieldExpression(m) => self.walk_expr(&m.object, true),
                ChainElement::TSNonNullExpression(x) => self.walk_expr(&x.expression, value_used),
            },
            Expression::TemplateLiteral(t) => {
                for e in &t.expressions {
                    self.walk_expr(e, true);
                }
            }
            Expression::TaggedTemplateExpression(t) => {
                self.walk_expr(&t.tag, true);
                for e in &t.quasi.expressions {
                    self.walk_expr(e, true);
                }
            }
            Expression::ArrayExpression(a) => {
                for el in &a.elements {
                    match el {
                        ArrayExpressionElement::SpreadElement(s) => {
                            self.walk_expr(&s.argument, true)
                        }
                        ArrayExpressionElement::Elision(_) => {}
                        _ => {
                            if let Some(e) = el.as_expression() {
                                self.walk_expr(e, true);
                            }
                        }
                    }
                }
            }
            Expression::ObjectExpression(o) => {
                for p in &o.properties {
                    match p {
                        ObjectPropertyKind::SpreadProperty(s) => {
                            self.walk_expr(&s.argument, true);
                        }
                        ObjectPropertyKind::ObjectProperty(prop) => {
                            if prop.computed {
                                if let Some(key) = prop.key.as_expression() {
                                    self.walk_expr(key, true);
                                }
                            }
                            // `{ x: signalOf(x) }` → `{ x }` (mirror of plain.ts).
                            if !prop.computed && !prop.shorthand {
                                if let (PropertyKey::StaticIdentifier(k), Expression::CallExpression(call)) =
                                    (&prop.key, &prop.value)
                                {
                                    let is_signal_of = matches!(&call.callee, Expression::Identifier(c)
                                        if self.is_marker(c.name.as_str()) == Some(Marker::SignalOf));
                                    let arg = if call.arguments.len() == 1 {
                                        call.arguments[0].as_expression().map(unwrap_ts)
                                    } else {
                                        None
                                    };
                                    if let (true, Some(Expression::Identifier(a))) = (is_signal_of, arg) {
                                        let ok = a.name == k.name
                                            && matches!(
                                                self.lookup(a.name.as_str()),
                                                Some(Bind::State | Bind::Store | Bind::Derived | Bind::ImportedState)
                                            );
                                        if ok {
                                            let name = k.name.to_string();
                                            self.ms.overwrite(prop.span.start, prop.span.end, name);
                                            continue;
                                        }
                                    }
                                }
                            }
                            if prop.shorthand {
                                // `{ count }` — appending `()` in place would be
                                // invalid: expand.
                                if let Expression::Identifier(id) = &prop.value {
                                    if let Some(read) = self.read_text(id.name.as_str(), id.span.start) {
                                        self.ms.append_left(id.span.end, format!(": {read}"));
                                    }
                                    continue;
                                }
                            }
                            match &prop.value {
                                Expression::FunctionExpression(f) => {
                                    self.walk_function_decl(f, None)
                                }
                                Expression::ArrowFunctionExpression(a) => self.walk_arrow(a),
                                other => self.walk_expr(other, true),
                            }
                        }
                    }
                }
            }
            Expression::ArrowFunctionExpression(a) => self.walk_arrow(a),
            Expression::FunctionExpression(f) => self.walk_function_decl(f, None),
            Expression::ClassExpression(c) => self.walk_class(c),
            Expression::CallExpression(call) => self.handle_call(call, value_used),
            Expression::NewExpression(n) => {
                self.walk_expr(&n.callee, true);
                for a in &n.arguments {
                    self.walk_argument(a);
                }
            }
            Expression::StaticMemberExpression(m) => self.walk_static_member(m),
            Expression::ComputedMemberExpression(m) => self.walk_computed_member(m),
            Expression::PrivateFieldExpression(m) => self.walk_expr(&m.object, true),
            Expression::AssignmentExpression(a) => self.rewrite_assignment(a, value_used),
            Expression::UpdateExpression(u) => self.rewrite_update(u, value_used),
            Expression::AwaitExpression(aw) => {
                self.walk_expr(&aw.argument, true);
                self.await_seen += 1;
            }
            Expression::UnaryExpression(u) => self.walk_expr(&u.argument, true),
            Expression::YieldExpression(y) => {
                if let Some(arg) = &y.argument {
                    self.walk_expr(arg, true);
                }
            }
            Expression::BinaryExpression(b) => {
                self.walk_expr(&b.left, true);
                self.walk_expr(&b.right, true);
            }
            Expression::LogicalExpression(l) => {
                self.walk_expr(&l.left, true);
                self.cond_depth += 1;
                self.walk_expr(&l.right, true);
                self.cond_depth -= 1;
            }
            Expression::ConditionalExpression(c) => {
                self.walk_expr(&c.test, true);
                self.cond_depth += 1;
                self.walk_expr(&c.consequent, true);
                self.walk_expr(&c.alternate, true);
                self.cond_depth -= 1;
            }
            Expression::SequenceExpression(s) => {
                let n = s.expressions.len();
                for (i, e) in s.expressions.iter().enumerate() {
                    self.walk_expr(e, value_used && i == n - 1);
                }
            }
            Expression::ImportExpression(imp) => {
                self.walk_expr(&imp.source, true);
                if let Some(options) = &imp.options {
                    self.walk_expr(options, true);
                }
            }
            // ESTree: a BinaryExpression whose left is the private name.
            Expression::PrivateInExpression(p) => self.walk_expr(&p.right, true),
            Expression::JSXElement(el) => self.walk_jsx_element(el),
            Expression::JSXFragment(f) => {
                self.jsx_depth += 1;
                for c in &f.children {
                    self.walk_jsx_child(c);
                }
                self.jsx_depth -= 1;
            }
            _ => {}
        }
    }

    fn walk_static_member(&mut self, m: &StaticMemberExpression<'a>) {
        let recorded = self.in_path || (!self.track.is_empty() && self.record_path(&m.object, Self::static_step(m)));
        self.walk_member(&m.object, None, recorded);
    }
    fn walk_computed_member(&mut self, m: &ComputedMemberExpression<'a>) {
        let recorded = self.in_path || (!self.track.is_empty() && self.record_path(&m.object, self.computed_step(m)));
        self.walk_member(&m.object, Some(&m.expression), recorded);
    }
    /// Mirror of JS `walkMember`. `recorded`: the path as a whole is, so its
    /// steps are not recorded on their own.
    fn walk_member(&mut self, object: &Expression<'a>, key: Option<&Expression<'a>>, recorded: bool) {
        let saved = std::mem::replace(&mut self.in_path, recorded);
        self.walk_expr(object, true);
        self.in_path = saved;
        if let Some(key) = key {
            self.walk_expr(key, true);
        }
    }

    fn handle_call(&mut self, call: &CallExpression<'a>, _value_used: bool) {
        if let Expression::Identifier(id) = &call.callee {
            match self.is_marker(id.name.as_str()) {
                Some(Marker::Effect) => {
                    self.used.effect = true;
                    if id.name != self.emit.effect.as_str() {
                        let text = self.emit.effect.clone();
                        self.ms.overwrite(id.span.start, id.span.end, text);
                    }
                    let arg0 = call
                        .arguments
                        .first()
                        .and_then(|a| a.as_expression())
                        .map(unwrap_ts);
                    match arg0 {
                        Some(Expression::ArrowFunctionExpression(a)) => {
                            self.walk_tracked_callback_arrow(a);
                        }
                        Some(Expression::FunctionExpression(f)) => {
                            self.walk_tracked_callback_fn(f);
                        }
                        _ => {
                            self.warn(call.span.start, "effect() expects a function callback.");
                            for a in &call.arguments {
                                self.walk_argument(a);
                            }
                        }
                    }
                    return;
                }
                Some(Marker::SignalOf) => {
                    // `signalOf(x)` → the marked bare signal reference (mirror of plain.ts).
                    let arg = if call.arguments.len() == 1 {
                        call.arguments[0].as_expression().map(unwrap_ts)
                    } else {
                        None
                    };
                    if let Some(Expression::Identifier(a)) = arg {
                        let ok = matches!(
                            self.lookup(a.name.as_str()),
                            Some(Bind::State | Bind::Store | Bind::Derived | Bind::ImportedState)
                        );
                        if ok {
                            let text = format!("{}{}", SIGNAL_OF_MARK, a.name);
                            self.ms.overwrite(call.span.start, call.span.end, text);
                            return;
                        }
                    }
                    self.warn(
                        call.span.start,
                        "signalOf() takes exactly one state/derived binding declared in plain code (`signalOf(count)`); this call is left as-is and will throw at runtime.",
                    );
                    for a in &call.arguments {
                        self.walk_argument(a);
                    }
                    return;
                }
                Some(role @ (Marker::State | Marker::Derived)) => {
                    let name = if role == Marker::State {
                        "state"
                    } else {
                        "derived"
                    };
                    let msg = format!(
                        "{name}() must initialize a variable declaration (`let x = {name}(…)`); this call is left as-is and will throw at runtime."
                    );
                    self.warn(call.span.start, &msg);
                    for a in &call.arguments {
                        self.walk_argument(a);
                    }
                    return;
                }
                None => {}
            }
        }
        self.walk_expr(&call.callee, true);
        for a in &call.arguments {
            self.walk_argument(a);
        }
    }

    fn walk_jsx_element(&mut self, el: &JSXElement<'a>) {
        self.jsx_depth += 1;
        self.walk_jsx_tag(el);
        self.walk_jsx_opening(&el.opening_element);
        for c in &el.children {
            self.walk_jsx_child(c);
        }
        self.jsx_depth -= 1;
    }

    /// Mirror of JS `walkJsxTag`.
    fn walk_jsx_tag(&mut self, el: &JSXElement<'a>) {
        let opening = &el.opening_element;
        let (root, root_end) = match &opening.name {
            JSXElementName::Identifier(id) if is_component_tag(id.name.as_str()) => (id.name.as_str(), id.span.end),
            JSXElementName::IdentifierReference(id) if is_component_tag(id.name.as_str()) => (id.name.as_str(), id.span.end),
            JSXElementName::MemberExpression(m) => {
                let mut object = &m.object;
                while let JSXMemberExpressionObject::MemberExpression(inner) = object {
                    object = &inner.object;
                }
                match object {
                    JSXMemberExpressionObject::IdentifierReference(id) => (id.name.as_str(), id.span.end),
                    _ => return,
                }
            }
            _ => return,
        };
        let Some(read) = self.read_text(root, opening.name.span().start) else { return };
        let name = opening.name.span();
        self.tag_used = true;
        self.ms.overwrite(name.start, name.end, self.tag_name.clone());
        if let Some(closing) = &el.closing_element {
            let sp = closing.name.span();
            self.ms.overwrite(sp.start, sp.end, self.tag_name.clone());
        }
        let type_end = opening.type_arguments.as_ref().map_or(name.end, |t| t.span.end);
        let at = opening.attributes.last().map_or(type_end, |a| a.span().end);
        let member = self.slice(root_end, name.end);
        self.ms.append_left(at, format!(" _tag={{{read}{member}}}"));
    }

    fn walk_jsx_opening(&mut self, opening: &JSXOpeningElement<'a>) {
        for attr in &opening.attributes {
            match attr {
                JSXAttributeItem::SpreadAttribute(s) => self.walk_expr(&s.argument, true),
                JSXAttributeItem::Attribute(a) => {
                    if let Some(value) = &a.value {
                        match value {
                            JSXAttributeValue::ExpressionContainer(c) => {
                                if let Some(e) = c.expression.as_expression() {
                                    self.walk_expr(e, true);
                                }
                            }
                            JSXAttributeValue::Element(el) => self.walk_jsx_element(el),
                            JSXAttributeValue::Fragment(f) => {
                                for c in &f.children {
                                    self.walk_jsx_child(c);
                                }
                            }
                            JSXAttributeValue::StringLiteral(_) => {}
                        }
                    }
                }
            }
        }
    }

    fn walk_jsx_child(&mut self, child: &JSXChild<'a>) {
        match child {
            JSXChild::ExpressionContainer(c) => {
                if let Some(e) = c.expression.as_expression() {
                    self.walk_expr(e, true);
                }
            }
            JSXChild::Element(el) => self.walk_jsx_element(el),
            JSXChild::Fragment(f) => {
                for c in &f.children {
                    self.walk_jsx_child(c);
                }
            }
            JSXChild::Spread(s) => self.walk_expr(&s.expression, true),
            JSXChild::Text(_) => {}
        }
    }
}

// ─── Writes ────────────────────────────────────────────────────────────────

fn compound_op(op: AssignmentOperator) -> Option<&'static str> {
    Some(match op {
        AssignmentOperator::Addition => "+",
        AssignmentOperator::Subtraction => "-",
        AssignmentOperator::Multiplication => "*",
        AssignmentOperator::Division => "/",
        AssignmentOperator::Remainder => "%",
        AssignmentOperator::Exponential => "**",
        AssignmentOperator::BitwiseAnd => "&",
        AssignmentOperator::BitwiseOR => "|",
        AssignmentOperator::BitwiseXOR => "^",
        AssignmentOperator::ShiftLeft => "<<",
        AssignmentOperator::ShiftRight => ">>",
        AssignmentOperator::ShiftRightZeroFill => ">>>",
        _ => return None,
    })
}

fn logical_assign_op(op: AssignmentOperator) -> Option<&'static str> {
    Some(match op {
        AssignmentOperator::LogicalAnd => "&&",
        AssignmentOperator::LogicalOr => "||",
        AssignmentOperator::LogicalNullish => "??",
        _ => return None,
    })
}

impl<'a> P<'a> {
    /// Mirror of JS `rewriteDestructuringAssignment`. Returns true when handled.
    fn rewrite_destructuring_assignment(&mut self, node: &AssignmentExpression<'a>) -> bool {
        let left = &node.left;
        let mut ordered: Vec<String> = Vec::new();
        collect_assignment_target_names_ordered(left, &mut ordered);
        let mut writes: Vec<(String, bool)> = Vec::new(); // (name, is_store)
        for n in &ordered {
            if matches!(self.lookup(n), Some(Bind::Shadow)) {
                self.note_prop_write(n);
            }
            match self.lookup(n) {
                Some(Bind::Prop { .. }) => {
                    self.note_prop_write(n);
                    self.walk_expr(&node.right, true);
                    return true;
                }
                Some(b @ (Bind::Derived | Bind::ImportedState)) => {
                    let why = match b {
                        Bind::Derived => "derived values are read-only",
                        _ => "ESM imports are read-only",
                    };
                    let msg = format!("destructuring assignment onto `{n}` is not possible — {why}.");
                    self.warn(left.span().start, &msg);
                    self.walk_expr(&node.right, true);
                    return true;
                }
                Some(Bind::State) => writes.push((n.clone(), false)),
                Some(Bind::Store) => writes.push((n.clone(), true)),
                _ => {}
            }
        }
        if writes.is_empty() {
            return false;
        }
        let seq = self.destructure_seq;
        self.destructure_seq += 1;
        let temps: Vec<(String, String)> = writes
            .iter()
            .enumerate()
            .map(|(i, (n, _))| (n.clone(), format!("__plainD{seq}_{i}")))
            .collect();
        let value = format!("__plainDv{seq}");

        let prev_override = self.read_override.take();
        let prev_depth = self.read_override_depth;
        self.read_override = Some(temps.clone());
        self.read_override_depth = self.func_depth;
        self.destructure_target(left, &temps);
        self.read_override = prev_override;
        self.read_override_depth = prev_depth;

        let mut sets: Vec<String> = Vec::new();
        for ((name, is_store), (_, tmp)) in writes.iter().zip(temps.iter()) {
            if *is_store {
                self.used.store = true;
                sets.push(format!("{name}.set({}({tmp}));", self.emit.store));
            } else {
                sets.push(format!("{name}.set({tmp});"));
            }
        }
        let seeds: Vec<String> = temps
            .iter()
            .map(|(n, t)| format!("{t} = {n}.peek()"))
            .collect();
        let span = left.span();
        self.ms.append_right(span.start, format!("(({value}) => {{ let {}; (", seeds.join(", ")));
        self.ms.overwrite(
            span.end,
            node.right.span().start,
            format!(" = {value}); {} return {value} }})(", sets.join(" ")),
        );
        self.walk_expr(&node.right, true);
        self.ms.append_left(node.span.end, ")".to_string());
        true
    }

    fn destructure_ident(&mut self, name: &str, start: u32, end: u32, shorthand: bool, temps: &[(String, String)]) {
        let tmp = temps.iter().find(|(n, _)| n == name).map(|(_, t)| t.clone());
        if let Some(tmp) = tmp {
            if self.lookup(name).is_some() {
                let text = if shorthand { format!("{name}: {tmp}") } else { tmp };
                self.ms.overwrite(start, end, text);
            }
        }
    }

    fn destructure_maybe_default(&mut self, t: &AssignmentTargetMaybeDefault<'a>, temps: &[(String, String)]) {
        match t {
            AssignmentTargetMaybeDefault::AssignmentTargetWithDefault(d) => {
                self.destructure_target(&d.binding, temps);
                self.walk_expr(&d.init, true);
            }
            _ => {
                if let Some(t) = t.as_assignment_target() {
                    self.destructure_target(t, temps);
                }
            }
        }
    }

    fn destructure_target(&mut self, t: &AssignmentTarget<'a>, temps: &[(String, String)]) {
        if let Some(id) = target_identifier(t) {
            self.destructure_ident(id.name.as_str(), id.span.start, id.span.end, false, temps);
            return;
        }
        match t {
            AssignmentTarget::AssignmentTargetIdentifier(_) => {}
            AssignmentTarget::ArrayAssignmentTarget(a) => {
                for el in a.elements.iter().flatten() {
                    self.destructure_maybe_default(el, temps);
                }
                if let Some(rest) = &a.rest {
                    self.destructure_target(&rest.target, temps);
                }
            }
            AssignmentTarget::ObjectAssignmentTarget(o) => {
                for p in &o.properties {
                    match p {
                        AssignmentTargetProperty::AssignmentTargetPropertyIdentifier(pi) => {
                            let b = &pi.binding;
                            self.destructure_ident(b.name.as_str(), b.span.start, b.span.end, true, temps);
                            if let Some(init) = &pi.init {
                                self.walk_expr(init, true);
                            }
                        }
                        AssignmentTargetProperty::AssignmentTargetPropertyProperty(pp) => {
                            if pp.computed {
                                if let Some(k) = pp.name.as_expression() {
                                    self.walk_expr(k, true);
                                }
                            }
                            self.destructure_maybe_default(&pp.binding, temps);
                        }
                    }
                }
                if let Some(rest) = &o.rest {
                    self.destructure_target(&rest.target, temps);
                }
            }
            AssignmentTarget::StaticMemberExpression(m) => self.walk_static_member(m),
            AssignmentTarget::ComputedMemberExpression(m) => self.walk_computed_member(m),
            AssignmentTarget::PrivateFieldExpression(m) => self.walk_expr(&m.object, true),
            AssignmentTarget::TSAsExpression(e) => self.walk_expr(&e.expression, true),
            AssignmentTarget::TSSatisfiesExpression(e) => self.walk_expr(&e.expression, true),
            AssignmentTarget::TSNonNullExpression(e) => self.walk_expr(&e.expression, true),
            AssignmentTarget::TSTypeAssertion(e) => self.walk_expr(&e.expression, true),
        }
    }

    fn rewrite_assignment(&mut self, node: &AssignmentExpression<'a>, value_used: bool) {
        let left = &node.left;

        // A write to a name — bare or wrapped (`(count as any) = 1`, `count! = 1`,
        // `(count) = 1`): the rewrite replaces everything from the assignment's
        // start (its wrappers and parentheses included) up to the value.
        if let Some(id) = target_identifier(left) {
            if matches!(self.lookup(id.name.as_str()), Some(Bind::Shadow)) {
                self.note_prop_write(id.name.as_str());
            }
            if let Some(target) = self.lookup(id.name.as_str()).cloned() {
                let name = id.name.to_string();
                match target {
                    Bind::Derived => {
                        let msg = format!(
                            "cannot assign to derived value `{name}` — derive it differently or make it state."
                        );
                        self.warn(id.span.start, &msg);
                        self.walk_expr(&node.right, true);
                        return;
                    }
                    Bind::ImportedState => {
                        let msg = format!(
                            "cannot assign to imported state `{name}` — ESM imports are read-only. Export a setter function from the owning module."
                        );
                        self.warn(id.span.start, &msg);
                        self.walk_expr(&node.right, true);
                        return;
                    }
                    Bind::Prop { .. } => {
                        self.note_prop_write(&name);
                        self.walk_expr(&node.right, true);
                        return;
                    }
                    Bind::Store => {
                        if node.operator == AssignmentOperator::Assign {
                            self.used.store = true;
                            let open = if value_used {
                                format!("({name}.set({}(", self.emit.store)
                            } else {
                                format!("{name}.set({}(", self.emit.store)
                            };
                            self.ms
                                .overwrite(node.span.start, node.right.span().start, open);
                            self.walk_expr(&node.right, true);
                            let close = if value_used {
                                format!(")), {name}())")
                            } else {
                                "))".to_string()
                            };
                            self.ms.append_left(node.span.end, close);
                            return;
                        }
                        let msg = format!(
                            "compound assignment on deep state `{name}` is not supported — assign a full value (`{name} = …`) or mutate a property (`{name}.key = …`)."
                        );
                        self.warn(id.span.start, &msg);
                        self.walk_expr(&node.right, true);
                        return;
                    }
                    Bind::State => {
                        let op = node.operator;
                        if op == AssignmentOperator::Assign {
                            let open = if value_used {
                                format!("({name}.set(")
                            } else {
                                format!("{name}.set(")
                            };
                            self.ms
                                .overwrite(node.span.start, node.right.span().start, open);
                            self.walk_expr(&node.right, true);
                            let close = if value_used {
                                format!("), {name}())")
                            } else {
                                ")".to_string()
                            };
                            self.ms.append_left(node.span.end, close);
                            return;
                        }
                        if let Some(bin) = compound_op(op) {
                            let open = if value_used {
                                format!("({name}.set({name}() {bin} (")
                            } else {
                                format!("{name}.set({name}() {bin} (")
                            };
                            self.ms
                                .overwrite(node.span.start, node.right.span().start, open);
                            self.walk_expr(&node.right, true);
                            let close = if value_used {
                                format!(")), {name}())")
                            } else {
                                "))".to_string()
                            };
                            self.ms.append_left(node.span.end, close);
                            return;
                        }
                        if let Some(logical) = logical_assign_op(op) {
                            let open = if value_used {
                                format!("({name}() {logical} ({name}.set(")
                            } else {
                                format!("{name}() {logical} {name}.set(")
                            };
                            self.ms
                                .overwrite(node.span.start, node.right.span().start, open);
                            self.walk_expr(&node.right, true);
                            let close = if value_used {
                                format!("), {name}()))")
                            } else {
                                ")".to_string()
                            };
                            self.ms.append_left(node.span.end, close);
                            return;
                        }
                        return;
                    }
                    Bind::Shadow => {}
                }
            }
        }

        // Destructuring assignment onto plain state → IIFE over temporaries
        // (mirror of plain.ts `rewriteDestructuringAssignment`).
        if matches!(
            left,
            AssignmentTarget::ObjectAssignmentTarget(_)
                | AssignmentTarget::ArrayAssignmentTarget(_)
        ) && node.operator == AssignmentOperator::Assign
            && self.rewrite_destructuring_assignment(node)
        {
            return;
        }

        // Member writes whose ROOT is plain state.
        let member: Option<MemberTarget<'_, 'a>> = match left {
            AssignmentTarget::StaticMemberExpression(m) => Some(MemberTarget {
                object: &m.object,
                computed_prop: None,
            }),
            AssignmentTarget::ComputedMemberExpression(m) => Some(MemberTarget {
                object: &m.object,
                computed_prop: Some(&m.expression),
            }),
            AssignmentTarget::PrivateFieldExpression(m) => Some(MemberTarget {
                object: &m.object,
                computed_prop: None,
            }),
            _ => None,
        };
        if let Some(mt) = member {
            let root_name = member_chain_root(mt.object);
            if let Some(root) = root_name {
                let kind = self.lookup(&root).cloned();
                match kind {
                    Some(Bind::State) | Some(Bind::Derived) => {
                        let msg = format!(
                            "mutating a property of plain state `{root}` does not notify subscribers — replace the value instead: `{root} = {{ …{root}, key: v }}`, or declare it with a literal object/array initializer to get DEEP state."
                        );
                        self.warn(left.span().start, &msg);
                    }
                    Some(Bind::ImportedState) => {
                        let msg = format!(
                            "mutating a property of imported state `{root}` notifies only if the owning module declared it DEEP (a literal object/array initializer). For shallow state, export a setter from the owning module."
                        );
                        self.warn(left.span().start, &msg);
                    }
                    _ => {}
                }
            }
            // The path it writes is not recorded as a read (mirror of JS).
            self.walk_member(mt.object, mt.computed_prop, false);
            self.walk_expr(&node.right, true);
            return;
        }

        // Everything else: walk both sides (TS-wrapped targets included); a
        // pattern writing no plain state walks its own reads (JS walkParamDefaults).
        match left {
            AssignmentTarget::ArrayAssignmentTarget(_) | AssignmentTarget::ObjectAssignmentTarget(_) => {
                self.walk_target_reads(left)
            }
            _ => self.walk_assignment_target_as_expr(left),
        }
        self.walk_expr(&node.right, true);
    }

    /// Mirrors JS `walkExpr(left, false)` for exotic assignment targets.
    fn walk_assignment_target_as_expr(&mut self, target: &AssignmentTarget<'a>) {
        match target {
            AssignmentTarget::TSAsExpression(x) => self.walk_expr(&x.expression, false),
            AssignmentTarget::TSSatisfiesExpression(x) => self.walk_expr(&x.expression, false),
            AssignmentTarget::TSNonNullExpression(x) => self.walk_expr(&x.expression, false),
            AssignmentTarget::TSTypeAssertion(x) => self.walk_expr(&x.expression, false),
            _ => {}
        }
    }

    fn rewrite_update(&mut self, node: &UpdateExpression<'a>, value_used: bool) {
        let arg = &node.argument;
        if let Some(id) = simple_target_identifier(arg) {
            let target = self.lookup(id.name.as_str()).cloned();
            if matches!(target, Some(Bind::Shadow)) {
                self.note_prop_write(id.name.as_str());
            }
            match target {
                Some(Bind::State) => {
                    let name = id.name.to_string();
                    let bin = if node.operator == UpdateOperator::Increment {
                        "+"
                    } else {
                        "-"
                    };
                    let text = if !value_used {
                        format!("{name}.set({name}() {bin} 1)")
                    } else if node.prefix {
                        format!("({name}.set({name}() {bin} 1), {name}())")
                    } else {
                        // Postfix value is the OLD value — evaluate once via an IIFE.
                        format!("((__v) => ({name}.set(__v {bin} 1), __v))({name}())")
                    };
                    self.ms.overwrite(node.span.start, node.span.end, text);
                    return;
                }
                Some(Bind::Prop { .. }) => {
                    let name = id.name.to_string();
                    self.note_prop_write(&name);
                    return;
                }
                Some(Bind::Derived)
                | Some(Bind::ImportedState)
                | Some(Bind::Store) => {
                    let msg = if matches!(target, Some(Bind::Store)) {
                        let op = if node.operator == UpdateOperator::Increment {
                            "++"
                        } else {
                            "--"
                        };
                        format!(
                            "cannot apply `{op}` to deep state `{}` — mutate a property or assign a full value.",
                            id.name
                        )
                    } else {
                        format!("cannot update `{}` — it is not writable state.", id.name)
                    };
                    self.warn(id.span.start, &msg);
                    return;
                }
                _ => return,
            }
        }
        // Member update targets.
        let member: Option<MemberTarget<'_, 'a>> = match arg {
            SimpleAssignmentTarget::StaticMemberExpression(m) => Some(MemberTarget {
                object: &m.object,
                computed_prop: None,
            }),
            SimpleAssignmentTarget::ComputedMemberExpression(m) => Some(MemberTarget {
                object: &m.object,
                computed_prop: Some(&m.expression),
            }),
            SimpleAssignmentTarget::PrivateFieldExpression(m) => Some(MemberTarget {
                object: &m.object,
                computed_prop: None,
            }),
            _ => None,
        };
        if let Some(mt) = member {
            if let Some(root) = member_chain_root(mt.object) {
                let kind = self.lookup(&root).cloned();
                match kind {
                    Some(Bind::State) => {
                        let msg = format!(
                            "mutating a property of plain state `{root}` does not notify subscribers — replace the value instead."
                        );
                        self.warn(arg.span().start, &msg);
                    }
                    Some(Bind::ImportedState) => {
                        let msg = format!(
                            "mutating a property of imported state `{root}` notifies only if the owning module declared it DEEP (a literal object/array initializer)."
                        );
                        self.warn(arg.span().start, &msg);
                    }
                    _ => {}
                }
            }
            self.walk_member(mt.object, mt.computed_prop, false);
            return;
        }
        // TS-wrapped targets: JS `walkExpr(arg, valueUsed)` unwraps + rewrites.
        match arg {
            SimpleAssignmentTarget::TSAsExpression(x) => self.walk_expr(&x.expression, value_used),
            SimpleAssignmentTarget::TSSatisfiesExpression(x) => {
                self.walk_expr(&x.expression, value_used)
            }
            SimpleAssignmentTarget::TSNonNullExpression(x) => {
                self.walk_expr(&x.expression, value_used)
            }
            SimpleAssignmentTarget::TSTypeAssertion(x) => self.walk_expr(&x.expression, value_used),
            _ => {}
        }
    }
}

struct MemberTarget<'b, 'a> {
    object: &'b Expression<'a>,
    computed_prop: Option<&'b Expression<'a>>,
}

/// The IDENTIFIER at the root of a member-expression chain, if any.
fn member_chain_root(mut e: &Expression) -> Option<String> {
    loop {
        match e {
            Expression::StaticMemberExpression(m) => e = &m.object,
            Expression::ComputedMemberExpression(m) => e = &m.object,
            Expression::PrivateFieldExpression(m) => e = &m.object,
            Expression::Identifier(id) => return Some(id.name.to_string()),
            _ => return None,
        }
    }
}

/// Source-order collection of assignment-target names (JS Set order parity).
fn collect_assignment_target_names_ordered(target: &AssignmentTarget, into: &mut Vec<String>) {
    let mut set = FxHashSet::default();
    collect_assignment_target_names(target, &mut set);
    // The JS collectPatternNames walks the ESTree pattern in source order and
    // Set preserves first-insertion order. Mirror by re-walking in order.
    fn push(into: &mut Vec<String>, name: &str) {
        if !into.iter().any(|x| x == name) {
            into.push(name.to_string());
        }
    }
    fn from_maybe_default(t: &AssignmentTargetMaybeDefault, into: &mut Vec<String>) {
        match t {
            AssignmentTargetMaybeDefault::AssignmentTargetWithDefault(d) => {
                walk_t(&d.binding, into)
            }
            _ => {
                if let Some(t) = t.as_assignment_target() {
                    walk_t(t, into)
                }
            }
        }
    }
    fn walk_t(t: &AssignmentTarget, into: &mut Vec<String>) {
        match t {
            AssignmentTarget::AssignmentTargetIdentifier(id) => push(into, id.name.as_str()),
            AssignmentTarget::ObjectAssignmentTarget(o) => {
                for p in &o.properties {
                    match p {
                        AssignmentTargetProperty::AssignmentTargetPropertyIdentifier(pi) => {
                            push(into, pi.binding.name.as_str())
                        }
                        AssignmentTargetProperty::AssignmentTargetPropertyProperty(pp) => {
                            from_maybe_default(&pp.binding, into)
                        }
                    }
                }
                if let Some(rest) = &o.rest {
                    walk_t(&rest.target, into);
                }
            }
            AssignmentTarget::ArrayAssignmentTarget(a) => {
                for el in a.elements.iter().flatten() {
                    from_maybe_default(el, into);
                }
                if let Some(rest) = &a.rest {
                    walk_t(&rest.target, into);
                }
            }
            _ => {
                if let Some(id) = target_identifier(t) {
                    push(into, id.name.as_str());
                }
            }
        }
    }
    walk_t(target, into);
    let _ = set;
}

// ─── Entry ─────────────────────────────────────────────────────────────────

/// The Plain Mode pre-pass, native. Returns `None` (JS `null`) when the
/// module is not in the dialect — byte-untouched. Mirrors `transformPlain`.
#[napi(catch_unwind)]
pub fn transform_plain(
    code: String,
    filename: String,
    known_signals: Option<Vec<String>>,
) -> Option<PlainResult> {
    // A props pattern found unsafe to replace by `props.x` is kept as written;
    // the pass runs again with every such pattern known (mirror of JS
    // `transformPlain`). Each rerun adds a pattern, so this ends.
    let mut kept: FxHashMap<u32, String> = FxHashMap::default();
    loop {
        let (out, found) = plain_pass(&code, &filename, known_signals.as_deref(), &kept);
        if out.is_none() || found.is_empty() {
            return out;
        }
        for (owner, reason) in found {
            kept.entry(owner).or_insert(reason);
        }
    }
}

fn plain_pass(
    code: &str,
    filename: &str,
    known_signals: Option<&[String]>,
    kept: &FxHashMap<u32, String>,
) -> (Option<PlainResult>, FxHashMap<u32, String>) {
    if !detect_plain(code) {
        return (None, FxHashMap::default());
    }

    // Mirror the JS pre-pass's `getLang` EXACTLY (never `SourceType::from_path`,
    // whose fallback for an unrecognised name — a `?v=` query, `.pyreon` — is
    // plain JavaScript): a `.ts`/`.mts`/`.cts` module parses WITHOUT JSX, so
    // `<T>(x: T) => x` and `<number>x` are a generic arrow and a type assertion
    // rather than a parse error. With JSX forced on, the parse failed and `None`
    // was returned — a VERDICT ("not a plain module"), so the file shipped
    // un-rewritten and its `state()` calls reached the runtime.
    let source_type = plain_source_type(filename);
    let allocator = Allocator::default();
    let ret = Parser::new(&allocator, code, source_type).parse();
    if ret.fatal_error {
        return (None, FxHashMap::default()); // downstream transform reports the parse error
    }
    let program = &ret.program;

    // ── Module-level scan: directive, marker imports, reactivity import ──
    let mut has_directive = false;
    let mut markers: FxHashMap<String, Marker> = FxHashMap::default();
    let mut strip_ranges: Vec<(u32, u32)> = Vec::new();
    let mut reactivity_import: Option<(u32, u32, Option<u32>)> = None; // (start, end, last spec end)
    let mut reactivity_imported: FxHashSet<String> = FxHashSet::default();

    for d in &program.directives {
        if d.directive == "use plain" {
            has_directive = true;
            strip_ranges.push((d.span.start, d.span.end));
        }
    }
    for stmt in &program.body {
        let Statement::ImportDeclaration(imp) = stmt else {
            continue;
        };
        let source = crate::js_text(imp.source.value);
        let source = source.as_ref();
        if source == PLAIN_SOURCE {
            if let Some(specs) = &imp.specifiers {
                for spec in specs {
                    let ImportDeclarationSpecifier::ImportSpecifier(s) = spec else {
                        continue;
                    };
                    let imported = s.imported.name();
                    let role = match imported.as_str() {
                        "state" => Some(Marker::State),
                        "derived" => Some(Marker::Derived),
                        "effect" => Some(Marker::Effect),
                        "signalOf" => Some(Marker::SignalOf),
                        _ => None,
                    };
                    if let Some(role) = role {
                        markers.insert(s.local.name.to_string(), role);
                    }
                }
            }
            strip_ranges.push((imp.span.start, imp.span.end));
        } else if source == REACTIVITY_SOURCE && imp.import_kind != ImportOrExportKind::Type {
            let mut last_spec_end: Option<u32> = None;
            if let Some(specs) = &imp.specifiers {
                for spec in specs {
                    last_spec_end = Some(spec.span().end);
                    if let ImportDeclarationSpecifier::ImportSpecifier(s) = spec {
                        if s.import_kind != ImportOrExportKind::Type {
                            reactivity_imported.insert(s.imported.name().to_string());
                        }
                    }
                }
            }
            reactivity_import = Some((imp.span.start, imp.span.end, last_spec_end));
        }
    }

    if !has_directive && markers.is_empty() {
        return (None, FxHashMap::default());
    }

    // ── Emit-name selection ──
    let mut module_scope_names: FxHashSet<String> = FxHashSet::default();
    for stmt in &program.body {
        collect_declared_names(stmt, &mut module_scope_names);
    }
    // A binding of the app with the same name, in any scope, forces an alias: the
    // call `signal('green')` in `const signal = signal('green')` is that binding.
    // `is_maker`: the file's import of the name is the function itself, or is stripped.
    let named = |name: &str, alias: &str, is_maker: bool| -> String {
        let taken = (module_scope_names.contains(name) && !is_maker) || declares_name_deep_in(&program.body, name);
        if taken { alias.to_string() } else { name.to_string() }
    };
    let emit = Emit {
        state: named("signal", "__plainSignal", reactivity_imported.contains("signal")),
        derived: named("computed", "__plainComputed", reactivity_imported.contains("computed")),
        // `effect` imported from the plain source is stripped, freeing the name.
        effect: named(
            "effect",
            "__plainEffect",
            markers.contains_key("effect") || reactivity_imported.contains("effect"),
        ),
        store: named("createStore", "__plainStore", reactivity_imported.contains("createStore")),
    };

    let mut root_scope: FxHashMap<String, Bind> = FxHashMap::default();
    for name in known_signals.unwrap_or_default() {
        root_scope.insert(name.clone(), Bind::ImportedState);
    }

    let mut p = P {
        src: code,
        ms: Magic::default(),
        warnings: Vec::new(),
        scopes: vec![root_scope],
        ahead: FxHashMap::default(),
        var_states: FxHashMap::default(),
        walked_at: 0,
        used_above: FxHashMap::default(),
        markers,
        emit,
        used: Used::default(),
        track: Vec::new(),
        func_depth: 0,
        cond_depth: 0,
        await_seen: 0,
        exit_seen: 0,
        jsx_depth: 0,
        in_path: false,
        default_tracks: Vec::new(),
        fn_stack: Vec::new(),
        saved_track: Vec::new(),
        read_override: None,
        read_override_depth: -1,
        rewrites: 0,
        rendered_bytes: 0,
        destructure_seq: 0,
        split_props_used: false,
        split_props_name: if module_scope_names.contains("__plainSplitProps") {
            "__plainSplitProps$".to_string()
        } else {
            "__plainSplitProps".to_string()
        },
        tag_used: false,
        tag_name: if module_scope_names.contains("__plainTag") {
            "__plainTag$".to_string()
        } else {
            "__plainTag".to_string()
        },
        kept: kept.clone(),
        found: FxHashMap::default(),
        default_sink: None,
        default_prefix: String::new(),
        default_count: 0,
        lazy: 0,
        rest_owners: FxHashMap::default(),
        later_params_of: FxHashSet::default(),
    };

    // ── Run ──
    p.find_var_states(&program.body, false);
    p.enter_body(program.body.iter());
    for stmt in &program.body {
        p.walk_stmt(stmt);
    }

    // Strip the directive + marker imports — CONTENT only.
    for (start, end) in &strip_ranges {
        p.ms.remove(*start, *end);
    }

    // Inject the reactivity imports the rewrites need.
    let mut needed: Vec<String> = Vec::new();
    if p.used.state && !(p.emit.state == "signal" && reactivity_imported.contains("signal")) {
        needed.push(if p.emit.state == "signal" {
            "signal".to_string()
        } else {
            format!("signal as {}", p.emit.state)
        });
    }
    if p.used.derived && !(p.emit.derived == "computed" && reactivity_imported.contains("computed"))
    {
        needed.push(if p.emit.derived == "computed" {
            "computed".to_string()
        } else {
            format!("computed as {}", p.emit.derived)
        });
    }
    if p.used.effect && !(p.emit.effect == "effect" && reactivity_imported.contains("effect")) {
        needed.push(if p.emit.effect == "effect" {
            "effect".to_string()
        } else {
            format!("effect as {}", p.emit.effect)
        });
    }
    if p.used.store
        && !(p.emit.store == "createStore" && reactivity_imported.contains("createStore"))
    {
        needed.push(if p.emit.store == "createStore" {
            "createStore".to_string()
        } else {
            format!("createStore as {}", p.emit.store)
        });
    }
    let mut from_core: Vec<String> = Vec::new();
    if p.split_props_used {
        from_core.push(format!("splitProps as {}", p.split_props_name));
    }
    if p.tag_used {
        from_core.push(format!("_tag as {}", p.tag_name));
    }
    if !from_core.is_empty() {
        let core_import = format!("import {{ {} }} from '@pyreon/core'; ", from_core.join(", "));
        let at = match strip_ranges.first() {
            Some((start, _)) => *start,
            None => program.body.first().map(|s| s.span().start).unwrap_or(0),
        };
        p.ms.append_left(at, core_import);
    }
    if !needed.is_empty() {
        let import_text = format!(
            "import {{ {} }} from '{REACTIVITY_SOURCE}'",
            needed.join(", ")
        );
        if let Some((_, _, Some(last_end))) = reactivity_import {
            p.ms.append_left(last_end, format!(", {}", needed.join(", ")));
        } else if let Some((start, _)) = strip_ranges.first() {
            // Reuse a stripped slot — keeps the line count identical.
            p.ms.append_left(*start, import_text);
        } else {
            let at = program.body.first().map(|s| s.span().start).unwrap_or(0);
            p.ms.append_left(at, format!("{import_text}\n"));
        }
    }

    let warnings = std::mem::take(&mut p.warnings);
    let rendered_bytes = p.rendered_bytes;
    let found = std::mem::take(&mut p.found);
    let (out, map_mappings) = p.ms.build(code);
    (
        Some(PlainResult {
            code: out,
            warnings,
            map_mappings,
            rendered_bytes,
        }),
        found,
    )
}

/// `.ts` / `.mts` / `.cts` — TypeScript with angle-bracket syntax reserved for
/// generics and type assertions, never JSX. Everything else keeps JSX on, as
/// the JS pre-pass does.
fn ts_only_extension(filename: &str) -> bool {
    filename.ends_with(".ts") || filename.ends_with(".mts") || filename.ends_with(".cts")
}

/// The parser dialect for a filename — mirrors `getLang` in `src/plain.ts`
/// case-for-case (`.tsx` → tsx; `.ts`/`.mts`/`.cts` → ts; `.jsx`/`.pyreon` →
/// jsx; `.js`/`.mjs`/`.cjs` → js; anything else → tsx).
fn plain_source_type(filename: &str) -> SourceType {
    if filename.ends_with(".tsx") {
        SourceType::tsx()
    } else if ts_only_extension(filename) {
        SourceType::ts()
    } else if filename.ends_with(".jsx") || filename.ends_with(".pyreon") {
        SourceType::jsx()
    } else if filename.ends_with(".js") || filename.ends_with(".mjs") || filename.ends_with(".cjs") {
        SourceType::mjs()
    } else {
        SourceType::tsx()
    }
}
