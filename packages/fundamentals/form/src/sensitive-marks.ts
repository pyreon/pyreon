/**
 * The fields bound through `registerSensitive` (`@pyreon/form/sensitive`),
 * keyed by their `FieldState` object. A `WeakSet`, so a field that is
 * unregistered or a form that is gone leaves no entry behind.
 *
 * Two readers:
 *  - `formEcho` (`@pyreon/form/echo`) never echoes a marked field, so a secret
 *    is never read from a failed post and never reaches the hydration data;
 *  - the core's dev-only password warning skips a marked field.
 */
export const sensitiveFields: WeakSet<object> = /* @__PURE__ */ new WeakSet()

/**
 * The fields `formEcho` filled with a posted value. `registerSensitive` throws
 * for a field in here: a field echoed first and marked secret second already
 * put its posted value in the page, so the order is an error, not a warning.
 */
export const echoedFields: WeakSet<object> = /* @__PURE__ */ new WeakSet()
