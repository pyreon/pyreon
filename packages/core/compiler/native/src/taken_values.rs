//! When a plain value in the JSX is read, for an element that is built where it is
//! mounted: finds the counters, which are taken where the JSX stands. Mirrors
//! `taken-values.ts`, where the rule is explained.

use std::collections::{BTreeSet, HashMap, HashSet};

use oxc_ast::ast::*;
use oxc_ast_visit::{walk, Visit};
use oxc_span::{GetSpan, Span};
use oxc_syntax::scope::ScopeFlags;

use crate::read_once::{has, CHANGES, RUNS_AT_ONCE};
use crate::{is_dynamic, jsx_expr_as_expression, prepare_plain_calls, unwrap_type_layers, Ctx};

/// How a value gets to an element that is read when it is built. `None`: it is read
/// there. Empty: it is taken where the JSX stands. Names: only these variables are.
pub(crate) type TakeAs = Option<Vec<String>>;

/// The part of the source that a value is made of.
#[derive(Clone, Copy)]
pub(crate) enum Part<'b, 'a> {
    Expr(&'b Expression<'a>),
    Element(&'b JSXElement<'a>),
}

/// Methods of an array that do not change it, and keep nothing of it.
const READS: [&str; 25] = [
    "at", "concat", "every", "filter", "find", "findIndex", "findLast", "findLastIndex", "flat", "flatMap",
    "forEach", "includes", "indexOf", "join", "lastIndexOf", "map", "reduce", "reduceRight", "slice", "some",
    "toReversed", "toSorted", "toSpliced", "toString", "with",
];

#[derive(Clone, Copy, PartialEq)]
struct Scope {
    /// 0 is the program.
    id: usize,
    span: Span,
}

struct Change {
    at: u32,
    scope: Scope,
    is_part: bool,
}

struct Binding {
    scope: Scope,
    at: u32,
    is_made: bool,
    is_imported: bool,
    /// It holds a text, a number or an element that is written there.
    is_fixed: bool,
    /// Where `signal` stands in `const unit = signal('kg')`.
    signal: Option<u32>,
    changes: Vec<Change>,
    is_shared: bool,
}

struct Round {
    span: Span,
    is_loop: bool,
    /// It runs once for each item: a loop, or the callback of `.map()`.
    repeats: bool,
}

pub(crate) struct TakenValues {
    bindings: HashMap<String, Vec<Binding>>,
    rounds: Vec<Round>,
    exported: HashSet<String>,
    /// `import { signal } from '@pyreon/reactivity'`
    is_pyreons: bool,
}

/// Of `form.user?.name`: the variable `form`, and 2 for how deep it goes.
fn root_of<'a>(e: &'a Expression<'a>) -> (Option<&'a IdentifierReference<'a>>, usize) {
    match unwrap_type_layers(e) {
        Expression::Identifier(id) => (Some(&**id), 0),
        Expression::StaticMemberExpression(m) => deeper(&m.object),
        Expression::ComputedMemberExpression(m) => deeper(&m.object),
        Expression::PrivateFieldExpression(m) => deeper(&m.object),
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::StaticMemberExpression(m) => deeper(&m.object),
            ChainElement::ComputedMemberExpression(m) => deeper(&m.object),
            ChainElement::PrivateFieldExpression(m) => deeper(&m.object),
            ChainElement::TSNonNullExpression(e) => root_of(&e.expression),
            ChainElement::CallExpression(_) => (None, 0),
        },
        _ => (None, 0),
    }
}

fn deeper<'a>(object: &'a Expression<'a>) -> (Option<&'a IdentifierReference<'a>>, usize) {
    let (root, depth) = root_of(object);
    (root, depth + 1)
}

fn root_of_target<'a>(
    target: &'a SimpleAssignmentTarget<'a>,
) -> (Option<&'a IdentifierReference<'a>>, usize) {
    match target {
        SimpleAssignmentTarget::AssignmentTargetIdentifier(id) => (Some(&**id), 0),
        SimpleAssignmentTarget::StaticMemberExpression(m) => deeper(&m.object),
        SimpleAssignmentTarget::ComputedMemberExpression(m) => deeper(&m.object),
        SimpleAssignmentTarget::PrivateFieldExpression(m) => deeper(&m.object),
        SimpleAssignmentTarget::TSAsExpression(e) => root_of(&e.expression),
        SimpleAssignmentTarget::TSSatisfiesExpression(e) => root_of(&e.expression),
        SimpleAssignmentTarget::TSNonNullExpression(e) => root_of(&e.expression),
        SimpleAssignmentTarget::TSTypeAssertion(e) => root_of(&e.expression),
    }
}

