/** `<MapView>` follows a signal behind its props (`@pyreon/test-utils/follows`). */
import { h, mergeProps } from '@pyreon/core'
import type { Props } from '@pyreon/core'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it, vi } from 'vitest'
import { MapView, type MapViewProps } from '../MapView'
import { useMap } from '../useMap'

const Page = (props: Props) => h(MapView, mergeProps(props, { map: useMap() }) as unknown as MapViewProps & Props)

it('its height and its test id', async () => {
  // happy-dom loads no page into an <iframe>, and says so for each of them.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const found = await follows<MapViewProps>(Page, { height: [240, 480], 'data-testid': ['map', 'big-map'] })
  expect(summary(found)).toEqual([])
})
