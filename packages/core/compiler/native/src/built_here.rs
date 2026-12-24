//! Is an element built where its JSX stands, and not at its mount? Mirrors `built-here.ts`,
//! where the rule is explained.

use std::collections::HashMap;
use std::rc::Rc;

use oxc_ast::ast::*;
use oxc_ast_visit::{walk, Visit};
use oxc_span::Span;
use oxc_syntax::scope::ScopeFlags;

use crate::read_once::{has, CHANGES};
use crate::taken_values::{method_of, TakenValues};
use crate::{is_component_element, is_dynamic, is_plain_call, jsx_expr_as_expression, unwrap_type_layers, Ctx};

/// Mirrors `isHandler`.
fn is_handler(attribute: &JSXAttribute) -> bool {
    let JSXAttributeName::Identifier(name) = &attribute.name else { return false };
    name.name.strip_prefix("on").is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_uppercase()))
}

fn is_ref(attribute: &JSXAttribute) -> bool {
    matches!(&attribute.name, JSXAttributeName::Identifier(name) if name.name == "ref")
}

/// `onClick={() => …}`: the function. Mirrors `handlerOf`.
fn handler_of(attribute: &JSXAttribute) -> Option<Span> {
    let Some(JSXAttributeValue::ExpressionContainer(c)) = &attribute.value else { return None };
    match unwrap_type_layers(jsx_expr_as_expression(&c.expression)?) {
        Expression::ArrowFunctionExpression(f) if is_handler(attribute) => Some(f.span),
        Expression::FunctionExpression(f) if is_handler(attribute) => Some(f.span),
        _ => None,
    }
}

fn is_signal(id: &IdentifierReference, variables: &TakenValues) -> bool {
    variables.is_signal(id.name.as_str(), id.span.start)
}

/// Mirrors `isCall`, for a `CallExpression`.
fn is_call(call: &CallExpression, variables: &TakenValues, ctx: &Ctx) -> bool {
    if matches!(&call.callee, Expression::Identifier(id) if is_signal(id, variables)) {
        return false;
    }
    // `{path.pop()}` changes the list for everybody who reads it.
    !is_plain_call(call, ctx) || method_of(&call.callee).is_some_and(|(method, _)| CHANGES.contains(&method))
}

// ── What an element shows ────────────────────────────────────────────────────

/// Is everything known that the element shows? The list is closed, see `built-here.ts`.
/// Mirrors `isKnown`.
pub(crate) fn is_known_element(el: &JSXElement, variables: &TakenValues, ctx: &mut Ctx) -> bool {
    let is_component = is_component_element(el);
    el.opening_element.attributes.iter().all(|a| is_known_attribute(a, is_component, variables, ctx))
        && are_known_children(&el.children, variables, ctx)
}

fn are_known_children(children: &[JSXChild], variables: &TakenValues, ctx: &mut Ctx) -> bool {
    children.iter().all(|child| match child {
        JSXChild::Text(_) => true,
        JSXChild::Element(el) => is_known_element(el, variables, ctx),
        JSXChild::Fragment(f) => are_known_children(&f.children, variables, ctx),
        JSXChild::ExpressionContainer(c) => is_known_container(c, variables, ctx),
        JSXChild::Spread(_) => false,
    })
}

fn is_known_container(c: &JSXExpressionContainer, variables: &TakenValues, ctx: &mut Ctx) -> bool {
    jsx_expr_as_expression(&c.expression).is_none_or(|e| is_known(e, variables, ctx))
}

fn is_known(e: &Expression, variables: &TakenValues, ctx: &mut Ctx) -> bool {
    match unwrap_type_layers(e) {
        Expression::StringLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::BigIntLiteral(_)
        | Expression::RegExpLiteral(_) => true,
        Expression::Identifier(id) => {
            id.name == "undefined" || is_signal(id, variables) || variables.is_fixed(&id.name, id.span.start)
        }
        Expression::CallExpression(call) => {
            let is_read = matches!(&call.callee, Expression::Identifier(id) if is_signal(id, variables));
            is_read && !call.optional && call.arguments.is_empty()
        }
        Expression::TemplateLiteral(t) => t.expressions.iter().all(|e| is_known(e, variables, ctx)),
        Expression::BinaryExpression(b) => is_known(&b.left, variables, ctx) && is_known(&b.right, variables, ctx),
        Expression::LogicalExpression(l) => is_known(&l.left, variables, ctx) && is_known(&l.right, variables, ctx),
        Expression::ConditionalExpression(c) => {
            is_known(&c.test, variables, ctx) && is_known(&c.consequent, variables, ctx) && is_known(&c.alternate, variables, ctx)
        }
        Expression::UnaryExpression(u) => is_known(&u.argument, variables, ctx),
        Expression::ArrayExpression(a) => {
            a.elements.iter().all(|e| e.as_expression().is_some_and(|e| is_known(e, variables, ctx)))
        }
        Expression::ObjectExpression(o) => o.properties.iter().all(|p| match p {
            ObjectPropertyKind::ObjectProperty(p) => !p.computed && is_known(&p.value, variables, ctx),
            ObjectPropertyKind::SpreadProperty(_) => false,
        }),
        Expression::JSXElement(el) => is_known_element(el, variables, ctx),
        Expression::JSXFragment(f) => are_known_children(&f.children, variables, ctx),
        _ => false,
    }
}

