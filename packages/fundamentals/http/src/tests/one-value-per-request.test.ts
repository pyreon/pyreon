/** @vitest-environment node */
import { computed } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { expect, it } from 'vitest'
import { getAmbientRequest } from '../request-context'
import { runWithRequest } from '../server'

const inScope = computed(() => getAmbientRequest()?.url ?? 'none')

it.each([false, true])('a module-level computed over runWithRequest has its value (in a render: %s)', async (inRender) => {
  for (const url of ['http://a/', 'http://b/']) {
    const read = () => runWithRequest({ url, headers: new Headers() }, () => inScope())
    expect(inRender ? await runWithRequestContext(async () => read()) : read()).toBe(url)
  }
})
