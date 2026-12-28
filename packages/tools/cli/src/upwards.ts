import { dirname } from 'node:path'

/** `folder` and the folders above it, nearest first: where a package looks for its `node_modules`, and a tool for its lockfile. */
export function upwards(folder: string): string[] {
  const parent = dirname(folder)

  return parent === folder ? [folder] : [folder, ...upwards(parent)]
}
