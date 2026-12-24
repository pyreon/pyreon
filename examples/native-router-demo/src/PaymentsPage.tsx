// @ts-nocheck — PMTC handles typing; see RouterApp.tsx.
//
// Payments row (PAY-1): one paywall source over the platform store.
//
//   iOS — `connectStore` is StoreKit 2 (products, purchase, restore,
//   transaction updates). The proof is the hosted StoreKitTests target, which
//   drives `PyreonPayments` against ios/StoreKitTests/PyreonPayments.storekit
//   on the Simulator (no App Store Connect account).
//   Android — Google Play Billing needs a Play Console account, so
//   `connectStore` reports that in `pay.error` (and the compiler warns).
//   PaymentsInstrumentedTest asserts exactly that, and that nothing is
//   invented: no products, no ownership, a purchase stays a no-op.
//   Web — no platform store: `pay.error` says so (and a dev warning).
import { usePayments } from '@pyreon/hooks'
import { Button, Inline, Stack, Text } from '@pyreon/primitives'
import { useNavigate } from '@pyreon/router'

export function PaymentsPage() {
  const navigate = useNavigate()
  const pay = usePayments()
  return (
    <Stack gap={2} padding={4} data-testid="payments-page">
      <Text data-testid="pay-count">Products: {pay.products().length}</Text>
      <Text data-testid="pay-pro">Pro: {pay.owns('com.pyreon.demo.pro') ? 'owned' : 'not owned'}</Text>
      <Text data-testid="pay-purchasing">Purchasing: {pay.purchasing() ?? 'none'}</Text>
      <Text data-testid="pay-error">Error: {pay.error() ? pay.error().message : 'none'}</Text>
      <Inline gap={2}>
        <Button onPress={() => pay.connectStore(['com.pyreon.demo.pro', 'com.pyreon.demo.coins'])} data-testid="pay-connect">
          Connect store
        </Button>
        <Button onPress={() => pay.purchase('com.pyreon.demo.pro')} data-testid="pay-buy">
          Buy Pro
        </Button>
      </Inline>
      <Inline gap={2}>
        <Button onPress={() => pay.restore()} data-testid="pay-restore">
          Restore
        </Button>
        <Button onPress={() => navigate('/')}>Back to Home</Button>
      </Inline>
    </Stack>
  )
}
