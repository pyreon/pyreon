// ─── draw-svg.ts ────────────────────────────────────────────────────────────
//
// Internal: SVGs are drawn one after the other, in the whole process. Every
// way from zero to `sharp` goes through here: `inTurn` for a drawing that has
// an SVG in it, `drawPicture` for a file that may be one.

/** How long a drawing waits for its turn. A build waits for all of its pictures; a server answers in time. */
export interface Patience {
  /** So many may wait already. */
  most: number
  /** Milliseconds until it gives up. */
  wait: number
}

/** The drawing did not get its turn within its {@link Patience}. */
export class NoTurn extends Error {
  constructor() {
    super('[Pyreon] Too many pictures are drawn at the moment. Try again in a few seconds.')
  }
}

interface Line {
  busy: boolean
  waiting: (() => void)[]
}

/** One line per process: the plugins and a server bundle in it have copies of this module. */
const line: Line = ((globalThis as Record<symbol, Line | undefined>)[Symbol.for('pyreon.zero.svgLine')] ??= { busy: false, waiting: [] })

const turn = (patience: Patience | undefined): Promise<void> => {
  if (!line.busy) {
    line.busy = true

    return Promise.resolve()
  }
  if (patience && line.waiting.length >= patience.most) return Promise.reject(new NoTurn())

  return new Promise((resolve, reject) => {
    const start = (): void => {
      clearTimeout(timer)
      resolve()
    }
    const leave = (): void => {
      line.waiting.splice(line.waiting.indexOf(start), 1)
      reject(new NoTurn())
    }
    const timer = patience && setTimeout(leave, patience.wait)
    line.waiting.push(start)
  })
}

const next = (): void => {
  const start = line.waiting.shift()
  if (start) start()
  else line.busy = false
}

/** Runs `draw` when no other SVG is drawn. `draw` must not wait for another turn: it would wait for itself. */
export async function inTurn<T>(draw: () => Promise<T>, patience?: Patience): Promise<T> {
  await turn(patience)
  try {
    return await draw()
  } finally {
    next()
  }
}

type Sharp = (typeof import('sharp'))['default']

/**
 * Draws from a file or bytes that may be an SVG. What they are is asked of
 * sharp, which goes by the content and not by the name. An SVG is drawn in its
 * turn, any other picture beside others.
 */
export async function drawPicture<T>(sharp: Sharp, input: string | Buffer, draw: () => Promise<T>): Promise<T> {
  const svg = await inTurn(async () => {
    const { format } = await sharp(input).metadata()

    return format === 'svg' ? { drawn: await draw() } : null
  })

  return svg ? svg.drawn : await draw()
}
