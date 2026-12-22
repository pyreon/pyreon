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
