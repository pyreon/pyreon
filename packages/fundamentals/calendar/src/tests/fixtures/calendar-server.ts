/**
 * Prints the server's HTML of the calendar in the view given as the first argument. Run with bun (which resolves the
 * workspace packages to their sources, and needs `--jsx-import-source=@pyreon/core`) by the `renderCalendar` browser command in `vitest.browser.config.ts`, because
 * `@pyreon/runtime-server` cannot run in the page.
 */
import { renderToString } from '@pyreon/runtime-server'
import { calendarPage } from './calendar-page'

process.stdout.write(await renderToString(calendarPage(process.argv[2] === 'week' ? 'week' : 'month').page))