pub(crate) fn pattern_names(p: &BindingPattern, out: &mut Vec<String>) {
    match p {
        BindingPattern::BindingIdentifier(id) => out.push(id.name.to_string()),
        BindingPattern::ObjectPattern(o) => {
            for prop in &o.properties {
                pattern_names(&prop.value, out);
            }
            if let Some(rest) = &o.rest {
                pattern_names(&rest.argument, out);
            }
        }
        BindingPattern::ArrayPattern(a) => {
            for el in a.elements.iter().flatten() {
                pattern_names(el, out);
            }
            if let Some(rest) = &a.rest {
                pattern_names(&rest.argument, out);
            }
        }
        BindingPattern::AssignmentPattern(a) => pattern_names(&a.left, out),
    }
}

fn is_written_there(init: Option<&Expression>) -> bool {
    match init.map(unwrap_type_layers) {
        Some(Expression::ArrayExpression(_)) => true,
        Some(Expression::ObjectExpression(o)) => o.properties.iter().all(|p| match p {
            ObjectPropertyKind::ObjectProperty(p) => p.kind == PropertyKind::Init,
            ObjectPropertyKind::SpreadProperty(_) => true,
        }),
        _ => false,
    }
}

fn is_fixed_there(init: Option<&Expression>) -> bool {
    matches!(
        init.map(unwrap_type_layers),
        Some(
            Expression::StringLiteral(_)
                | Expression::NumericLiteral(_)
                | Expression::BooleanLiteral(_)
                | Expression::NullLiteral(_)
                | Expression::BigIntLiteral(_)
                | Expression::RegExpLiteral(_)
                | Expression::JSXElement(_)
        )
    )
}

fn signal_of(init: Option<&Expression>) -> Option<u32> {
    match init.map(unwrap_type_layers) {
        Some(Expression::CallExpression(call)) => match &call.callee {
            Expression::Identifier(id) if id.name == "signal" => Some(id.span.start),
            _ => None,
        },
        _ => None,
    }
}

/// The method a call names, and what it is a method of.
pub(crate) fn method_of<'a>(callee: &'a Expression<'a>) -> Option<(&'a str, &'a Expression<'a>)> {
    match unwrap_type_layers(callee) {
        Expression::StaticMemberExpression(m) => Some((m.property.name.as_str(), &m.object)),
        Expression::PrivateFieldExpression(m) => Some((m.field.name.as_str(), &m.object)),
        Expression::ComputedMemberExpression(m) => Some(("", &m.object)),
        Expression::ChainExpression(c) => match &c.expression {
            ChainElement::StaticMemberExpression(m) => Some((m.property.name.as_str(), &m.object)),
            ChainElement::PrivateFieldExpression(m) => Some((m.field.name.as_str(), &m.object)),
            ChainElement::ComputedMemberExpression(m) => Some(("", &m.object)),
            ChainElement::TSNonNullExpression(e) => method_of(&e.expression),
            ChainElement::CallExpression(_) => None,
        },
        _ => None,
    }
}

// ── The variables of the file ────────────────────────────────────────────────

/// Two walks with the same places: the first declares, the second notes the changes.
struct Walker {
    out: TakenValues,
    declares: bool,
    next: usize,
    function: Scope,
    block: Scope,
    in_jsx: bool,
    /// The expression that is visited next is only looked at.
    is_seen: bool,
    /// The starts of the callbacks that run once for each item.
    callbacks: HashSet<u32>,
}

impl TakenValues {
    pub(crate) fn new(program: &Program) -> Self {
        let top = Scope { id: 0, span: program.span };
        let out = TakenValues { bindings: HashMap::new(), rounds: Vec::new(), exported: HashSet::new(), is_pyreons: false };
        let mut walker = Walker {
            out,
            declares: true,
            next: 0,
            function: top,
            block: top,
            in_jsx: false,
            is_seen: false,
            callbacks: HashSet::new(),
        };
        walker.visit_program(program);
        walker.declares = false;
        walker.visit_program(program);
        walker.out
    }

