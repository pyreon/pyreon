//! Which handlers of the runtime does a module need for its form controls? Mirrors
//! `controls.ts`, where the rule is explained.

use std::borrow::Cow;

use oxc_ast::ast::*;
use oxc_ast_visit::{walk, Visit};
use rustc_hash::FxHashMap;

use crate::{is_component_name, js_text, jsx_attr_name, unwrap_value_layers};

/// The value of a prop as it is written.
#[derive(Clone, Copy)]
enum Value<'b, 'a> {
    Absent,
    Text(&'b StringLiteral<'a>),
    Expression(&'b Expression<'a>),
    Other,
}

/// A prop as it is written. The name is `None` for a spread.
struct Written<'b, 'a> {
    name: Option<Cow<'b, str>>,
    value: Value<'b, 'a>,
}

const SPREAD: Written<'static, 'static> = Written { name: None, value: Value::Absent };

/// Mirrors `FIELDS`.
const FIELDS: [&str; 3] = ["select", "input", "textarea"];

/// Mirrors `FIELD_COMPONENTS`.
fn is_field_component(name: &str) -> bool {
    matches!(name, "Field" | "Playground" | "Select" | "Toggle")
}

/// The name in `import { name as other }`, `None` for one in quotes.
fn plain_name<'b>(name: &'b ModuleExportName) -> Option<&'b str> {
    match name {
        ModuleExportName::IdentifierName(n) => Some(n.name.as_str()),
        ModuleExportName::IdentifierReference(n) => Some(n.name.as_str()),
        ModuleExportName::StringLiteral(_) => None,
    }
}

/// Mirrors `TAKES_TAG`.
fn takes_tag(name: &str) -> Option<&'static str> {
    ["h", "styled", "kinetic"].into_iter().find(|f| *f == name)
}

/// Mirrors `attributesOf`.
fn attributes_of<'b, 'a>(opening: &'b JSXOpeningElement<'a>) -> Vec<Written<'b, 'a>> {
    opening
        .attributes
        .iter()
        .map(|item| {
            let JSXAttributeItem::Attribute(attr) = item else { return SPREAD };
            let value = match &attr.value {
                None => Value::Absent,
                Some(JSXAttributeValue::StringLiteral(text)) => Value::Text(text),
                Some(JSXAttributeValue::ExpressionContainer(c)) => c.expression.as_expression().map_or(Value::Other, Value::Expression),
                Some(_) => Value::Other,
            };
            Written { name: Some(jsx_attr_name(&attr.name)), value }
        })
        .collect()
}

/// Mirrors `propertiesOf`.
fn properties_of<'b, 'a>(object: &'b ObjectExpression<'a>) -> Vec<Written<'b, 'a>> {
    object
        .properties
        .iter()
        .map(|item| match item {
            ObjectPropertyKind::ObjectProperty(p) if !p.computed => Written {
                name: Some(match &p.key {
                    PropertyKey::StaticIdentifier(id) => Cow::Borrowed(id.name.as_str()),
                    PropertyKey::StringLiteral(s) => js_text(s.value),
                    _ => Cow::Borrowed(""),
                }),
                value: Value::Expression(&p.value),
            },
            _ => SPREAD,
        })
        .collect()
}

/// Mirrors `propsOf`.
fn props_of<'b, 'a>(argument: Option<&'b Argument<'a>>) -> Vec<Written<'b, 'a>> {
    let Some(argument) = argument else { return Vec::new() };
    match argument.as_expression().map(unwrap_value_layers) {
        Some(Expression::NullLiteral(_)) => Vec::new(),
        Some(Expression::ObjectExpression(object)) => properties_of(object),
        _ => vec![SPREAD],
    }
}

