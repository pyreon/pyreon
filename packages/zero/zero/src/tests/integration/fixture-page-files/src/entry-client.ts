import { startClientLazy } from '@pyreon/zero/client-lazy'

startClientLazy({ routes: () => import('virtual:zero/routes') })