    fn find(&self, name: &str, position: u32) -> Option<usize> {
        let mut found: Option<(usize, u32)> = None;
        for (i, b) in self.bindings.get(name)?.iter().enumerate() {
            let size = b.scope.span.size();
            // The span of the program can start after a comment.
            if (b.scope.id == 0 || has(&b.scope.span, position)) && found.is_none_or(|(_, least)| size < least) {
                found = Some((i, size));
            }
        }
        found.map(|(i, _)| i)
    }
    fn resolve(&self, name: &str, position: u32) -> Option<&Binding> {
        self.find(name, position).map(|i| &self.bindings[name][i])
    }
    /// Is it a variable of this file, and not an import?
    pub(crate) fn is_own(&self, name: &str, position: u32) -> bool {
        self.resolve(name, position).is_some_and(|b| !b.is_imported)
    }
    /// Is it a variable that always holds a signal which this file makes? Mirrors `isSignal`.
    pub(crate) fn is_signal(&self, name: &str, position: u32) -> bool {
        let Some(b) = self.resolve(name, position) else { return false };
        let Some(signal) = b.signal.filter(|_| !b.is_shared && b.changes.is_empty()) else { return false };
        self.is_pyreons && self.resolve("signal", signal).is_some_and(|s| s.is_imported)
    }
    /// Can somebody else change a variable in `call`, or a function that does not contain it?
    /// Mirrors `isChangedElsewhere`.
    pub(crate) fn is_changed_elsewhere(&self, call: &CallExpression) -> bool {
        struct Finder<'v> {
            values: &'v TakenValues,
            found: bool,
        }
        impl<'a> Visit<'a> for Finder<'_> {
            fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
                let Some(b) = self.values.resolve(&it.name, it.span.start) else { return };
                let is_elsewhere = |c: &Change| c.scope.id != 0 && !has(&c.scope.span, it.span.start);
                self.found |= b.is_shared || self.values.is_exported(b, &it.name) || b.changes.iter().any(is_elsewhere);
            }
        }
        let mut finder = Finder { values: self, found: false };
        finder.visit_call_expression(call);
        finder.found
    }
    /// Is it a variable that always holds the text or the element that is written there?
    /// Mirrors `isFixed`.
    pub(crate) fn is_fixed(&self, name: &str, position: u32) -> bool {
        self.resolve(name, position).is_some_and(|b| b.is_fixed && !b.is_shared && b.changes.is_empty())
    }
    /// Where the variable is declared that `name` is at `position`.
    pub(crate) fn declared_at(&self, name: &str, position: u32) -> Option<u32> {
        self.resolve(name, position).map(|b| b.at)
    }
    /// Is the value it is declared with its only one, and has no other file the variable?
    /// Mirrors `keepsValue`.
    pub(crate) fn keeps_value(&self, name: &str, at: u32) -> bool {
        self.resolve(name, at).is_some_and(|b| {
            let is_only = self.bindings[name].iter().filter(|other| other.scope.id == b.scope.id).count() == 1;
            is_only && b.changes.is_empty() && !self.is_exported(b, name)
        })
    }
    fn resolve_mut(&mut self, id: &IdentifierReference) -> Option<&mut Binding> {
        let i = self.find(id.name.as_str(), id.span.start)?;
        self.bindings.get_mut(id.name.as_str())?.get_mut(i)
    }

    fn is_exported(&self, b: &Binding, name: &str) -> bool {
        b.scope.id == 0 && self.exported.contains(name)
    }

    /// Mirrors `isCounter`.
    fn is_counter(&self, b: &Binding, name: &str, position: u32) -> bool {
        let Some(first) = b.changes.first() else { return false };
        if b.is_shared || self.is_exported(b, name) {
            return false;
        }
        let is_followed = |c: &Change| {
            c.is_part == first.is_part && (c.scope.id == 0 || has(&c.scope.span, position))
        };
        if !b.changes.iter().all(is_followed) || (first.is_part && !b.is_made) {
            return false;
        }
        let is_last = b.changes.iter().all(|c| c.at < position);
        self.rounds.iter().any(|r| {
            has(&r.span, position)
                && !has(&r.span, b.at)
                && (is_last || r.repeats)
                && b.changes.iter().any(|c| has(&r.span, c.at))
        })
    }

    /// Mirrors `isBelow`.
    fn is_below(&self, b: &Binding, position: u32) -> bool {
        b.at >= position && (b.scope.id != 0 || !self.rounds.iter().any(|r| !r.is_loop && has(&r.span, position)))
    }

    /// Mirrors `isKnown`.
    fn is_known(&self, e: &Expression, position: u32) -> bool {
        let (Some(root), 0 | 1) = root_of(e) else { return false };
        let name = root.name.as_str();
        let Some(b) = self.resolve(name, root.span.start) else { return false };
        b.is_made
            && (self.is_counter(b, name, position)
                || (b.changes.is_empty() && !b.is_shared && !self.is_exported(b, name) && !self.is_below(b, position)))
    }
}

