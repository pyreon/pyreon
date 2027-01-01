import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'
import { jsx, solidReads } from './vitest.shared.config.ts'

export default defineBrowserConfig(playwright(), { plugins: [solidReads], ...jsx })
