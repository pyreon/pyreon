//! Which method calls cannot read a signal: `trail.join('/')` on an array the file
//! made itself. Mirrors `built-in-calls.ts`, where the rule is explained.

use std::collections::{HashMap, HashSet};

use oxc_ast::ast::*;
use oxc_ast_visit::{walk, Visit};
use oxc_syntax::scope::ScopeFlags;

use crate::{collect_pattern_names, is_component_tag, jsx_tag_name, plain, unwrap_type_layers};

pub(crate) const METHODS: [&str; 39] = [
    "at", "charAt", "charCodeAt", "codePointAt", "concat", "endsWith", "includes", "indexOf", "join", "lastIndexOf",
    "localeCompare", "normalize", "padEnd", "padStart", "pop", "push", "repeat", "replace", "replaceAll", "reverse",
    "shift", "slice", "splice", "split", "startsWith", "substring", "toFixed", "toLocaleLowerCase", "toLocaleString",
    "toLocaleUpperCase", "toLowerCase", "toPrecision", "toReversed", "toString", "toUpperCase", "trim", "trimEnd",
    "trimStart", "unshift",
];

/// Of these, the ones that return an entry, which can be anything.
const RETURNS_ENTRY: [&str; 3] = ["at", "pop", "shift"];

/// The names that decide what a value is. `None`: it can be anything.
type Names = Option<Vec<String>>;

/// The method and the receiver of a call that names a built-in method.
fn method<'b, 'a>(call: &'b CallExpression<'a>) -> Option<(&'b str, &'b Expression<'a>)> {
    match &call.callee {
        Expression::StaticMemberExpression(m) if !call.optional && !m.optional => {
            let name = m.property.name.as_str();
            METHODS.contains(&name).then_some((name, &m.object))
        }
        _ => None,
    }
}

pub(crate) fn names_built_in_method(call: &CallExpression) -> bool {
    method(call).is_some()
}

fn value_of(raw: &Expression) -> Names {
    match unwrap_type_layers(raw) {
        Expression::StringLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::TemplateLiteral(_)
        | Expression::BinaryExpression(_)
        | Expression::PrivateInExpression(_)
        | Expression::ArrayExpression(_) => Some(Vec::new()),
        Expression::Identifier(id) => Some(vec![id.name.to_string()]),
        Expression::ConditionalExpression(c) => both(&c.consequent, &c.alternate),
        Expression::LogicalExpression(l) => both(&l.left, &l.right),
        Expression::CallExpression(c) => match method(c) {
            Some((name, receiver)) if !RETURNS_ENTRY.contains(&name) => value_of(receiver),
            _ => None,
        },
        _ => None,
    }
}

fn both(a: &Expression, b: &Expression) -> Names {
    let mut names = value_of(a)?;
    names.extend(value_of(b)?);
    Some(names)
}

/// For each name: the names its values are, `None` when one can be anything.
#[derive(Default)]
struct Values {
    names: HashMap<String, Names>,
}

/// What the file says about its values and the calls of their methods.
pub(crate) struct BuiltIns {
    values: Values,
    /// The spans of the calls that are plain values.
    calls: HashSet<(u32, u32)>,
}

impl BuiltIns {
    pub(crate) fn is_plain(&self, call: &CallExpression) -> bool {
        self.calls.contains(&(call.span.start, call.span.end))
    }
    /// The length of a string or an array that the file made.
    pub(crate) fn is_own_length(&self, m: &StaticMemberExpression) -> bool {
        self.values.is_inert_length(m)
    }
}

impl Values {
    fn add(&mut self, name: &str, value: Names) {
        let known = self.names.entry(name.to_string()).or_insert_with(|| Some(Vec::new()));
        *known = match (known.take(), value) {
            (Some(mut a), Some(b)) => {
                a.extend(b);
                Some(a)
            }
            _ => None,
        };
    }