/// `[a, b.c] = next()`, `for (a of list)`: not followed.
struct ShareAll<'w>(&'w mut TakenValues);

impl<'a> Visit<'a> for ShareAll<'_> {
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_parameter_instantiation(&mut self, _: &TSTypeParameterInstantiation<'a>) {}
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        if let Some(b) = self.0.resolve_mut(it) {
            b.is_shared = true;
        }
    }
}

impl Walker {
    fn bind(&mut self, pattern: &BindingPattern, scope: Scope, init: Option<&Expression>) {
        let mut names = Vec::new();
        pattern_names(pattern, &mut names);
        let init = init.filter(|_| matches!(pattern, BindingPattern::BindingIdentifier(_)));
        for name in names {
            self.add(name, pattern.span().start, scope, false, init);
        }
    }
    fn add_name(&mut self, id: &BindingIdentifier, scope: Scope, is_imported: bool) {
        self.add(id.name.to_string(), id.span.start, scope, is_imported, None);
    }
    fn add(&mut self, name: String, at: u32, scope: Scope, is_imported: bool, init: Option<&Expression>) {
        let list = self.out.bindings.entry(name).or_default();
        // Declared twice: which value it has is not followed.
        let mut is_shared = false;
        for b in list.iter_mut().filter(|b| b.scope.id == scope.id) {
            b.is_shared = true;
            is_shared = true;
        }
        list.push(Binding {
            scope,
            at,
            is_made: is_written_there(init),
            is_imported,
            is_fixed: is_fixed_there(init),
            signal: signal_of(init),
            changes: Vec::new(),
            is_shared,
        });
    }
    fn scope(&mut self, span: Span) -> Scope {
        self.next += 1;
        Scope { id: self.next, span }
    }
    fn in_block(&mut self, span: Span, visit: impl FnOnce(&mut Self)) {
        let scope = self.scope(span);
        let outer = std::mem::replace(&mut self.block, scope);
        visit(self);
        self.block = outer;
    }
    fn in_loop(&mut self, span: Span, visit: impl FnOnce(&mut Self)) {
        if self.declares {
            self.out.rounds.push(Round { span, is_loop: true, repeats: true });
        }
        self.in_block(span, visit);
    }
    fn in_function(&mut self, span: Span, params: &FormalParameters, own: Option<&BindingIdentifier>, visit: impl FnOnce(&mut Self)) {
        let scope = self.scope(span);
        if self.declares {
            if let Some(id) = own {
                self.add_name(id, scope, false);
            }
            for p in &params.items {
                self.bind(&p.pattern, scope, None);
            }
            if let Some(rest) = &params.rest {
                self.bind(&rest.rest.argument, scope, None);
            }
            let repeats = self.callbacks.contains(&span.start);
            self.out.rounds.push(Round { span, is_loop: false, repeats });
        }
        let outer = (self.function, self.block, self.in_jsx);
        (self.function, self.block, self.in_jsx) = (scope, scope, false);
        visit(self);
        (self.function, self.block, self.in_jsx) = outer;
    }
    fn change(&mut self, (root, depth): (Option<&IdentifierReference>, usize)) {
        if self.declares {
            return;
        }
        let Some(root) = root else { return };
        let (scope, in_jsx) = (self.function, self.in_jsx);
        if let Some(b) = self.out.resolve_mut(root) {
            b.changes.push(Change { at: root.span.start, scope, is_part: depth > 0 });
            // A change in the JSX runs when that part of the page is built.
            b.is_shared |= in_jsx;
        }
    }
    fn change_target(&mut self, target: &SimpleAssignmentTarget) {
        let root = root_of_target(target);
        if root.0.is_some() {
            self.change(root);
        } else if !self.declares {
            ShareAll(&mut self.out).visit_simple_assignment_target(target);
        }
    }
    fn share_object(&mut self, id: &IdentifierReference) {
        if self.declares {
            return;
        }
        if let Some(b) = self.out.resolve_mut(id) {
            b.is_shared |= b.is_made;
        }
    }
    fn look_at(&mut self, e: &Expression) {
        self.is_seen = true;
        self.visit_expression(e);
    }
    /// What a target of an assignment reads: `list[i] = …`.
    fn visit_target(&mut self, target: &SimpleAssignmentTarget) {
        match target {
            SimpleAssignmentTarget::AssignmentTargetIdentifier(_) => {}
            SimpleAssignmentTarget::TSAsExpression(e) => self.look_at(&e.expression),
            SimpleAssignmentTarget::TSSatisfiesExpression(e) => self.look_at(&e.expression),
            SimpleAssignmentTarget::TSNonNullExpression(e) => self.look_at(&e.expression),
            SimpleAssignmentTarget::TSTypeAssertion(e) => self.look_at(&e.expression),
            _ => walk::walk_simple_assignment_target(self, target),
        }
    }
    fn for_left(&mut self, left: &ForStatementLeft) {
        match left {
            ForStatementLeft::VariableDeclaration(d) => self.visit_variable_declaration(d),
            left if !self.declares => ShareAll(&mut self.out).visit_for_statement_left(left),
            _ => {}
        }
    }
}

