// A side-effect import of the page: must stay in the route's own chunk.
;(globalThis as Record<string, unknown>).__searchSideEffect = 'SEARCH_SIDE_EFFECT_MARKER'