/// The text of a string literal, `""` for a number, `None` for anything that can
/// change. Mirrors `literalText`.
fn literal_text<'b>(value: Value<'b, '_>) -> Option<Cow<'b, str>> {
    let expr = match value {
        Value::Absent => return Some("".into()),
        Value::Text(text) => return Some(js_text(text.value)),
        Value::Other => return None,
        Value::Expression(expr) => unwrap_value_layers(expr),
    };
    match expr {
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

/// Mirrors `canName`.
fn can_name(value: Value, control: &str) -> bool {
    if let Value::Expression(expr) = value {
        match unwrap_value_layers(expr) {
            Expression::ConditionalExpression(e) => {
                return can_name(Value::Expression(&e.consequent), control) || can_name(Value::Expression(&e.alternate), control);
            }
            Expression::LogicalExpression(e) => {
                return can_name(Value::Expression(&e.left), control) || can_name(Value::Expression(&e.right), control);
            }
            _ => {}
        }
    }
    literal_text(value).is_some_and(|text| text == control)
}

/// `visible() ? 'text' : 'password'`: both take any text. Mirrors `isPasswordToggle`.
fn is_password_toggle(value: Value) -> bool {
    let takes_any_text = |side: &Expression| {
        matches!(unwrap_value_layers(side), Expression::StringLiteral(s) if matches!(&*js_text(s.value), "text" | "password"))
    };
    let Value::Expression(expr) = value else { return false };
    matches!(unwrap_value_layers(expr), Expression::ConditionalExpression(c)
        if takes_any_text(&c.consequent) && takes_any_text(&c.alternate))
}

/// Mirrors `hasLimits`.
fn has_limits(props: &[Written]) -> bool {
    let mut has_value = false;
    let mut is_range = false;
    let mut is_type_open = false;
    let mut is_limit_open = false;
    for prop in props {
        let Some(name) = prop.name.as_deref() else {
            has_value = true;
            is_limit_open = true;
            continue;
        };
        if matches!(name, "value" | "defaultValue") {
            has_value = true;
        }
        if !matches!(name, "type" | "min" | "max" | "step") {
            continue;
        }
        let text = literal_text(prop.value);
        if text.is_none() || has_value {
            is_limit_open = true;
        }
        if name == "type" {
            is_type_open = text.is_none() && !is_password_toggle(prop.value);
            is_range = text.is_some_and(|t| t.eq_ignore_ascii_case("range"));
        }
    }
    has_value && (is_type_open || (is_range && is_limit_open))
}

/// Mirrors `isRange`.
fn is_range(props: &[Written], open: bool) -> bool {
    let Some(prop) = props.iter().rfind(|p| p.name.as_deref() == Some("type")) else { return false };
    match literal_text(prop.value) {
        None => open && !is_password_toggle(prop.value),
        Some(text) => text.eq_ignore_ascii_case("range"),
    }
}

/// Mirrors `holdsTag`.
fn holds_tag(props: &[Written], control: &str) -> bool {
    props
        .iter()
        .any(|p| matches!(p.name.as_deref(), Some("tag" | "as" | "component")) && can_name(p.value, control))
}

/// Mirrors `findControls`.
#[derive(Default)]
pub(crate) struct Controls<'a> {
    /// The local names of the functions that take a tag, with their own.
    functions: FxHashMap<&'a str, &'static str>,
    needs_options: bool,
    needs_limits: bool,
    has_field: bool,
}

impl<'a> Controls<'a> {
    pub(crate) fn find(program: &Program<'a>) -> Self {
        let mut controls = Self::default();
        for statement in &program.body {
            let Statement::ImportDeclaration(import) = statement else { continue };
            for specifier in import.specifiers.iter().flatten() {
                let ImportDeclarationSpecifier::ImportSpecifier(s) = specifier else { continue };
                let ModuleExportName::IdentifierName(imported) = &s.imported else { continue };
                if let Some(function) = takes_tag(imported.name.as_str()) {
                    controls.functions.insert(s.local.name.as_str(), function);
                }
            }
        }
        controls.visit_program(program);
        controls
    }

    /// The functions of `@pyreon/runtime-dom` the module has to call.
    pub(crate) fn hooks(&self) -> Vec<&'static str> {
        [
            (self.needs_options, "trackSelectOptions"),
            (self.needs_limits, "trackInputLimits"),
            (self.has_field, "trackVisitorChanges"),
        ]
        .into_iter()
        .filter_map(|(is_needed, hook)| is_needed.then_some(hook))
        .collect()
    }

    fn function(&self, name: &str) -> Option<&'static str> {
        self.functions.get(name).copied().or_else(|| takes_tag(name))
    }

    /// An element or a component with all its props.
    fn element(&mut self, is_tag: impl Fn(&str) -> bool, is_component: bool, props: &[Written]) {
        self.has_field |= FIELDS.into_iter().any(&is_tag);
        self.needs_options |= is_tag("select") && props.iter().any(|p| matches!(p.name.as_deref(), None | Some("value")));
        self.needs_limits |= (is_tag("input") || (is_component && is_range(props, false))) && has_limits(props);
    }

    /// A component that is made from a tag and gets its props, or more of them, later.
    fn component(&mut self, is_tag: impl Fn(&str) -> bool, props: &[Written]) {
        self.has_field |= FIELDS.into_iter().any(&is_tag);
        self.needs_options |= is_tag("select");
        self.needs_limits |= is_tag("input") && is_range(props, true);
    }
}

impl<'a> Visit<'a> for Controls<'a> {
    fn visit_jsx_opening_element(&mut self, it: &JSXOpeningElement<'a>) {
        let props = attributes_of(it);
        let tag = match &it.name {
            JSXElementName::Identifier(name) => name.name.as_str(),
            _ => "",
        };
        self.element(|control| tag == control || holds_tag(&props, control), is_component_name(&it.name), &props);
        self.has_field |= matches!(&it.name, JSXElementName::MemberExpression(m) if is_field_component(m.property.name.as_str()));
        walk::walk_jsx_opening_element(self, it);
    }

    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        self.has_field |= it.source.value.starts_with("@pyreon/")
            && it.specifiers.iter().flatten().any(|s| match s {
                ImportDeclarationSpecifier::ImportSpecifier(s) => plain_name(&s.imported).is_some_and(is_field_component),
                ImportDeclarationSpecifier::ImportDefaultSpecifier(s) => is_field_component(s.local.name.as_str()),
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(s) => is_field_component(s.local.name.as_str()),
            });
    }

    fn visit_export_from_declaration(&mut self, it: &ExportFromDeclaration<'a>) {
        self.has_field |= it.source.value.starts_with("@pyreon/")
            && it.specifiers.iter().any(|s| plain_name(&s.local).is_some_and(is_field_component));
    }

    fn visit_object_expression(&mut self, it: &ObjectExpression<'a>) {
        let props = properties_of(it);
        self.component(|control| holds_tag(&props, control), &props);
        walk::walk_object_expression(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if let Expression::Identifier(callee) = &it.callee {
            let tag = it.arguments.first().and_then(|a| a.as_expression()).map_or(Value::Other, Value::Expression);
            match self.function(callee.name.as_str()) {
                Some("h") => {
                    self.element(|control| can_name(tag, control), literal_text(tag).is_none(), &props_of(it.arguments.get(1)));
                }
                Some(_) => self.component(|control| can_name(tag, control), &[]),
                None => {}
            }
        }
        walk::walk_call_expression(self, it);
    }

    fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        if matches!(&it.object, Expression::Identifier(id) if self.function(id.name.as_str()) == Some("styled")) {
            self.component(|control| it.property.name == control, &[]);
        }
        walk::walk_static_member_expression(self, it);
    }
}
