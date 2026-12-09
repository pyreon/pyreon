// A tiny schema library with a plugin hook, standing in for zod + zod-openapi.
export const z = {
  extended: false,
  sort(allowed: string[]) {
    return (v: string | undefined): string => (v !== undefined && allowed.includes(v) ? v : (allowed[0] ?? ''))
  },
}
