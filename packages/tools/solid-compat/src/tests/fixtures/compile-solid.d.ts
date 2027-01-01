/** The build step of `pyreon({ compat: 'solid' })` for one file. The plugin is written for Node, and this package is checked without its types. */
declare module 'virtual:compile-solid' {
  export function compileSolid(code: string, id: string, isDev?: boolean): { code: string }
}
