/**
 * Which compat layer runs a file is the decision of the Vite plugin. This file
 * checks that our tools read the same option, and what they go by without one.
 */
import { writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMPAT_LAYERS, compatLayerOf, jsxSourceOf, projectLayers } from '../utils/compat-layer'
import { isCompiledByPyreon } from '../utils/compiled-by-pyreon'
import { _resetProjectDepsCache } from '../utils/project-deps'
import { configWith, project } from './compat-project'

describe('the layer of a project', () => {
  const both = ['react', 'vue'] as const

  it.each([
    ['a layer', configWith("{ compat: 'react' }"), [], ['react']],
    ['a layer with a type', configWith("{ compat: 'react' as const }"), [], ['react']],
    ['a layer in options with a type', configWith("{ compat: 'react' } satisfies PyreonPluginOptions"), [], ['react']],
    ['a layer that satisfies a type', configWith("{ compat: 'react' satisfies Layer }"), [], ['react']],
    ['a layer in parentheses', configWith("({ compat: ('react') } as const)"), [], ['react']],
    [
      'a layer in a config with a type',
      "import pyreon from '@pyreon/vite-plugin'\nexport default { plugins: [pyreon({ compat: 'react' })] } satisfies UserConfig\n",
      [],
      ['react'],
    ],
    ['a layer after other options', configWith("{ ...shared, compat: 'vue' }"), ['react'], ['vue']],
    ['another name of the plugin', configWith("{ compat: 'solid' }").replaceAll(/pyreon(?= from|\()/g, 'plugin'), [], ['solid']],
    ['no options, with a package that is still there', configWith(''), ['react'], []],
    ['other options only', configWith('{ islands: true }'), ['react'], []],
    ['undefined', configWith('{ compat: undefined }'), ['react'], []],
    ['an option in quotes', configWith("{ 'compat': 'svelte' }"), [], ['svelte']],
    ['an option with a computed name', configWith("{ [name]: 'vue' }"), ['react'], ['react']],
    ['a layer that there is none of', configWith("{ compat: 'angular' }"), ['react'], ['react']],
    ['two builds with the same layer', `${configWith("{ compat: 'vue' }")}export const lib = pyreon({ compat: 'vue' })\n`, ['react'], ['vue']],
    ['two builds that differ', `${configWith("{ compat: 'vue' }")}export const lib = pyreon()\n`, ['react'], ['react']],
    ['a computed value', configWith('{ compat: mode }'), ['react'], ['react']],
    ['options from elsewhere', configWith('options'), ['react'], ['react']],
    ['options that may bring one', configWith('{ ...shared }'), ['react'], ['react']],
    ['a config without the plugin', "export { default } from '../../vite.shared'\n", ['react'], ['react']],
    ['a config that does not parse', 'export default {{', ['react'], ['react']],
    ['no config', undefined, both, both],
    ['no config and no layer', undefined, [], []],
  ] as const)('%s', (_name, vite, dependencies, expected) => {
    const file = project({ dependencies, ...(vite === undefined ? {} : { vite }) })
    expect(projectLayers(file)).toEqual(expected)
    expect(isCompiledByPyreon(file, '')).toBe(expected.length === 0)
  })

  it('is the framework that the file imports when the package names several', () => {
    const file = project({ dependencies: both })
    expect(compatLayerOf(file, "import { ref } from 'vue'")).toBe('vue')
    expect(compatLayerOf(file, "import { createRoot } from 'react-dom/client'")).toBe('react')
    expect(compatLayerOf(file, "import { useState } from '@pyreon/react-compat'")).toBe('react')
    expect(compatLayerOf(file, "import { useState } from 'react'")).toBe('react')
    expect(compatLayerOf(file, "import { createSignal } from 'solid-js'")).toBeNull()
  })

  it('is none for a package of Pyreon itself, whose JSX the plugin leaves alone', () => {
    expect(compatLayerOf(project({ name: '@pyreon/elements', dependencies: ['react'] }), '')).toBeNull()
    expect(compatLayerOf(project({ name: '@pyreon/example-react', dependencies: ['react'] }), '')).toBe('react')
  })

  it.each(['js', 'mjs', 'ts', 'cjs', 'mts', 'cts'])('is in vite.config.%s', (extension) => {
    const file = project({})
    writeFileSync(join(dirname(dirname(file)), `vite.config.${extension}`), configWith("{ compat: 'react' }"))
    expect(projectLayers(file)).toEqual(['react'])
  })

  it('is read once, and again when what is known about projects is forgotten', () => {
    const file = project({ vite: configWith("{ compat: 'react' }") })
    expect(projectLayers(file)).toEqual(['react'])
    writeFileSync(join(dirname(dirname(file)), 'vite.config.ts'), configWith("{ compat: 'vue' }"))
    expect(projectLayers(file)).toEqual(['react'])
    _resetProjectDepsCache()
    expect(projectLayers(file)).toEqual(['vue'])
  })

  it('is that of the nearest Vite config, in a repository with one package.json', () => {
    const files = {
      'apps/shop/vite.config.ts': configWith("{ compat: 'react' }"),
      'apps/admin/vite.config.ts': configWith(''),
      'apps/help/vite.config.ts': configWith("{ compat: 'vue' }"),
    }
    const layersOf = (file: string, vite?: string) =>
      projectLayers(project({ dependencies: both, files, file, ...(vite === undefined ? {} : { vite }) }))
    expect(layersOf('apps/shop/src/pages/Cart.tsx')).toEqual(['react'])
    expect(layersOf('apps/admin/src/Users.tsx')).toEqual([])
    expect(layersOf('apps/help/Page.tsx')).toEqual(['vue'])
    expect(layersOf('shared/Button.tsx')).toEqual(both)
    // The one at the top is for what has none of its own.
    expect(layersOf('shared/Button.tsx', configWith("{ compat: 'solid' }"))).toEqual(['solid'])
    expect(layersOf('apps/admin/src/Users.tsx', configWith("{ compat: 'solid' }"))).toEqual([])
  })

  it('is not that of a config above the package', () => {
    const files = { 'packages/ui/package.json': '{ "name": "ui" }' }
    expect(projectLayers(project({ vite: configWith("{ compat: 'react' }"), files, file: 'packages/ui/src/Button.tsx' }))).toEqual([])
  })

  // Without the Vue layer: beside that one the types of Pyreon do not count.
  const two = ['react', 'preact'] as const
  const types = (source: string, more = ''): string => `{ "compilerOptions": { "jsxImportSource": "${source}" }${more} }`
  it.each([
    ['Pyreon in tsconfig.json', { 'tsconfig.json': types('@pyreon/core') }, []],
    ['a layer in tsconfig.json', { 'tsconfig.json': types('@pyreon/vue-compat') }, ['vue']],
    ['React itself, which does not name the layer', { 'tsconfig.json': types('react') }, two],
    ['comments and commas at the end', { 'tsconfig.json': `// types\n{ "compilerOptions": { /* ours */ "jsxImportSource": "@pyreon/core", }, }` }, []],
    ['a config that it extends', { 'tsconfig.json': '{ "extends": "./base" }', 'base.json': types('@pyreon/core') }, []],
    ['the last of two that it extends', { 'tsconfig.json': '{ "extends": ["./a.json", "./b.json"] }', 'a.json': types('react'), 'b.json': types('@pyreon/core') }, []],
    [
      'a package that it extends',
      { 'tsconfig.json': '{ "extends": "@acme/types/app" }', 'node_modules/@acme/types/package.json': '{ "exports": { "./app": "./app.json" } }', 'node_modules/@acme/types/app.json': types('@pyreon/core') },
      [],
    ],
    ['a package that is not installed', { 'tsconfig.json': '{ "extends": "@acme/none" }' }, two],
    ['two that extend each other', { 'tsconfig.json': '{ "extends": "./a.json" }', 'a.json': '{ "extends": "./tsconfig.json" }' }, two],
    [
      'the config of the app beside it, as in the templates of Vite',
      { 'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.app.json" }] }', 'tsconfig.node.json': '{}', 'tsconfig.app.json': types('@pyreon/core') },
      [],
    ],
    ['another package that it refers to', { 'tsconfig.json': '{ "files": [], "references": [{ "path": "./core" }] }', 'core/tsconfig.json': types('@pyreon/core') }, two],
    ['the nearest of two', { 'tsconfig.json': types('@pyreon/core'), 'src/tsconfig.json': types('@pyreon/react-compat') }, ['react']],
    ['a file that is no JSON', { 'tsconfig.json': 'compilerOptions:' }, two],
    ['nothing in it', { 'tsconfig.json': '' }, two],
    ['values that no tsconfig has', { 'tsconfig.json': '{ "extends": [1, null], "files": [], "references": [null, "a", { "path": 2 }] }' }, two],
    ['null', { 'tsconfig.json': 'null' }, two],
  ] as const)('without a Vite config, it is by %s', (_name, files, expected) => {
    expect(projectLayers(project({ dependencies: two, files }))).toEqual(expected)
  })

  it('is by package.json where Vue code has the types of Pyreon', () => {
    const files = { 'tsconfig.json': types('@pyreon/core') }
    const inVue = project({ dependencies: ['vue'], files })
    expect(projectLayers(inVue)).toEqual(['vue'])
    expect(compatLayerOf(inVue, '')).toBe('vue')
    expect(compatLayerOf(inVue, '/** @jsxImportSource @pyreon/core */\n')).toBeNull()
    expect(projectLayers(project({ dependencies: ['vue'], files, vite: configWith('') }))).toEqual([])
    const nearer = { 'tsconfig.json': types('@pyreon/react-compat'), 'src/tsconfig.json': types('@pyreon/core') }
    expect(projectLayers(project({ dependencies: ['vue'], files: nearer }))).toEqual(['vue'])
    const several = project({ dependencies: both, files })
    expect(compatLayerOf(several, "import { ref } from 'vue'")).toBe('vue')
    expect(compatLayerOf(several, "import { signal } from '@pyreon/reactivity'")).toBeNull()
  })

  it('is what the Vite config says before the types', () => {
    const files = { 'tsconfig.json': types('@pyreon/core') }
    expect(projectLayers(project({ vite: configWith("{ compat: 'react' }"), files }))).toEqual(['react'])
    expect(projectLayers(project({ vite: configWith('{ compat: mode }'), dependencies: ['react'], files }))).toEqual([])
  })

  it('is what a relative path has', () => {
    expect(projectLayers(relative(process.cwd(), project({ vite: configWith("{ compat: 'vue' }") })))).toEqual(['vue'])
  })
})

describe('a file that says itself whom it is written for', () => {
  const inReact = project({ vite: configWith("{ compat: 'react' }") })
  const plain = project({ vite: configWith('') })

  it.each(COMPAT_LAYERS)('is on the layer %s that it names, in any project', (layer) => {
    const source = `/** @jsxImportSource @pyreon/${layer}-compat */\nexport const a = 1`
    expect(compatLayerOf(plain, source)).toBe(layer)
    expect(compatLayerOf(inReact, source)).toBe(layer)
  })

  it.each([
    ['a doc comment', '/** @jsxImportSource @pyreon/core */\nexport const a = 1'],
    ['a comment without a space at its end', '/** @jsxImportSource @pyreon/core*/\nexport const a = 1'],
    ['a line comment', '// @jsxImportSource @pyreon/core\nexport const a = 1'],
    ['a comment of several lines', '/**\r\n * @file Likes\r\n * @jsxImportSource @pyreon/core\r\n */\r\nexport const a = 1'],
    ['a comment below others, a shebang and directives', "#!/usr/bin/env node\n/* MIT */\n'use strict'\n\"use client\";\n// @jsxImportSource @pyreon/core\nexport const a = 1"],
  ])('is Pyreon’s in a compat app by %s', (_how, source) => {
    expect(compatLayerOf(inReact, source)).toBeNull()
  })

  // The JSX transform reads the pragma before the first statement only.
  it.each([
    ['a text', 'export const doc = "/** @jsxImportSource @pyreon/core */"'],
    ['a comment below the imports', "import a from 'a'\n/** @jsxImportSource @pyreon/core */\nexport default a"],
    ['the name of a package that is no layer', '/** @jsxImportSource @pyreon/reactive */\nexport const a = 1'],
    ['React itself, which is the layer there', '/** @jsxImportSource react */\nexport const a = 1'],
  ])('is not Pyreon’s by %s', (_how, source) => {
    expect(compatLayerOf(inReact, source)).toBe('react')
    expect(compatLayerOf(plain, source)).toBeNull()
  })

  it.each([
    ['comments that never end', '/*' + ' /*'.repeat(50_000), undefined],
    ['many comments', `${'/**/ '.repeat(50_000)}// @jsxImportSource react`, 'react'],
    ['many comments above one that never ends', `${'/**/ '.repeat(50_000)}/* @jsxImportSource react`, undefined],
    ['a directive that never ends', `'use ${'a'.repeat(100_000)}`, undefined],
  ])('is read in a moment with %s', (_what, source, expected) => {
    const start = performance.now()
    expect(jsxSourceOf(source)).toBe(expected)
    expect(performance.now() - start).toBeLessThan(200)
  })
})
