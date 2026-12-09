import { defineNodeConfig } from '@pyreon/vitest-config'

// Pure strings and small renderers: no DOM env needed.
export default defineNodeConfig({
  category: 'internals',
  includeIndexInCoverage: true,
})
