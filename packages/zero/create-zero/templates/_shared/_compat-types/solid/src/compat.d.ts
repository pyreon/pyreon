// `compat: 'solid'` in vite.config.ts runs these imports on Pyreon's Solid layer. This tells TypeScript and your editor the same.

declare module 'solid-js' {
  export * from '@pyreon/solid-compat'
}

declare module 'solid-js/web' {
  export * from '@pyreon/solid-compat'
}

declare module 'solid-js/store' {
  export * from '@pyreon/solid-compat'
}

// Libraries name these in their types; your own code does not need them.
declare module 'solid-js/jsx-runtime' {
  export * from '@pyreon/solid-compat/jsx-runtime'
}

declare module 'solid-js/jsx-dev-runtime' {
  export * from '@pyreon/solid-compat/jsx-dev-runtime'
}