    fn unknown(&mut self, pattern: &BindingPattern) {
        let mut names = Vec::new();
        collect_pattern_names(pattern, &mut names);
        for name in names {
            self.add(&name, None);
        }
    }

    /// The names an assignment to a pattern, or the head of a loop, writes.
    fn unknown_targets(&mut self, visit: impl FnOnce(&mut Targets)) {
        let mut targets = Targets::default();
        visit(&mut targets);
        for name in targets.0 {
            self.add(&name, None);
        }
    }

    fn is_made_here(&self, expr: &Expression) -> bool {
        self.known(&value_of(expr), &mut HashSet::new())
    }

    fn known(&self, names: &Names, seen: &mut HashSet<String>) -> bool {
        let Some(names) = names else { return false };
        names.iter().all(|name| {
            !seen.insert(name.clone()) || self.names.get(name).is_some_and(|value| self.known(value, seen))
        })
    }

    fn is_inert_length(&self, m: &StaticMemberExpression) -> bool {
        m.property.name == "length" && self.is_inert(&m.object) && self.is_made_here(&m.object)
    }

    /// Is it certain that evaluating it runs no code of somebody else, a getter for example?
    fn is_inert(&self, raw: &Expression) -> bool {
        match unwrap_type_layers(raw) {
            Expression::StringLiteral(_)
            | Expression::NumericLiteral(_)
            | Expression::BooleanLiteral(_)
            | Expression::NullLiteral(_)
            | Expression::BigIntLiteral(_)
            | Expression::RegExpLiteral(_)
            | Expression::Identifier(_) => true,
            Expression::TemplateLiteral(t) => t.expressions.iter().all(|e| self.is_inert(e)),
            Expression::ArrayExpression(a) => {
                a.elements.iter().all(|e| e.as_expression().is_some_and(|e| self.is_inert(e)))
            }
            Expression::BinaryExpression(b) => self.is_inert(&b.left) && self.is_inert(&b.right),
            Expression::LogicalExpression(l) => self.is_inert(&l.left) && self.is_inert(&l.right),
            Expression::ConditionalExpression(c) => {
                self.is_inert(&c.test) && self.is_inert(&c.consequent) && self.is_inert(&c.alternate)
            }
            Expression::UnaryExpression(u) => u.operator != UnaryOperator::Delete && self.is_inert(&u.argument),
            Expression::StaticMemberExpression(m) => self.is_inert_length(m),
            Expression::CallExpression(c) => self.has(c),
            _ => false,
        }
    }

    fn has(&self, call: &CallExpression) -> bool {
        method(call).is_some_and(|(_, receiver)| {
            self.is_inert(receiver)
                && self.is_made_here(receiver)
                && call.arguments.iter().all(|a| a.as_expression().is_some_and(|e| self.is_inert(e)))
        })
    }
}

#[derive(Default)]
struct Targets(Vec<String>);

