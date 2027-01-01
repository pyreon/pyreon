/** Random numbers that are the same in every run, so that a failure comes back (mulberry32). */
export function seeded(seed: number): { random: () => number; pick: <T>(list: readonly T[]) => T } {
  let state = seed
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return { random, pick: (list) => list[Math.floor(random() * list.length)] as (typeof list)[number] }
}
