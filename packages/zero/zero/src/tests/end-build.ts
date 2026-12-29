interface Closing {
  /** An object when it has a place in the order of the plugins. */
  closeBundle?: (() => unknown) | { handler: () => unknown }
}

export const callCloseBundle = (plugin: Closing): unknown =>
  typeof plugin.closeBundle === 'function' ? plugin.closeBundle() : plugin.closeBundle?.handler()

/** Call a plugin's hooks as Vite does at the end of a build that succeeded. */
export async function endBuild(plugin: Closing & { writeBundle: (outputOptions: object, bundle: object) => unknown }): Promise<void> {
  await plugin.writeBundle({}, {})
  await callCloseBundle(plugin)
}