impl<'a> Visit<'a> for Walker {
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_annotation(&mut self, _: &TSTypeAnnotation<'a>) {}
    fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    fn visit_ts_type_parameter_instantiation(&mut self, _: &TSTypeParameterInstantiation<'a>) {}
    fn visit_ts_type_alias_declaration(&mut self, _: &TSTypeAliasDeclaration<'a>) {}
    fn visit_ts_interface_declaration(&mut self, _: &TSInterfaceDeclaration<'a>) {}
    fn visit_ts_enum_declaration(&mut self, _: &TSEnumDeclaration<'a>) {}
    fn visit_ts_instantiation_expression(&mut self, _: &TSInstantiationExpression<'a>) {}
    fn visit_jsx_element_name(&mut self, _: &JSXElementName<'a>) {}

    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.share_object(it);
    }
    fn visit_expression(&mut self, it: &Expression<'a>) {
        let is_seen = std::mem::take(&mut self.is_seen);
        match unwrap_type_layers(it) {
            Expression::Identifier(_) if is_seen => {}
            e => walk::walk_expression(self, e),
        }
    }
    fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        self.look_at(&it.object);
    }
    fn visit_private_field_expression(&mut self, it: &PrivateFieldExpression<'a>) {
        self.look_at(&it.object);
    }
    fn visit_computed_member_expression(&mut self, it: &ComputedMemberExpression<'a>) {
        self.look_at(&it.object);
        self.visit_expression(&it.expression);
    }
    fn visit_spread_element(&mut self, it: &SpreadElement<'a>) {
        self.look_at(&it.argument);
    }
    fn visit_jsx_spread_attribute(&mut self, it: &JSXSpreadAttribute<'a>) {
        self.look_at(&it.argument);
    }
    fn visit_unary_expression(&mut self, it: &UnaryExpression<'a>) {
        if it.operator == UnaryOperator::Delete {
            let root = root_of(&it.argument);
            if root.0.is_some() {
                self.change(root);
            } else if !self.declares {
                ShareAll(&mut self.out).visit_expression(&it.argument);
            }
        }
        self.look_at(&it.argument);
    }
    fn visit_update_expression(&mut self, it: &UpdateExpression<'a>) {
        self.change_target(&it.argument);
        self.visit_target(&it.argument);
    }
    fn visit_assignment_expression(&mut self, it: &AssignmentExpression<'a>) {
        if let Some(target) = it.left.as_simple_assignment_target() {
            self.change_target(target);
            self.visit_target(target);
        } else {
            if !self.declares {
                ShareAll(&mut self.out).visit_assignment_target(&it.left);
            }
            walk::walk_assignment_target(self, &it.left);
        }
        self.visit_expression(&it.right);
    }
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if let Some((method, object)) = method_of(&it.callee) {
            if self.declares && method != "" && RUNS_AT_ONCE.contains(&method) {
                for arg in &it.arguments {
                    match arg {
                        Argument::ArrowFunctionExpression(f) => drop(self.callbacks.insert(f.span.start)),
                        Argument::FunctionExpression(f) => drop(self.callbacks.insert(f.span.start)),
                        _ => {}
                    }
                }
            }
            let (root, depth) = deeper(object);
            if CHANGES.contains(&method) {
                self.change((root, depth));
            } else if !READS.contains(&method) {
                if let Some(root) = root {
                    self.share_object(root);
                }
            }
        }
        walk::walk_call_expression(self, it);
    }

    fn visit_program(&mut self, it: &Program<'a>) {
        walk::walk_program(self, it);
    }
    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        if self.declares {
            let is_reactivity = it.source.value == "@pyreon/reactivity";
            for s in it.specifiers.iter().flatten() {
                let top = Scope { id: 0, span: self.function.span };
                self.add_name(s.local(), top, true);
                self.out.is_pyreons |= is_reactivity
                    && matches!(s, ImportDeclarationSpecifier::ImportSpecifier(s)
                        if s.local.name == "signal" && s.imported.name() == "signal");
            }
        }
    }
    fn visit_export_named_declaration(&mut self, it: &ExportNamedDeclaration<'a>) {
        if self.declares {
            self.out.exported.extend(it.specifiers.iter().map(|s| s.local.name().to_string()));
        }
        walk::walk_export_named_declaration(self, it);
    }
    fn visit_export_declaration(&mut self, it: &ExportDeclaration<'a>) {
        if let (true, Declaration::VariableDeclaration(d)) = (self.declares, &it.declaration) {
            let mut names = Vec::new();
            for d in &d.declarations {
                pattern_names(&d.id, &mut names);
            }
            self.out.exported.extend(names);
        }
        walk::walk_export_declaration(self, it);
    }
    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        for d in &it.declarations {
            if self.declares {
                let scope = if it.kind == VariableDeclarationKind::Var { self.function } else { self.block };
                self.bind(&d.id, scope, d.init.as_ref());
            }
            self.visit_binding_pattern(&d.id);
            if let Some(init) = &d.init {
                self.visit_expression(init);
            }
        }
    }
    fn visit_class(&mut self, it: &Class<'a>) {
        if let (true, true, Some(id)) = (self.declares, it.is_declaration(), &it.id) {
            self.add_name(id, self.block, false);
        }
        walk::walk_class(self, it);
    }
    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        if it.is_typescript_syntax() {
            return;
        }
        let is_declaration = it.is_function_declaration();
        if let (true, true, Some(id)) = (self.declares, is_declaration, &it.id) {
            self.add_name(id, self.block, false);
        }
        let own = if is_declaration { None } else { it.id.as_ref() };
        self.in_function(it.span, &it.params, own, |w| walk::walk_function(w, it, flags));
    }
    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.in_function(it.span, &it.params, None, |w| walk::walk_arrow_function_expression(w, it));
    }
    fn visit_function_body(&mut self, it: &FunctionBody<'a>) {
        self.in_block(it.span, |w| walk::walk_function_body(w, it));
    }
    fn visit_block_statement(&mut self, it: &BlockStatement<'a>) {
        self.in_block(it.span, |w| walk::walk_block_statement(w, it));
    }
    fn visit_static_block(&mut self, it: &StaticBlock<'a>) {
        self.in_block(it.span, |w| walk::walk_static_block(w, it));
    }
    fn visit_switch_statement(&mut self, it: &SwitchStatement<'a>) {
        self.in_block(it.span, |w| walk::walk_switch_statement(w, it));
    }
    fn visit_catch_clause(&mut self, it: &CatchClause<'a>) {
        self.in_block(it.span, |w| {
            if let (true, Some(p)) = (w.declares, &it.param) {
                w.bind(&p.pattern, w.block, None);
            }
            walk::walk_catch_clause(w, it);
        });
    }
    fn visit_for_statement(&mut self, it: &ForStatement<'a>) {
        self.in_loop(it.span, |w| walk::walk_for_statement(w, it));
    }
    fn visit_while_statement(&mut self, it: &WhileStatement<'a>) {
        self.in_loop(it.span, |w| walk::walk_while_statement(w, it));
    }
    fn visit_do_while_statement(&mut self, it: &DoWhileStatement<'a>) {
        self.in_loop(it.span, |w| walk::walk_do_while_statement(w, it));
    }
    fn visit_for_in_statement(&mut self, it: &ForInStatement<'a>) {
        self.in_loop(it.span, |w| {
            w.for_left(&it.left);
            w.look_at(&it.right);
            w.visit_statement(&it.body);
        });
    }
    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        self.in_loop(it.span, |w| {
            w.for_left(&it.left);
            w.look_at(&it.right);
            w.visit_statement(&it.body);
        });
    }
    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        let outer = std::mem::replace(&mut self.in_jsx, true);
        walk::walk_jsx_element(self, it);
        self.in_jsx = outer;
    }
    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        let outer = std::mem::replace(&mut self.in_jsx, true);
        walk::walk_jsx_fragment(self, it);
        self.in_jsx = outer;
    }
}

