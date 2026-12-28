//! `variable-read-once` and `variable-read-late`: a variable that a component reads in
//! its JSX and that changes later. Mirrors `read-once.ts`, where the rules are explained.

use std::collections::{HashMap, HashSet};

use oxc_ast::ast::*;
use oxc_ast_visit::{walk, Visit};
use oxc_span::{GetSpan, Span};
use oxc_syntax::scope::ScopeFlags;

use crate::{
    is_capitalized, is_capitalized_fn_decl, is_component_element, is_plain_call, is_read_when_built, late_facts, plain, prepare_plain_calls, template_built_at, BuiltAt,
    unwrap_type_layers, Ctx, LateFacts,
};

/// Methods that call their callback before they return.
pub(crate) const RUNS_AT_ONCE: [&str; 19] = [
    "forEach", "map", "filter", "reduce", "reduceRight", "some", "every", "find", "findIndex", "findLast",
    "findLastIndex", "flatMap", "sort", "toSorted", "replace", "replaceAll", "from", "batch",
    "untrack",
];

/// What a `Map` and a `Set` have beside `CHANGES`.
pub(crate) const CHANGES_KEYS: [&str; 4] = ["add", "set", "delete", "clear"];

/// What a variable of the component was made as, when that is written there.
#[derive(Clone, Copy, PartialEq)]
enum Made {
    Object,
    Array,
    Keys,
}

fn made_as(init: &Expression) -> Option<Made> {
    match unwrap_type_layers(init) {
        Expression::ArrayExpression(_) => Some(Made::Array),
        Expression::ObjectExpression(_) => Some(Made::Object),
        Expression::NewExpression(n) => match &n.callee {
            Expression::Identifier(id) if id.name == "Set" || id.name == "Map" => Some(Made::Keys),
            _ => None,
        },
        _ => None,
    }
}

/// Methods that change their array.
pub(crate) const CHANGES: [&str; 9] = ["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"];

struct Read {
    name: String,
    /// The property of it that is read, empty when that is not known. `None`: the variable itself.
    path: Option<String>,
    span: Span,
    /// End of the outermost JSX around it.
    end: u32,
    /// In an expression with a call: a binding.
    live: bool,
    part: usize,
    /// In what the component returns: nothing of it runs after that.
    returned: bool,
}

struct Write {
    name: String,
    /// The property of it that is written, as in `Read`.
    path: Option<String>,
    at: u32,
    /// In a function that runs later, and the name of the outermost one.
    later: bool,
    helper: Option<String>,
}

/// A piece of the JSX that runs as one: a template, or what is in braces. Mirrors `Part`.
struct Part {
    span: Span,
    /// The part that this one is in, by its index. The first one is the component.
    around: usize,
    waits: bool,
}

/// What a part of the component is in. Mirrors `Place`.
#[derive(Clone)]
struct Place {
    own: bool,
    later: bool,
    helper: Option<String>,
    jsx_end: Option<u32>,
    built: bool,
    part: usize,
    in_template: bool,
    wrapped: bool,
    returned: bool,
}

struct Finder<'c, 's> {
    ctx: &'c mut Ctx<'s>,
    facts: &'c LateFacts,
    place: Place,
    parts: Vec<Part>,
    /// Where a name is declared, once or more.
    bound: HashMap<String, Vec<u32>>,
    lets: HashSet<String>,
    made: HashMap<String, Made>,
    in_let: bool,
    reads: Vec<Read>,
    writes: Vec<Write>,
    /// Start of the assignment whose targets are visited.
    write_at: u32,
    calls: Vec<(String, u32)>,
    rounds: Vec<Span>,
    at_once: HashSet<u32>,
    function_names: HashMap<u32, String>,
}

/// The names an expression reads; `live` when it has a call that makes it a binding.
struct Reads<'c, 's> {
    ctx: &'c Ctx<'s>,
    names: Vec<(String, Span, Option<String>)>,
    /// The property that is read of the expression which is visited next.
    path: Option<String>,
    live: bool,
}

impl Reads<'_, '_> {
    fn object(&mut self, object: &Expression, property: &str) {
        self.path = Some(property.to_string());
        self.visit_expression(object);
    }
}

