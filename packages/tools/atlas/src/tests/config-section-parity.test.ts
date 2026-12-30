/**
 * `AtlasSection` of `@pyreon/config` has every field of Atlas' own config.
 *
 * `@pyreon/config` has no dependencies, so it carries a copy. The comparison is
 * made by the type check of this package: a field that only one of the two has,
 * or a value that only one of them takes, fails it.
 */
import { type AtlasSection, defineConfig } from '@pyreon/config'
import { describe, expect, it } from 'vitest'
import type { AtlasWrapperProps } from '../core/extension'
import type { AtlasConfig } from '../discover/config'

/** The type parameter of `wrapper` and `wrap` is compared on its own, below. */
type Data<T> = Omit<T, 'wrapper' | 'extensions'>
type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
type SameKeys<A, B> = [Exclude<keyof A, keyof B> | Exclude<keyof B, keyof A>] extends [never] ? true : false
type Extension<T extends { extensions?: readonly unknown[] }> = NonNullable<T['extensions']>[number]
type Wrapper = Parameters<NonNullable<AtlasSection['wrapper']>>[0]

const keysMatch: SameKeys<Required<AtlasConfig>, Required<AtlasSection>> = true
const valuesMatch: Mutual<Data<AtlasConfig>, Data<AtlasSection>> = true
const extensionKeysMatch: SameKeys<Required<Extension<AtlasConfig>>, Required<Extension<AtlasSection>>> = true
const extensionsMatch: Mutual<Omit<Extension<AtlasConfig>, 'wrap'>, Omit<Extension<AtlasSection>, 'wrap'>> = true
const wrapperPropsMatch: Mutual<AtlasWrapperProps, Wrapper> = true
const wrapperKeysMatch: SameKeys<Required<AtlasWrapperProps>, Required<Wrapper>> = true

describe('AtlasSection of @pyreon/config', () => {
  it('is the config of Atlas (the type check above compares them)', () => {
    expect([keysMatch, valuesMatch, extensionKeysMatch, extensionsMatch, wrapperPropsMatch, wrapperKeysMatch]).toEqual(
      Array.from({ length: 6 }, () => true),
    )
  })

  it('takes what an app writes, and refuses a wrong value', () => {
    const config = defineConfig({
      atlas: {
        wrapper: (props) => [props.mode?.(), props.children],
        matrix: 'full',
        browserOnly: ['Modal'],
        parts: { TabPanel: 'Tabs' },
        alias: { '~': './src' },
        extensions: [{ name: 'fonts', wrap: (props) => props.children }],
        allowRequests: ['self'],
        scenarios: { Button: [{ name: 'pressed', play: ({ root }) => root.querySelector('button')?.click() }] },
      },
    })

    expect(config.atlas?.matrix).toBe('full')
    // @ts-expect-error not a value of `matrix`
    void (() => defineConfig({ atlas: { matrix: 'all' } }))
    // @ts-expect-error a wrong name of a field
    void (() => defineConfig({ atlas: { browserOnlyy: ['Modal'] } }))
  })
})
