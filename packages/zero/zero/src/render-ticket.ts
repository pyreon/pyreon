import type { PageAddress } from './page-address'

/** One render of the page cache, for as long as it runs. */
export interface RenderTicket {
  readonly key: string
  readonly address: PageAddress
  readonly startedAt: number
  /** The request whose tags (`tagsForRequest`) the page gets. */
  readonly request: Request
  /** False once a purge, or the page of a later render, replaced this one. */
  current: boolean
  /** The store may hold the page of a render that started earlier. */
  hasOlderPage: boolean
  /** The store write of this render's page, once it started. */
  write: Promise<void> | undefined
  /** The cache heard all it needs about the render (`AwaitedRender.end`). */
  end: (() => void) | undefined
  /** What a purge waits for: `write`, for at most `revalidateTimeoutMs` in all, however many purges wait. */
  landed: Promise<void> | undefined
}

/**
 * `ticket` has the answer for its page. The renders of that page which started
 * before it have older data: they store nothing any more. One that is already
 * writing is left alone, unless `evenWriting`. `renders`: those in progress, in
 * the order they started.
 */
export function overtakeEarlier(renders: Iterable<RenderTicket>, ticket: RenderTicket, evenWriting: boolean): void {
  let isLater = false
  for (const other of renders) {
    if (other === ticket) isLater = true
    else if (other.key === ticket.key) {
      if (isLater) other.hasOlderPage = true
      else if (evenWriting || !other.write) other.current = false
    }
  }
}