/// Mirrors `isKnownAttribute`.
fn is_known_attribute(a: &JSXAttributeItem, of_component: bool, variables: &TakenValues, ctx: &mut Ctx) -> bool {
    let attribute = match a {
        JSXAttributeItem::SpreadAttribute(s) => return is_known(&s.argument, variables, ctx),
        JSXAttributeItem::Attribute(a) => a,
    };
    match &attribute.value {
        None | Some(JSXAttributeValue::StringLiteral(_)) => true,
        Some(JSXAttributeValue::Element(el)) => is_known_element(el, variables, ctx),
        Some(JSXAttributeValue::Fragment(f)) => are_known_children(&f.children, variables, ctx),
        Some(JSXAttributeValue::ExpressionContainer(c)) => {
            let Some(e) = jsx_expr_as_expression(&c.expression) else { return true };
            // It is called later, whatever the element shows.
            handler_of(attribute).is_some()
                || ((is_handler(attribute) || is_ref(attribute)) && matches!(unwrap_type_layers(e), Expression::Identifier(_)))
                || is_known(e, variables, ctx)
                || (of_component && is_given(e, ctx))
        }
    }
}

/// A component gets `item` or `item.name` where the JSX stands, as from `h()`, when it is not
/// live. Mirrors `isGiven`.
fn is_given(e: &Expression, ctx: &mut Ctx) -> bool {
    let value = unwrap_type_layers(e);
    matches!(
        value,
        Expression::Identifier(_)
            | Expression::StaticMemberExpression(_)
            | Expression::ComputedMemberExpression(_)
            | Expression::PrivateFieldExpression(_)
    ) && !is_dynamic(value, ctx)
}

// ── In the file ──────────────────────────────────────────────────────────────

/// One element of the file. Mirrors `Element`.
#[derive(Clone, Copy)]
struct Element {
    call: Option<u32>,
    places: bool,
}

/// What the elements of the file call and place. By where they start.
pub(crate) struct Elements {
    elements: HashMap<u32, Element>,
    /// The outermost functions, and where the first element in them ends that has a call.
    tops: Vec<(Span, Option<u32>)>,
}

/// Mirrors `visit`. `top`: an index of `tops`, where the first one is the program.
struct Walker<'c, 's> {
    out: Elements,
    ctx: &'c Ctx<'s>,
    variables: Rc<TakenValues>,
    calls: Vec<(u32, Option<u32>)>,
    placed: usize,
    top: usize,
    handler: Option<u32>,
    is_in_slot: bool,
    /// `format` in `{format(rows)}`.
    callee: Option<u32>,
}

impl Walker<'_, '_> {
    fn call(&mut self, span: Span) {
        self.calls.push((span.start, self.handler));
    }
    fn in_slot(&mut self, is_in_slot: bool, visit: impl FnOnce(&mut Self)) {
        let outer = std::mem::replace(&mut self.is_in_slot, is_in_slot);
        visit(self);
        self.is_in_slot = outer;
    }
    fn in_function(&mut self, span: Span, visit: impl FnOnce(&mut Self)) {
        let outer = self.top;
        if outer == 0 {
            self.top = self.out.tops.len();
            self.out.tops.push((span, None));
        }
        visit(self);
        self.top = outer;
    }
    fn in_element(&mut self, span: Span, visit: impl FnOnce(&mut Self)) {
        let (calls, placed) = (self.calls.len(), self.placed);
        visit(self);
        let is_own = |handler: &Option<u32>| !handler.is_some_and(|at| has(&span, at));
        let call = self.calls[calls..].iter().filter(|(_, handler)| is_own(handler)).map(|(at, _)| *at).min();
        self.out.elements.insert(span.start, Element { call, places: self.placed > placed });
        if call.is_some() {
            let first = &mut self.out.tops[self.top].1;
            *first = Some(first.map_or(span.end, |end| end.min(span.end)));
        }
    }
}

