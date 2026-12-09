import type { z as Z } from './zlite'

export function extend(z: typeof Z): void {
  z.extended = true
}
