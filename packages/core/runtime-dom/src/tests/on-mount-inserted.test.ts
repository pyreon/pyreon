import { onMountInsertedCases } from './on-mount-inserted.shared'

// happy-dom has no layout: widths are checked in Chromium (`on-mount-inserted.browser.test.ts`).
onMountInsertedCases({ layout: false })
