// ─── response-hooks.ts ──────────────────────────────────────────────────────
//
// Internal: lets a middleware act on the FINAL response of its request
// (compression #4992, the request logger #4997). The registry lives in
// `@pyreon/server` (`@pyreon/server/internal`) so `createHandler` runs the
// hooks too: a middleware registered on a plain `createHandler` sees its
// response exactly as under zero's `createServer` and `zero dev`. Zero claims
// the request at its OUTERMOST layer (`createServer`, the dev pipeline), so
// the handlers it composes leave the hooks alone and they run once, after ISR
// and `og:image` injection. See `@pyreon/server`'s `response-hooks.ts`.
export {
  applyResponseHooks,
  claimResponseHooks,
  onResponse,
  recordResponseError,
  withResponseHooks,
} from '@pyreon/server/internal'
export type { ResponseHook, ResponseOutcome } from '@pyreon/server/internal'