impl<'a> Visit<'a> for Targets {
    fn visit_expression(&mut self, _: &Expression<'a>) {}
    fn visit_variable_declaration(&mut self, _: &VariableDeclaration<'a>) {}
    fn visit_simple_assignment_target(&mut self, it: &SimpleAssignmentTarget<'a>) {
        if let Some(id) = plain::simple_target_identifier(it) {
            self.0.push(id.name.to_string());
        }
    }
    fn visit_assignment_target_property_identifier(&mut self, it: &AssignmentTargetPropertyIdentifier<'a>) {
        self.0.push(it.binding.name.to_string());
    }
}

impl<'a> Visit<'a> for Values {
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    fn visit_ts_type_alias_declaration(&mut self, _: &TSTypeAliasDeclaration<'a>) {}
    fn visit_ts_interface_declaration(&mut self, _: &TSInterfaceDeclaration<'a>) {}

    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        for s in it.specifiers.iter().flatten() {
            self.add(s.local().name.as_str(), None);
        }
    }
    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        for d in &it.declarations {
            match (&d.id, &d.init) {
                (BindingPattern::BindingIdentifier(id), Some(init)) => self.add(id.name.as_str(), value_of(init)),
                _ => self.unknown(&d.id),
            }
        }
        walk::walk_variable_declaration(self, it);
    }
    fn visit_assignment_expression(&mut self, it: &AssignmentExpression<'a>) {
        let to = it.left.as_simple_assignment_target().and_then(plain::simple_target_identifier);
        match (it.operator, to) {
            (AssignmentOperator::Assign, Some(id)) => self.add(id.name.as_str(), value_of(&it.right)),
            (AssignmentOperator::Assign, None) => self.unknown_targets(|t| t.visit_assignment_target(&it.left)),
            // `path += x` stays what `+` makes of it: a string or a number.
            (op, Some(id)) if op.is_logical() => self.add(id.name.as_str(), None),
            _ => {}
        }
        walk::walk_assignment_expression(self, it);
    }
    fn visit_for_in_statement(&mut self, it: &ForInStatement<'a>) {
        self.unknown_targets(|t| t.visit_for_statement_left(&it.left));
        walk::walk_for_in_statement(self, it);
    }
    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        self.unknown_targets(|t| t.visit_for_statement_left(&it.left));
        walk::walk_for_of_statement(self, it);
    }
    fn visit_catch_parameter(&mut self, it: &CatchParameter<'a>) {
        self.unknown(&it.pattern);
        walk::walk_catch_parameter(self, it);
    }
    fn visit_class(&mut self, it: &Class<'a>) {
        if let Some(id) = &it.id {
            self.add(id.name.as_str(), None);
        }
        walk::walk_class(self, it);
    }
    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        if it.is_typescript_syntax() {
            return;
        }
        if let Some(id) = &it.id {
            self.add(id.name.as_str(), None);
        }
        walk::walk_function(self, it, flags);
    }
    fn visit_formal_parameters(&mut self, it: &FormalParameters<'a>) {
        for p in &it.items {
            self.unknown(&p.pattern);
        }
        if let Some(rest) = &it.rest {
            self.unknown(&rest.rest.argument);
        }
        walk::walk_formal_parameters(self, it);
    }
}

/// The calls in the attributes and children of DOM elements. A prop or a child of
/// a component stays an accessor, which the component may read later.
struct Holes<'v> {
    values: &'v Values,
    in_hole: bool,
    found: HashSet<(u32, u32)>,
}

impl Holes<'_> {
    fn with<R>(&mut self, in_hole: bool, visit: impl FnOnce(&mut Self) -> R) -> R {
        let outer = std::mem::replace(&mut self.in_hole, in_hole);
        let out = visit(self);
        self.in_hole = outer;
        out
    }
}

impl<'a> Visit<'a> for Holes<'_> {
    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        self.with(false, |s| walk::walk_function(s, it, flags));
    }
    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.with(false, |s| walk::walk_arrow_function_expression(s, it));
    }
    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        self.with(false, |s| walk::walk_jsx_fragment(s, it));
    }
    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        let tag = jsx_tag_name(it);
        let dom = !tag.is_empty() && !is_component_tag(tag);
        for attr in &it.opening_element.attributes {
            let in_hole = dom && matches!(attr, JSXAttributeItem::Attribute(_));
            self.with(in_hole, |s| s.visit_jsx_attribute_item(attr));
        }
        for child in &it.children {
            self.with(dom, |s| s.visit_jsx_child(child));
        }
    }
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if self.in_hole && self.values.has(it) {
            self.found.insert((it.span.start, it.span.end));
        }
        walk::walk_call_expression(self, it);
    }
}

/// For the whole file.
pub(crate) fn built_ins(program: &Program) -> BuiltIns {
    let mut values = Values::default();
    values.visit_program(program);
    let mut holes = Holes { values: &values, in_hole: false, found: HashSet::new() };
    holes.visit_program(program);
    let calls = holes.found;
    BuiltIns { values, calls }
}
