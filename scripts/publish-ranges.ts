/**
 * How a `workspace:` range is written into a PUBLISHED manifest: always as
 * the exact version, in every dependency field.
 *
 * All our packages ship together, in one version, and call each other's
 * internals and compiler-emitted helpers (`_rp`, `_tpl`, …). Many also hold
 * state a process may have once. A range such as `^0.60.0` between two of
 * them lets an installer keep one package and raise the other, and the raised
 * one then brings its own copy of a third.
 *
 * - `dependencies` / `optionalDependencies`: a project that sets one of our
 *   packages to a version gets that version of what it brings.
 * - `peerDependencies`: exact too. A peer is what the project itself installs,
 *   and one from another release does not fit. With an exact peer the package
 *   manager can report that; with a range it stays silent.
 * - `devDependencies`: nobody installs them from a published package, so they
 *   need no rule of their own.
 *
 * What a scaffolder writes into a user's project (`PYREON_DEP_RANGE` in
 * create-zero and create-multiplatform) is not a `workspace:` range and does
 * not come through here: an app keeps `^X.Y.Z`, so an update raises all of our
 * packages.
 */
export function publishedRange(range: string, targetVersion: string): string {
  return range.startsWith('workspace:') ? targetVersion : range
}
