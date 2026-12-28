import hero from './hero.png?optimize'

// The tests read this bundle and never run it: the client build is the one that emits the image files.
Object.assign(globalThis, { hero })
