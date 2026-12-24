/** Call a plugin's hooks as Vite does at the end of a build that succeeded. */
export async function endBuild(plugin: {
  writeBundle: (outputOptions: object) => unknown
  closeBundle: () => unknown
}): Promise<void> {
  await plugin.writeBundle({})
  await plugin.closeBundle()
}