// ── One value ────────────────────────────────────────────────────────────────

struct Reader<'c, 's> {
    ctx: &'c mut Ctx<'s>,
    facts: std::rc::Rc<TakenValues>,
    /// Where the element of the value starts.
    element: u32,
    later: bool,
    names: BTreeSet<String>,
    closed: BTreeSet<String>,
    whole: bool,
    open: bool,
}

impl Reader<'_, '_> {
    fn in_later(&mut self, later: bool, visit: impl FnOnce(&mut Self)) {
        let outer = self.later;
        self.later |= later;
        visit(self);
        self.later = outer;
    }
    /// A part of JSX, which can be live. Not asked in a function: `is_dynamic` keeps its
    /// answers, and the names of that function are not known yet.
    fn part(&mut self, e: &Expression) {
        let live = !self.later && is_dynamic(e, self.ctx);
        self.in_later(live, |r| r.visit_expression(e));
    }
    fn read(&mut self, id: &IdentifierReference) {
        let facts = self.facts.clone();
        let name = id.name.as_str();
        let b = facts.resolve(name, id.span.start);
        if let Some(b) = b.filter(|b| facts.is_counter(b, name, self.element)) {
            if b.is_made && b.changes[0].is_part {
                self.whole |= !self.later;
            } else {
                let names = if self.later { &mut self.closed } else { &mut self.names };
                names.insert(name.to_string());
            }
        } else if !self.later && name != "undefined" {
            self.open |= b.is_none_or(|b| !b.changes.is_empty() || b.is_shared || facts.is_below(b, self.element));
        }
    }
    fn member(&mut self, is_known: bool) {
        self.open |= !self.later && !is_known;
    }
    fn known(&self, e: &Expression) -> bool {
        self.facts.is_known(e, self.element)
    }
    /// Is a member of `object` known? One level deeper than `known`.
    fn known_member(&self, object: &Expression) -> bool {
        root_of(object).1 == 0 && self.known(object)
    }
}

