// The client entry of an app with islands-only routes. Relative import: zero's SOURCE.
import * as islands from 'virtual:pyreon/islands-registry'
import { startClientLazy } from '../../../../client-lazy'

startClientLazy({ routes: () => import('virtual:zero/routes'), islands })
