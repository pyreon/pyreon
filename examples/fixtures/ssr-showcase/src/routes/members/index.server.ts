/** Server-only data behind `members/_layout.tsx`'s gate. */
export async function serverLoader() {
  return { secret: 'MEMBERS_SENTINEL_r8w2' }
}
