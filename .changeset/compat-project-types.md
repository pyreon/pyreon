---
'@pyreon/create-zero': patch
---

A project made with `--compat react`, `preact`, `vue` or `solid` has the types of that framework. `import { useState } from 'react'` worked in the browser, but the editor and `typecheck` said "Cannot find module 'react'", and a `<button>` refused the props that `ButtonHTMLAttributes` describes.

An existing compat project needs two changes by hand, here for React. In `tsconfig.json`, name the layer as the source of the JSX types:

```json
"jsxImportSource": "@pyreon/react-compat"
```

And add `src/compat.d.ts`, which declares the imports that the Vite plugin redirects:

```ts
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
```

The TypeScript page of the docs lists the imports of the other layers.
