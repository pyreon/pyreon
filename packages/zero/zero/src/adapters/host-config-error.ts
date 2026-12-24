/**
 * The host's files cannot say what the app's config asks for (a `frame` list
 * beside an own policy, a glob the host has no pattern for). It stops the build
 * however the adapter was chosen: the deploy would not have those headers.
 */
export class HostConfigError extends Error {
  override name = 'HostConfigError'
}