impl<'a> Visit<'a> for Walker<'_, '_> {
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_annotation(&mut self, _: &TSTypeAnnotation<'a>) {}
    fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    fn visit_ts_type_parameter_instantiation(&mut self, _: &TSTypeParameterInstantiation<'a>) {}
    fn visit_ts_type_alias_declaration(&mut self, _: &TSTypeAliasDeclaration<'a>) {}
    fn visit_ts_interface_declaration(&mut self, _: &TSInterfaceDeclaration<'a>) {}
    fn visit_ts_class_implements(&mut self, _: &TSClassImplements<'a>) {}
    fn visit_ts_enum_declaration(&mut self, _: &TSEnumDeclaration<'a>) {}
    fn visit_ts_instantiation_expression(&mut self, _: &TSInstantiationExpression<'a>) {}
    fn visit_jsx_element_name(&mut self, _: &JSXElementName<'a>) {}

    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        let at = it.span.start;
        if self.is_in_slot && self.callee != Some(at) && self.variables.is_own(it.name.as_str(), at) {
            self.placed += 1;
        }
    }
    fn visit_formal_parameters(&mut self, it: &FormalParameters<'a>) {
        self.in_slot(false, |w| walk::walk_formal_parameters(w, it));
    }
    fn visit_binding_pattern(&mut self, it: &BindingPattern<'a>) {
        self.in_slot(false, |w| walk::walk_binding_pattern(w, it));
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if is_call(it, &self.variables, self.ctx) {
            self.call(it.span);
        }
        if let Expression::Identifier(id) = &it.callee {
            self.callee = Some(id.span.start);
        }
        walk::walk_call_expression(self, it);
    }
    fn visit_new_expression(&mut self, it: &NewExpression<'a>) {
        self.call(it.span);
        walk::walk_new_expression(self, it);
    }
    fn visit_tagged_template_expression(&mut self, it: &TaggedTemplateExpression<'a>) {
        self.call(it.span);
        walk::walk_tagged_template_expression(self, it);
    }
    fn visit_assignment_expression(&mut self, it: &AssignmentExpression<'a>) {
        self.call(it.span);
        walk::walk_assignment_expression(self, it);
    }
    fn visit_update_expression(&mut self, it: &UpdateExpression<'a>) {
        self.call(it.span);
        walk::walk_update_expression(self, it);
    }
    fn visit_await_expression(&mut self, it: &AwaitExpression<'a>) {
        self.call(it.span);
        walk::walk_await_expression(self, it);
    }
    fn visit_yield_expression(&mut self, it: &YieldExpression<'a>) {
        self.call(it.span);
        walk::walk_yield_expression(self, it);
    }
    fn visit_import_expression(&mut self, it: &ImportExpression<'a>) {
        self.call(it.span);
        walk::walk_import_expression(self, it);
    }
    fn visit_unary_expression(&mut self, it: &UnaryExpression<'a>) {
        if it.operator == UnaryOperator::Delete {
            self.call(it.span);
        }
        walk::walk_unary_expression(self, it);
    }

    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        if !it.is_typescript_syntax() {
            self.in_function(it.span, |w| walk::walk_function(w, it, flags));
        }
    }
    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.in_function(it.span, |w| walk::walk_arrow_function_expression(w, it));
    }

    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        self.in_element(it.span, |w| walk::walk_jsx_element(w, it));
    }
    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        self.in_element(it.span, |w| walk::walk_jsx_fragment(w, it));
    }
    fn visit_jsx_attribute(&mut self, it: &JSXAttribute<'a>) {
        let outer = self.handler;
        self.handler = handler_of(it).map(|span| span.start).or(outer);
        self.in_slot(false, |w| walk::walk_jsx_attribute(w, it));
        self.handler = outer;
    }
    fn visit_jsx_child(&mut self, it: &JSXChild<'a>) {
        let is_slot = self.is_in_slot || matches!(it, JSXChild::ExpressionContainer(_));
        self.in_slot(is_slot, |w| walk::walk_jsx_child(w, it));
    }
}

impl Elements {
    /// After `prepare_plain_calls`.
    pub(crate) fn new(program: &Program, variables: Rc<TakenValues>, ctx: &Ctx) -> Self {
        let mut walker = Walker {
            out: Elements { elements: HashMap::new(), tops: vec![(program.span, None)] },
            ctx,
            variables,
            calls: Vec::new(),
            placed: 0,
            top: 0,
            handler: None,
            is_in_slot: false,
            callee: None,
        };
        walker.visit_program(program);
        walker.out
    }

    /// Mirrors `firstCall`. `jsx`: where it starts.
    pub(crate) fn first_call(&self, jsx: u32) -> Option<u32> {
        self.elements.get(&jsx)?.call
    }

    /// Mirrors `placesCallsAbove`.
    pub(crate) fn places_calls_above(&self, jsx: u32) -> bool {
        let is_placing = self.elements.get(&jsx).is_some_and(|e| e.places);
        let (_, first) = self.tops.iter().skip(1).find(|(span, _)| has(span, jsx)).unwrap_or(&self.tops[0]);
        is_placing && first.is_some_and(|end| end <= jsx)
    }
}
