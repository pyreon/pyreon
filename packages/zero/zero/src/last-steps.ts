import type { Plugin, Rolldown } from 'vite'
import { runBeforeAdapter } from './before-adapter'

type LastStep = (this: Rolldown.PluginContext) => void | Promise<void>

/** By the hook that took its place: one process can resolve the same plugins for more than one build. */
const originals = new WeakMap<LastStep, LastStep>()

/**
 * What zero does with the files of a finished build (prerender, bundle the server, write the sitemap and the search
 * index) runs in `closeBundle`. In watch mode Vite starts that hook and does not wait for it. A change in the meantime
 * starts the next build, which empties the output folder while the pages of this one are written, and an error in the
 * hook ends the process.
 *
 * So in watch mode those hooks run at the end of `writeBundle`. The next build waits until they are done, and an error
 * makes this one a failed build; the next change builds again. Hooks of other packages stay where they are, after these.
 */
export function lastStepsPlugin(): Plugin {
  let steps: LastStep[] = []
  let sitemap = async (): Promise<void> => {}

  return {
    name: 'pyreon-zero-last-steps',
    apply: 'build',
    enforce: 'post',

    configResolved(resolved) {
      if (!resolved.build.watch) return
      const own = resolved.plugins.filter((plugin) => plugin.name.startsWith('pyreon-zero'))
      // The order that `closeBundle` has.
      steps = [...own.filter((plugin) => !isPost(plugin)), ...own.filter(isPost)].flatMap(takeCloseBundle)
      // A `seoPlugin()` of the app's own in a SPA, which no other step asks for its sitemap.
      sitemap = () => runBeforeAdapter(resolved)
    },

    writeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        // The server build inside a step is no watch build, and gets the plugins of this one.
        if (!this.meta.watchMode) return
        try {
          for (const step of steps) await step.call(this)
          await sitemap()
        } catch (error) {
          // The message is printed and then the stack. One of our own says what to do, and its place in zero is no help.
          if (error instanceof Error && error.message.startsWith('[Pyreon]')) error.stack = ''
          throw error
        }
      },
    },
  }
}

const isPost = ({ closeBundle }: Plugin): boolean => typeof closeBundle === 'object' && closeBundle.order === 'post'

/** Take over the `closeBundle` of `plugin`: it does nothing in a watch build from now on. */
function takeCloseBundle(plugin: Plugin): LastStep[] {
  const hook = plugin.closeBundle
  if (hook === undefined) return []
  const current = (typeof hook === 'object' ? hook.handler : hook) as LastStep
  const original = originals.get(current) ?? current
  const inOtherBuilds: LastStep = function () {
    return this.meta.watchMode ? undefined : original.call(this)
  }
  originals.set(inOtherBuilds, original)
  plugin.closeBundle = typeof hook === 'object' ? { ...hook, handler: inOtherBuilds } : inOtherBuilds

  return [original]
}
