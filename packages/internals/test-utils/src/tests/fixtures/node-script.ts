/** Run by `server-helpers.test.ts`. */
const { chunk } = await import('./node-script-chunk')
// oxlint-disable-next-line no-console
console.log(JSON.stringify({ chunk, window: typeof window }))
