/** Solid's browser build. Node resolves `solid-js` itself to the server build, where nothing reacts. */
declare module 'solid-js/dist/solid.js' {
  export * from 'solid-js'
}
declare module 'solid-js/store/dist/store.js' {
  export * from 'solid-js/store'
}
declare module 'solid-js/web/dist/web.js' {
  export * from 'solid-js/web'
}
declare module 'babel-preset-solid'