impl<'a> Visit<'a> for Reader<'_, '_> {
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_annotation(&mut self, _: &TSTypeAnnotation<'a>) {}
    fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    fn visit_ts_type_parameter_instantiation(&mut self, _: &TSTypeParameterInstantiation<'a>) {}
    fn visit_ts_instantiation_expression(&mut self, _: &TSInstantiationExpression<'a>) {}
    fn visit_jsx_closing_element(&mut self, _: &JSXClosingElement<'a>) {}

    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.read(it);
    }
    fn visit_expression(&mut self, it: &Expression<'a>) {
        let e = unwrap_type_layers(it);
        let unknown = matches!(
            e,
            Expression::ThisExpression(_)
                | Expression::NewExpression(_)
                | Expression::TaggedTemplateExpression(_)
                | Expression::AssignmentExpression(_)
                | Expression::UpdateExpression(_)
                | Expression::AwaitExpression(_)
                | Expression::YieldExpression(_)
                | Expression::ImportExpression(_)
                | Expression::PrivateInExpression(_)
        );
        self.open |= !self.later && unknown;
        walk::walk_expression(self, e);
    }
    fn visit_binary_expression(&mut self, it: &BinaryExpression<'a>) {
        self.open |= !self.later && it.operator == BinaryOperator::In;
        walk::walk_binary_expression(self, it);
    }
    fn visit_unary_expression(&mut self, it: &UnaryExpression<'a>) {
        self.open |= !self.later && it.operator == UnaryOperator::Delete;
        walk::walk_unary_expression(self, it);
    }
    fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        self.member(self.known_member(&it.object));
        self.visit_expression(&it.object);
    }
    fn visit_private_field_expression(&mut self, it: &PrivateFieldExpression<'a>) {
        self.member(self.known_member(&it.object));
        self.visit_expression(&it.object);
    }
    fn visit_computed_member_expression(&mut self, it: &ComputedMemberExpression<'a>) {
        self.member(self.known_member(&it.object));
        self.visit_expression(&it.object);
        self.visit_expression(&it.expression);
    }
    fn visit_spread_element(&mut self, it: &SpreadElement<'a>) {
        self.member(self.known(&it.argument));
        self.visit_expression(&it.argument);
    }
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        // Outside of a function only calls of built-ins come here: `String(n)`, `path.join(n)`.
        if self.later {
            self.visit_expression(&it.callee);
        } else if let Some((_, object)) = method_of(&it.callee) {
            self.visit_expression(object);
        }
        for arg in &it.arguments {
            self.visit_argument(arg);
        }
    }
    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        self.in_later(true, |r| walk::walk_function(r, it, flags));
    }
    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.in_later(true, |r| walk::walk_arrow_function_expression(r, it));
    }
    fn visit_class(&mut self, it: &Class<'a>) {
        self.in_later(true, |r| walk::walk_class(r, it));
    }
    fn visit_jsx_element_name(&mut self, it: &JSXElementName<'a>) {
        match it {
            JSXElementName::IdentifierReference(id) => self.read(id),
            JSXElementName::MemberExpression(m) => {
                self.open |= !self.later;
                if let Some(id) = m.get_identifier() {
                    if !id.name.as_str().starts_with(|c: char| c.is_ascii_lowercase()) {
                        self.read(id);
                    }
                }
            }
            _ => {}
        }
    }
    fn visit_jsx_spread_attribute(&mut self, it: &JSXSpreadAttribute<'a>) {
        self.member(self.known(&it.argument));
        self.part(&it.argument);
    }
    fn visit_jsx_expression_container(&mut self, it: &JSXExpressionContainer<'a>) {
        if let Some(e) = jsx_expr_as_expression(&it.expression) {
            self.part(e);
        }
    }
}

