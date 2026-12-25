//! Is an element in a variable shown in HTML only, though the component stands in an
//! `<svg>`? Mirrors `shown-in-html.ts`, where the rule is explained.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use oxc_ast::ast::*;
use oxc_ast_visit::{walk, Visit};

use crate::taken_values::{method_of, taken_values, TakenValues};
use crate::{children_foreign, is_breakout_tag, is_shared_tag, jsx_tag_name, unwrap_type_layers, Ctx};

/// Variables are known by where they are declared.
#[derive(Default)]
pub(crate) struct ShownInHtml {
    /// The variable of an element, by where the element starts.
    kept: HashMap<u32, u32>,
    in_html: HashSet<u32>,
    elsewhere: HashSet<u32>,
}

/// Where the elements start that `value` can be. Mirrors `elementsOf`.
fn elements_of(value: &Expression, out: &mut Vec<u32>) {
    match unwrap_type_layers(value) {
        Expression::JSXElement(el) => out.push(el.span.start),
        Expression::ArrayExpression(list) => {
            for item in list.elements.iter().filter_map(|item| item.as_expression()) {
                elements_of(item, out);
            }
        }
        Expression::ConditionalExpression(e) => {
            elements_of(&e.consequent, out);
            elements_of(&e.alternate, out);
        }
        Expression::LogicalExpression(e) => {
            elements_of(&e.left, out);
            elements_of(&e.right, out);
        }
        Expression::CallExpression(call) => rows_of(call, out),
        Expression::ChainExpression(chain) => match &chain.expression {
            ChainElement::CallExpression(call) => rows_of(call, out),
            ChainElement::TSNonNullExpression(e) => elements_of(&e.expression, out),
            _ => {}
        },
        _ => {}
    }
}

fn rows_of(call: &CallExpression, out: &mut Vec<u32>) {
    if !matches!(method_of(&call.callee), Some(("map", _))) {
        return;
    }
    let body = match call.arguments.first() {
        Some(Argument::ArrowFunctionExpression(row)) => {
            if let Some(value) = row.get_expression() {
                return elements_of(value, out);
            }
            row.get_function_body()
        }
        Some(Argument::FunctionExpression(row)) => row.body.as_deref(),
        _ => None,
    };
    for line in body.iter().flat_map(|body| &body.statements) {
        if let Statement::ReturnStatement(line) = line {
            if let Some(value) = &line.argument {
                elements_of(value, out);
            }
        }
    }
}

struct Walker<'v> {
    out: ShownInHtml,
    variables: &'v TakenValues,
    /// It is not known to be in HTML.
    is_foreign: bool,
}

impl Walker<'_> {
    /// Mirrors `walkCondition`: a variable that is only asked whether it is there is not shown.
    fn visit_condition<'a>(&mut self, condition: &Expression<'a>) {
        match unwrap_type_layers(condition) {
            Expression::Identifier(_) => {}
            Expression::LogicalExpression(e) => {
                self.visit_condition(&e.left);
                self.visit_condition(&e.right);
            }
            other => self.visit_expression(other),
        }
    }
}

impl<'a> Visit<'a> for Walker<'_> {
    fn visit_ts_type(&mut self, _: &TSType<'a>) {}
    fn visit_ts_type_annotation(&mut self, _: &TSTypeAnnotation<'a>) {}
    fn visit_ts_type_parameter_declaration(&mut self, _: &TSTypeParameterDeclaration<'a>) {}
    fn visit_ts_type_parameter_instantiation(&mut self, _: &TSTypeParameterInstantiation<'a>) {}
    fn visit_ts_type_alias_declaration(&mut self, _: &TSTypeAliasDeclaration<'a>) {}
    fn visit_ts_interface_declaration(&mut self, _: &TSInterfaceDeclaration<'a>) {}
    fn visit_ts_enum_declaration(&mut self, _: &TSEnumDeclaration<'a>) {}
    fn visit_jsx_element_name(&mut self, _: &JSXElementName<'a>) {}

    fn visit_variable_declarator(&mut self, it: &VariableDeclarator<'a>) {
        if let (BindingPattern::BindingIdentifier(id), Some(init)) = (&it.id, &it.init) {
            let mut elements = Vec::new();
            elements_of(init, &mut elements);
            if !elements.is_empty() && self.variables.keeps_value(&id.name, id.span.start) {
                self.out.kept.extend(elements.iter().map(|start| (*start, id.span.start)));
            }
        }
        walk::walk_variable_declarator(self, it);
    }
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        if let Some(variable) = self.variables.declared_at(&it.name, it.span.start) {
            let uses = if self.is_foreign { &mut self.out.elsewhere } else { &mut self.out.in_html };
            uses.insert(variable);
        }
    }
    fn visit_logical_expression(&mut self, it: &LogicalExpression<'a>) {
        if it.operator == LogicalOperator::And {
            self.visit_condition(&it.left);
        } else {
            self.visit_expression(&it.left);
        }
        self.visit_expression(&it.right);
    }
    fn visit_conditional_expression(&mut self, it: &ConditionalExpression<'a>) {
        self.visit_condition(&it.test);
        self.visit_expression(&it.consequent);
        self.visit_expression(&it.alternate);
    }
    fn visit_if_statement(&mut self, it: &IfStatement<'a>) {
        self.visit_condition(&it.test);
        self.visit_statement(&it.consequent);
        if let Some(alternate) = &it.alternate {
            self.visit_statement(alternate);
        }
    }
    fn visit_unary_expression(&mut self, it: &UnaryExpression<'a>) {
        if it.operator == UnaryOperator::LogicalNot {
            self.visit_condition(&it.argument);
        } else {
            self.visit_expression(&it.argument);
        }
    }
    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        self.visit_jsx_opening_element(&it.opening_element);
        let outer = self.is_foreign;
        let tag = jsx_tag_name(it);
        // A `<div>` is HTML wherever it stands. A `<font>` goes with its place.
        let is_html = is_breakout_tag(tag) && !is_shared_tag(tag);
        self.is_foreign = children_foreign(it, tag, outer && !is_html);
        for child in &it.children {
            self.visit_jsx_child(child);
        }
        self.is_foreign = outer;
    }
}

/// Is `el` in a variable that is shown in HTML only? Mirrors jsx.ts `isShownInHtml`.
pub(crate) fn is_shown_in_html(el: &JSXElement, ctx: &mut Ctx) -> bool {
    if ctx.shown_in_html.is_none() {
        let variables = taken_values(ctx);
        let mut walker = Walker { out: ShownInHtml::default(), variables: &variables, is_foreign: true };
        walker.visit_program(ctx.program);
        ctx.shown_in_html = Some(Rc::new(walker.out));
    }
    ctx.shown_in_html.as_ref().is_some_and(|facts| {
        let variable = facts.kept.get(&el.span.start);
        variable.is_some_and(|v| facts.in_html.contains(v) && !facts.elsewhere.contains(v))
    })
}
