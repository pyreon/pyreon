import * as islands from 'virtual:pyreon/islands-registry'
import { startClientLazy } from '../../../../client-lazy'
import './styles/entry.css'

startClientLazy({ routes: () => import('virtual:zero/routes'), islands })
