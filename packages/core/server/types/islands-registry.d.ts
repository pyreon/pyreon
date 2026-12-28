/**
 * The type of `virtual:pyreon/islands-registry`, the module in which
 * `@pyreon/vite-plugin` lists the islands of an app. The names and types are
 * those of `AutoIslandRegistry`, which `hydrateIslandsAuto()` takes.
 *
 * Add ONE line to a `.d.ts` file of your app, for example `src/env.d.ts`:
 *   /// <reference types="@pyreon/server/islands-registry" />
 *
 * Or in tsconfig.json:
 *   "types": ["@pyreon/server/islands-registry"]
 *
 * This file is written by hand and `exports` points straight at it. A declaration
 * that the build writes ends with `export {}`, and then every `declare module`
 * below would only extend a module that does not exist. For the same reason it
 * must not get an import or export of its own.
 */

declare module 'virtual:pyreon/islands-registry' {
  export const __pyreonIslandRegistry: import('@pyreon/server/client').AutoIslandRegistry['__pyreonIslandRegistry']
  export const __pyreonIslandsEnabled: import('@pyreon/server/client').AutoIslandRegistry['__pyreonIslandsEnabled']
}
