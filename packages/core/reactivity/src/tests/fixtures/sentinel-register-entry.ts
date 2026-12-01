// What every app's entry does through `@pyreon/reactivity`'s top: register.
// Bundled by `singleton-sentinel-treeshake.test.ts`.
import { registerSingleton } from '../../singleton-sentinel'

registerSingleton('@pyreon/example', '1.0.0', import.meta.url)
