import { QueryClientProvider } from '@pyreon/query'
import { RouterView } from '@pyreon/router'
import { getQueryClient } from '../../orders'

export function layout() {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <RouterView />
    </QueryClientProvider>
  )
}
