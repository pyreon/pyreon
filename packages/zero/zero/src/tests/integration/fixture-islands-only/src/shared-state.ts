import { signal } from '@pyreon/reactivity'

// State the client entry and an island share: the entry reads it at boot, so
// the signal core is in the entry's static graph AND every island's
// (`islands-only-shared-build.test.ts`).
export const visits = signal(0)
