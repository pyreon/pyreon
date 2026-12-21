import { guardedHydrationSuite } from '../../../../core/server/src/tests/guarded-route-hydration.cases'
import { routes, Shell } from '../../../../core/server/src/tests/guarded-route-hydration.fixture'
import { startClient } from '../client'

// #5262 through `@pyreon/zero`'s client entry, against the same server
// answers as `@pyreon/server`'s (`core/server/src/tests/guarded-route-hydration.cases.ts`):
// a guarded route hydrates only after the browser's guards approve it, and
// nothing of a route they refuse ever runs.
guardedHydrationSuite('@pyreon/zero startClient', () => startClient({ routes, layout: Shell }))
