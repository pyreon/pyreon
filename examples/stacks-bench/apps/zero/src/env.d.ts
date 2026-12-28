// Ambient types for the virtual module entry-client.ts reads.
declare module 'virtual:zero/routes' {
  import type { RouteRecord } from '@pyreon/router'
  export const routes: RouteRecord[]
}
