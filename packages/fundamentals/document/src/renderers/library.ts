import { isPackageMissing } from '@pyreon/ansi/missing-package'

/**
 * Loads the library that draws a format. It is an optional peer, so the project
 * may not have it: then the error says how to install it. A library that is
 * there and does not load (a chunk that is gone after a deployment, a package
 * it needs) fails with its own error.
 */
export async function loadLibrary<T>(format: string, name: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (!isPackageMissing(error, name)) throw error
    throw new Error(
      `[@pyreon/document] ${format} renderer requires "${name}" package. Install it: bun add ${name} (or npm/pnpm/yarn)`,
      { cause: error },
    )
  }
}