impl<'a> Visit<'a> for Reads<'_, '_> {
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        self.live |= !is_plain_call(it, self.ctx);
        walk::walk_call_expression(self, it);
    }
    fn visit_new_expression(&mut self, it: &NewExpression<'a>) {
        self.live = true;
        walk::walk_new_expression(self, it);
    }
    fn visit_tagged_template_expression(&mut self, it: &TaggedTemplateExpression<'a>) {
        self.live = true;
        walk::walk_tagged_template_expression(self, it);
    }
    fn visit_function(&mut self, _: &Function<'a>, _: ScopeFlags) {}
    fn visit_arrow_function_expression(&mut self, _: &ArrowFunctionExpression<'a>) {}
    fn visit_jsx_element(&mut self, _: &JSXElement<'a>) {}
    fn visit_jsx_fragment(&mut self, _: &JSXFragment<'a>) {}
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_parameter_instantiation(&mut self, _: &TSTypeParameterInstantiation<'a>) {}
    fn visit_expression(&mut self, it: &Expression<'a>) {
        let path = self.path.take();
        let e = unwrap_type_layers(it);
        if let Expression::Identifier(id) = e {
            self.names.push((id.name.to_string(), id.span, path));
        } else {
            walk::walk_expression(self, e);
        }
    }
    fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        self.object(&it.object, it.property.name.as_str());
    }
    fn visit_private_field_expression(&mut self, it: &PrivateFieldExpression<'a>) {
        self.object(&it.object, it.field.name.as_str());
    }
    fn visit_computed_member_expression(&mut self, it: &ComputedMemberExpression<'a>) {
        self.object(&it.object, "");
        self.visit_expression(&it.expression);
    }
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        self.names.push((it.name.to_string(), it.span, None));
    }
}

/// Of `form.user.name`: the variable and the first property. `None` when it is no variable's.
fn root_of(object: &Expression, property: &str) -> Option<(String, String)> {
    match unwrap_type_layers(object) {
        Expression::Identifier(id) => Some((id.name.to_string(), property.to_string())),
        inner => root_of_member(inner),
    }
}

fn root_of_member(member: &Expression) -> Option<(String, String)> {
    match member {
        Expression::StaticMemberExpression(m) => root_of(&m.object, m.property.name.as_str()),
        Expression::PrivateFieldExpression(m) => root_of(&m.object, m.field.name.as_str()),
        Expression::ComputedMemberExpression(m) => root_of(&m.object, ""),
        _ => None,
    }
}

fn root_of_target(target: &SimpleAssignmentTarget) -> Option<(String, String)> {
    match target {
        SimpleAssignmentTarget::StaticMemberExpression(m) => root_of(&m.object, m.property.name.as_str()),
        SimpleAssignmentTarget::PrivateFieldExpression(m) => root_of(&m.object, m.field.name.as_str()),
        SimpleAssignmentTarget::ComputedMemberExpression(m) => root_of(&m.object, ""),
        SimpleAssignmentTarget::TSAsExpression(e) => root_of_member(unwrap_type_layers(&e.expression)),
        SimpleAssignmentTarget::TSSatisfiesExpression(e) => root_of_member(unwrap_type_layers(&e.expression)),
        SimpleAssignmentTarget::TSNonNullExpression(e) => root_of_member(unwrap_type_layers(&e.expression)),
        _ => None,
    }
}

fn function_start(expr: &Expression) -> Option<(u32, bool)> {
    match expr {
        Expression::ArrowFunctionExpression(f) => Some((f.span.start, f.r#async)),
        Expression::FunctionExpression(f) => Some((f.span.start, f.r#async)),
        _ => None,
    }
}

/// What is wrong. Mirrors `ReadOnce`.
struct Found {
    name: String,
    read: Span,
    write: u32,
    live: bool,
    is_change: bool,
}

pub(crate) fn has(round: &Span, position: u32) -> bool {
    round.start <= position && position < round.end
}

impl<'c, 's> Finder<'c, 's> {
    fn new(ctx: &'c mut Ctx<'s>, facts: &'c LateFacts) -> Self {
        Finder {
            ctx,
            facts,
            place: Place {
                own: true,
                later: false,
                helper: None,
                jsx_end: None,
                built: false,
                part: 0,
                in_template: false,
                wrapped: false,
                returned: false,
            },
            parts: vec![Part { span: Span::new(0, u32::MAX), around: 0, waits: false }],
            bound: HashMap::new(),
            lets: HashSet::new(),
            made: HashMap::new(),
            in_let: false,
            reads: Vec::new(),
            writes: Vec::new(),
            write_at: 0,
            calls: Vec::new(),
            rounds: Vec::new(),
            at_once: HashSet::new(),
            function_names: HashMap::new(),
        }
    }

    fn enter_function(&mut self, start: u32, own_name: Option<String>) -> Place {
        let later = self.place.later || !self.at_once.contains(&start);
        let helper = if self.place.later {
            self.place.helper.clone()
        } else if later {
            own_name.or_else(|| self.function_names.get(&start).cloned())
        } else {
            None
        };
        let inner = Place { own: false, later, helper, jsx_end: None, returned: false, ..self.place.clone() };
        std::mem::replace(&mut self.place, inner)
    }

    fn write(&mut self, name: &str) {
        let Place { later, helper, .. } = self.place.clone();
        self.writes.push(Write { name: name.to_string(), path: None, at: self.write_at, later, helper });
    }

    /// A change of the object or array in a variable.
    fn change(&mut self, root: Option<(String, String)>, at: u32) {
        if let Some((name, path)) = root {
            let Place { later, helper, .. } = self.place.clone();
            self.writes.push(Write { name, path: Some(path), at, later, helper });
        }
    }

    /// Does `write` change what is read: the variable, or that part of the object or array in it?
    fn concerns(&self, write: &Write, read: &Read) -> bool {
        if write.name != read.name {
            return false;
        }
        let Some(written) = &write.path else { return self.lets.contains(&read.name) };
        let Some(made) = self.made.get(&read.name) else { return false };
        // `{format(sum)}` can read all of it, `{sum}` is followed by what shows it.
        let Some(path) = &read.path else { return read.live };
        *made != Made::Object || written.is_empty() || path.is_empty() || written == path
    }

    fn with_write_at(&mut self, at: u32, visit: impl FnOnce(&mut Self)) {
        let outer = std::mem::replace(&mut self.write_at, at);
        visit(self);
        self.write_at = outer;
    }

    /// Can `write` run after a plain read, which is over when the JSX is?
    fn is_later(&self, write: &Write, read: &Read) -> bool {
        let at = read.span.start;
        if write.later {
            return !self.calls.iter().any(|(name, call)| Some(name) == write.helper.as_ref() && *call < at);
        }
        write.at > read.end && !self.rounds.iter().any(|r| has(r, at) && has(r, write.at))
    }

    /// Does `write` run between the JSX and the moment when a live read first runs?
    fn is_before_mount(&self, write: &Write, read: &Read, declared: u32) -> bool {
        // The innermost part with both of them, and the one in it that has the read.
        let mut both = &self.parts[read.part];
        let mut waits = false;
        while !has(&both.span, write.at) {
            waits = both.waits;
            both = &self.parts[both.around];
        }
        if write.later || !waits {
            return false;
        }
        let at = read.span.start;
        (write.at > read.end && !read.returned)
            || (write.at < at
                && self.rounds.iter().any(|r| has(r, at) && has(r, write.at) && has(&both.span, r.start) && !has(r, declared)))
    }

    /// Mirrors `enterPart`.
    fn enter_part(&mut self, span: Span, waits: bool) {
        self.parts.push(Part { span, around: self.place.part, waits });
        self.place.part = self.parts.len() - 1;
    }

    /// The first read of each name, plain and live, that an assignment makes wrong.
    fn found(mut self) -> Vec<Found> {
        self.reads.sort_by_key(|r| r.span.start);
        self.writes.sort_by_key(|w| w.at);
        let mut seen: HashSet<(String, bool)> = HashSet::new();
        let mut out = Vec::new();
        for read in &self.reads {
            let key = (read.name.clone(), read.live);
            let Some([declared]) = self.bound.get(&read.name).map(Vec::as_slice) else { continue };
            if seen.contains(&key) {
                continue;
            }
            let write = self.writes.iter().find(|w| {
                self.concerns(w, read)
                    && if read.live {
                        self.is_before_mount(w, read, *declared)
                    } else {
                        self.is_later(w, read)
                    }
            });
            if let Some(w) = write {
                seen.insert(key);
                out.push(Found {
                    name: read.name.clone(),
                    read: read.span,
                    write: w.at,
                    live: read.live,
                    is_change: w.path.is_some(),
                });
            }
        }
        out
    }
}

impl<'a> Visit<'a> for Finder<'_, '_> {
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    fn visit_ts_type_alias_declaration(&mut self, _: &TSTypeAliasDeclaration<'a>) {}
    fn visit_ts_interface_declaration(&mut self, _: &TSInterfaceDeclaration<'a>) {}
    fn visit_ts_enum_declaration(&mut self, _: &TSEnumDeclaration<'a>) {}
    fn visit_ts_namespace_declaration(&mut self, _: &TSNamespaceDeclaration<'a>) {}

    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        self.bound.entry(it.name.to_string()).or_default().push(it.span.start);
        if self.in_let {
            self.lets.insert(it.name.to_string());
        }
    }
    fn visit_expression(&mut self, it: &Expression<'a>) {
        let outer = std::mem::replace(&mut self.in_let, false);
        walk::walk_expression(self, it);
        self.in_let = outer;
    }
    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        let is_let = matches!(it.kind, VariableDeclarationKind::Let | VariableDeclarationKind::Var);
        for d in &it.declarations {
            if let (BindingPattern::BindingIdentifier(id), Some(init)) = (&d.id, &d.init) {
                if let Some((start, _)) = function_start(init) {
                    self.function_names.insert(start, id.name.to_string());
                }
                if let (true, Some(made)) = (self.place.own, made_as(init)) {
                    self.made.insert(id.name.to_string(), made);
                }
            }
            let outer = std::mem::replace(&mut self.in_let, self.place.own && is_let);
            self.visit_binding_pattern(&d.id);
            self.in_let = outer;
            if let Some(init) = &d.init {
                self.visit_expression(init);
            }
        }
    }

    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        if it.is_typescript_syntax() {
            return;
        }
        let outer = self.enter_function(it.span.start, it.id.as_ref().map(|i| i.name.to_string()));
        walk::walk_function(self, it, flags);
        self.place = outer;
    }
    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        let outer = self.enter_function(it.span.start, None);
        walk::walk_arrow_function_expression(self, it);
        self.place = outer;
    }

    fn visit_return_statement(&mut self, it: &ReturnStatement<'a>) {
        let outer = std::mem::replace(&mut self.place.returned, self.place.own);
        walk::walk_return_statement(self, it);
        self.place.returned = outer;
    }

    fn visit_for_statement(&mut self, it: &ForStatement<'a>) {
        self.rounds.push(it.span);
        walk::walk_for_statement(self, it);
    }
    fn visit_while_statement(&mut self, it: &WhileStatement<'a>) {
        self.rounds.push(it.span);
        walk::walk_while_statement(self, it);
    }
    fn visit_do_while_statement(&mut self, it: &DoWhileStatement<'a>) {
        self.rounds.push(it.span);
        walk::walk_do_while_statement(self, it);
    }
    fn visit_for_in_statement(&mut self, it: &ForInStatement<'a>) {
        self.rounds.push(it.span);
        self.change(it.left.as_simple_assignment_target().and_then(root_of_target), it.span.start);
        self.with_write_at(it.span.start, |f| f.visit_for_statement_left(&it.left));
        self.visit_expression(&it.right);
        self.visit_statement(&it.body);
    }
    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        self.rounds.push(it.span);
        self.change(it.left.as_simple_assignment_target().and_then(root_of_target), it.span.start);
        self.with_write_at(it.span.start, |f| f.visit_for_statement_left(&it.left));
        self.visit_expression(&it.right);
        self.visit_statement(&it.body);
    }

    fn visit_assignment_expression(&mut self, it: &AssignmentExpression<'a>) {
        self.change(it.left.as_simple_assignment_target().and_then(root_of_target), it.span.start);
        self.with_write_at(it.span.start, |f| f.visit_assignment_target(&it.left));
        self.visit_expression(&it.right);
    }
    fn visit_update_expression(&mut self, it: &UpdateExpression<'a>) {
        self.change(root_of_target(&it.argument), it.span.start);
        self.with_write_at(it.span.start, |f| f.visit_simple_assignment_target(&it.argument));
    }
    fn visit_unary_expression(&mut self, it: &UnaryExpression<'a>) {
        if it.operator == UnaryOperator::Delete {
            self.change(root_of_member(unwrap_type_layers(&it.argument)), it.span.start);
        }
        walk::walk_unary_expression(self, it);
    }
    fn visit_simple_assignment_target(&mut self, it: &SimpleAssignmentTarget<'a>) {
        if let Some(id) = plain::simple_target_identifier(it) {
            self.write(id.name.as_str());
        }
        walk::walk_simple_assignment_target(self, it);
    }
    fn visit_assignment_target_property_identifier(&mut self, it: &AssignmentTargetPropertyIdentifier<'a>) {
        self.write(it.binding.name.as_str());
        walk::walk_assignment_target_property_identifier(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        let name = match &it.callee {
            Expression::Identifier(id) => {
                if !self.place.later {
                    self.calls.push((id.name.to_string(), it.span.start));
                }
                id.name.as_str()
            }
            Expression::StaticMemberExpression(m) => m.property.name.as_str(),
            Expression::PrivateFieldExpression(m) => m.field.name.as_str(),
            _ => "",
        };
        if let Some((start, false)) = function_start(unwrap_type_layers(&it.callee)) {
            self.at_once.insert(start);
        }
        let object = match unwrap_type_layers(&it.callee) {
            Expression::StaticMemberExpression(m) => Some(&m.object),
            Expression::PrivateFieldExpression(m) => Some(&m.object),
            _ => None,
        };
        let is_keys = |o: &Expression| {
            matches!(unwrap_type_layers(o), Expression::Identifier(id) if self.made.get(id.name.as_str()) == Some(&Made::Keys))
        };
        if CHANGES.contains(&name) || (CHANGES_KEYS.contains(&name) && object.is_some_and(is_keys)) {
            self.change(object.and_then(|o| root_of(o, "")), it.span.start);
        }
        if RUNS_AT_ONCE.contains(&name) {
            for arg in &it.arguments {
                if let Some((start, false)) = arg.as_expression().and_then(function_start) {
                    self.at_once.insert(start);
                    self.rounds.push(arg.span());
                }
            }
        }
        walk::walk_call_expression(self, it);
    }

    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        let outer = (self.place.jsx_end, self.place.built, self.place.in_template, self.place.part);
        self.place.jsx_end = outer.0.or(Some(it.span.end));
        self.place.built |= is_read_when_built(it, self.facts, self.ctx);
        // An element straight in a template is in it, too.
        if !outer.2 || is_component_element(it) {
            let at = if self.place.wrapped { None } else { template_built_at(it, self.facts, self.ctx) };
            self.place.in_template = at.is_some();
            if let Some(at) = at {
                self.enter_part(it.span, at == BuiltAt::Mount);
            }
        }
        walk::walk_jsx_element(self, it);
        (self.place.jsx_end, self.place.built, self.place.in_template, self.place.part) = outer;
    }
    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        let outer = (self.place.jsx_end, self.place.in_template);
        self.place.jsx_end = outer.0.or(Some(it.span.end));
        self.place.in_template = false;
        walk::walk_jsx_fragment(self, it);
        (self.place.jsx_end, self.place.in_template) = outer;
    }
    fn visit_jsx_attribute(&mut self, it: &JSXAttribute<'a>) {
        // A key is read where the JSX stands, on purpose.
        if matches!(&it.name, JSXAttributeName::Identifier(id) if id.name == "key") {
            return;
        }
        // A prop is a function in the output, unless it is only an element.
        if let Some(JSXAttributeValue::ExpressionContainer(c)) = &it.value {
            match &c.expression {
                JSXExpression::JSXElement(el) => return self.visit_jsx_element(el),
                JSXExpression::JSXFragment(f) => return self.visit_jsx_fragment(f),
                _ => {}
            }
        }
        walk::walk_jsx_attribute(self, it);
    }
    fn visit_jsx_expression_container(&mut self, it: &JSXExpressionContainer<'a>) {
        let outer = (self.place.in_template, self.place.part, self.place.wrapped);
        self.enter_part(it.span, !outer.0);
        self.place.wrapped |= !outer.0;
        self.place.in_template = false;
        if let (false, Some(end)) = (self.place.later, self.place.jsx_end) {
            let mut reads = Reads { ctx: self.ctx, names: Vec::new(), path: None, live: false };
            reads.visit_jsx_expression_container(it);
            let live = reads.live;
            if live || !self.place.built {
                let Place { returned, part, .. } = self.place;
                let found = reads.names.into_iter();
                self.reads.extend(found.map(|(name, span, path)| Read { name, span, path, end, live, part, returned }));
            }
        }
        walk::walk_jsx_expression_container(self, it);
        (self.place.in_template, self.place.part, self.place.wrapped) = outer;
    }
}

/// Runs a `Finder` over every component of the file.
struct Components<'c, 's> {
    ctx: &'c mut Ctx<'s>,
    facts: &'c LateFacts,
    found: Vec<Found>,
}

impl<'a> Visit<'a> for Components<'_, '_> {
    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        if it.is_function_declaration() && is_capitalized_fn_decl(it) {
            let mut finder = Finder::new(self.ctx, self.facts);
            finder.visit_formal_parameters(&it.params);
            if let Some(body) = &it.body {
                finder.visit_function_body(body);
            }
            self.found.extend(finder.found());
        }
        walk::walk_function(self, it, flags);
    }
    fn visit_variable_declarator(&mut self, it: &VariableDeclarator<'a>) {
        if matches!(&it.id, BindingPattern::BindingIdentifier(id) if is_capitalized(id.name.as_str())) {
            let mut finder = Finder::new(self.ctx, self.facts);
            match &it.init {
                Some(Expression::ArrowFunctionExpression(f)) => {
                    // Its parameters and its body, not the function: this one runs now.
                    walk::walk_arrow_function_expression(&mut finder, f);
                    self.found.extend(finder.found());
                }
                Some(Expression::FunctionExpression(f)) => {
                    finder.visit_formal_parameters(&f.params);
                    if let Some(body) = &f.body {
                        finder.visit_function_body(body);
                    }
                    self.found.extend(finder.found());
                }
                _ => {}
            }
        }
        walk::walk_variable_declarator(self, it);
    }
}

pub(crate) fn warn_read_once(program: &Program, ctx: &mut Ctx) {
    if !["let", "var", "const"].iter().any(|kind| ctx.source.contains(kind)) {
        return;
    }
    prepare_plain_calls(ctx);
    let facts = late_facts(ctx);
    let mut components = Components { ctx, facts: &facts, found: Vec::new() };
    components.visit_program(program);
    let mut found = components.found;
    found.sort_by_key(|f| f.read.start);
    for Found { name, read: span, write, live, is_change } in found {
        let line = ctx.line_index.locate(write).0;
        if live {
            let (what, advice) = if is_change {
                ("change", "Work the value out in a const above the JSX and show that one.")
            } else {
                ("assignment", "Copy it into a const above the JSX and read that one.")
            };
            ctx.warn(
                span,
                format!(
                    "[Pyreon] `{}` is read here when this content is mounted. The {} in line {} has run by then, so the page shows the last value. {}",
                    name, what, line, advice
                ),
                "variable-read-late",
            );
        } else {
            let (what, make, body) =
                if is_change { ("change", "signal or a store", "…") } else { ("assignment", "signal", name.as_str()) };
            ctx.warn(
                span,
                format!(
                    "[Pyreon] `{}` is read once here, so the {} in line {} does not reach the page. Make it a {}, or, if this content is mounted after the {}, read it in a function: {{() => {}}}.",
                    name, what, line, make, what, body
                ),
                "variable-read-once",
            );
        }
    }
}
