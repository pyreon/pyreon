import { h } from '@pyreon/core'
import { providerCases } from '@pyreon/test-utils/provider-cases'
import { HeadProvider } from '../provider'

providerCases('<HeadProvider>', (children) => h(HeadProvider, null, children))
