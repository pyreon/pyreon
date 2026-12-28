// `compat: 'vue'` in vite.config.ts runs these imports on Pyreon's Vue layer. This tells TypeScript and your editor the same.

declare module 'vue' {
  export * from '@pyreon/vue-compat'
}

declare module '@vue/reactivity' {
  export * from '@pyreon/vue-compat'
}

declare module '@vue/runtime-core' {
  export * from '@pyreon/vue-compat'
}

declare module '@vue/runtime-dom' {
  export * from '@pyreon/vue-compat'
}

// Libraries name these in their types; your own code does not need them.
declare module 'vue/jsx-runtime' {
  export * from '@pyreon/vue-compat/jsx-runtime'
}

declare module 'vue/jsx-dev-runtime' {
  export * from '@pyreon/vue-compat/jsx-runtime'
}
