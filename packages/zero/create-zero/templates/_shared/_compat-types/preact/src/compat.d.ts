// `compat: 'preact'` in vite.config.ts runs these imports on Pyreon's Preact layer. This tells TypeScript and your editor the same.

declare module 'preact' {
  export * from '@pyreon/preact-compat'
}

declare module 'preact/hooks' {
  export * from '@pyreon/preact-compat/hooks'
}

declare module 'preact/compat' {
  export * from '@pyreon/preact-compat/compat'
}

declare module '@preact/signals' {
  export * from '@pyreon/preact-compat/signals'
}

declare module '@preact/signals-core' {
  export * from '@pyreon/preact-compat/signals'
}

// Libraries name these in their types; your own code does not need them.
declare module 'preact/jsx-runtime' {
  export * from '@pyreon/preact-compat/jsx-runtime'
}

declare module 'preact/jsx-dev-runtime' {
  export * from '@pyreon/preact-compat/jsx-runtime'
}

declare module 'preact/compat/jsx-runtime' {
  export * from '@pyreon/preact-compat/jsx-runtime'
}

declare module 'preact/compat/jsx-dev-runtime' {
  export * from '@pyreon/preact-compat/jsx-runtime'
}