/// The variables of the file, found once.
pub(crate) fn taken_values(ctx: &mut Ctx) -> std::rc::Rc<TakenValues> {
    if let Some(facts) = &ctx.taken_values {
        return facts.clone();
    }
    let facts = std::rc::Rc::new(TakenValues::new(ctx.program));
    ctx.taken_values = Some(facts.clone());
    facts
}

/// How `part`, a plain value of the element at `element`, gets to it. Mirrors `takeAs`.
pub(crate) fn take_as(part: Part, element: u32, is_keyed: bool, ctx: &mut Ctx) -> TakeAs {
    prepare_plain_calls(ctx);
    let facts = taken_values(ctx);
    let mut r = Reader {
        ctx,
        facts,
        element,
        later: false,
        names: BTreeSet::new(),
        closed: BTreeSet::new(),
        whole: false,
        open: false,
    };
    match part {
        Part::Expr(e) => r.visit_expression(e),
        Part::Element(el) => r.visit_jsx_element(el),
    }
    let needs_whole = r.whole || r.names.iter().any(|n| r.closed.contains(n));
    if (!r.names.is_empty() || r.whole) && (!r.open || (needs_whole && is_keyed)) {
        return Some(Vec::new());
    }
    (!r.names.is_empty() && !needs_whole).then(|| r.names.into_iter().collect())
}
