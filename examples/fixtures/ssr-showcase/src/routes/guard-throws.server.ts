/** Server-only data behind `guard-throws.ts`'s throwing guard (see that file). */
export async function serverLoader() {
  return { secret: 'GUARD_DATA_SENTINEL_w2c5' }
}
