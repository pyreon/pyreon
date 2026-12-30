/**
 * What a generated `<Op>Data` component shows, moment by moment. The web, Swift and Kotlin are held to this one table
 * (`native-data-moments.test.ts`).
 *
 * `error` stands for a request that failed while there is no data. A new request takes it away again, as the web's
 * query does: the component is back at "loading". With data on the screen neither a refresh nor its failure changes
 * anything, so nothing in there is built again.
 */
export type Step = 'open' | 'fail' | 'refetch' | 'answer one' | 'answer two' | 'other key' | 'late answer'

export const MOMENTS: readonly { readonly step: Step; readonly shows: string }[] = [
  { step: 'open', shows: 'loading' },
  { step: 'fail', shows: 'error' },
  { step: 'refetch', shows: 'loading' },
  { step: 'fail', shows: 'error' },
  { step: 'refetch', shows: 'loading' },
  { step: 'answer one', shows: 'one' },
  { step: 'refetch', shows: 'one' },
  { step: 'fail', shows: 'one' },
  { step: 'refetch', shows: 'one' },
  { step: 'answer two', shows: 'two' },
  { step: 'refetch', shows: 'two' },
  // The parameter changes while the request for the old value is on its way.
  { step: 'other key', shows: 'loading' },
  { step: 'late answer', shows: 'loading' },
  { step: 'fail', shows: 'error' },
  { step: 'refetch', shows: 'loading' },
  { step: 'answer one', shows: 'one' },
]
