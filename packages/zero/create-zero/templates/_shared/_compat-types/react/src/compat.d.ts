// `compat: 'react'` in vite.config.ts runs these imports on Pyreon's React layer. This tells TypeScript and your editor the same.

declare module 'react' {
  export * from '@pyreon/react-compat'
}

declare module 'react-dom' {
  export * from '@pyreon/react-compat/dom'
}

declare module 'react-dom/client' {
  export * from '@pyreon/react-compat/dom'
}

// Libraries name these in their types; your own code does not need them.
declare module 'react/jsx-runtime' {
  export * from '@pyreon/react-compat/jsx-runtime'
}

declare module 'react/jsx-dev-runtime' {
  export * from '@pyreon/react-compat/jsx-runtime'
}
