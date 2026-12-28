// @ts-nocheck — PMTC handles typing; see RouterApp.tsx.
//
// An app that starts signed out (docs: multiplatform.md, "Guards"). A root of
// its own, so RouterApp's screens stay as they are: the iOS host shows it when
// launched with `-pyreonSignInDemo`, the Android host from `SignInDemoActivity`.
// Both hosts hand it a launch link to /signin/notes. What it PROVES on device:
//   - the global guard refuses the launch link and the start page, and the
//     sign-in page opens with nothing to go back to;
//   - signing in changes state the guard reads, and the start page opens in its
//     place;
//   - a link to the running app then opens in the router that is on screen;
//   - signing out leaves no signed-in page one step back.
import { onMount } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
import { createRouter, useRouter, RouterProvider, RouterView } from '@pyreon/router'

const signedIn = signal(false)

function SignInPage() {
  const router = useRouter()
  const signIn = () => {
    signedIn.set(true)
    router.replace('/')
  }

  return (
    <Stack gap={3} padding={4} data-testid="signin-page">
      <Button onPress={signIn} data-testid="signin-button">
        Sign in
      </Button>
    </Stack>
  )
}

function AccountPage() {
  const router = useRouter()
  const signOut = () => {
    signedIn.set(false)
    router.replace('/login')
  }

  return (
    <Stack gap={3} padding={4} data-testid="signin-account">
      <Text data-testid="signin-account-title">Your account</Text>
      <Button onPress={signOut} data-testid="signout-button">
        Sign out
      </Button>
    </Stack>
  )
}

function NotesPage() {
  return (
    <Stack gap={3} padding={4} data-testid="signin-notes">
      <Text data-testid="signin-notes-title">Your notes</Text>
    </Stack>
  )
}

export function SignInApp() {
  const router = createRouter({
    mode: 'history',
    routes: [
      { path: '/', component: AccountPage },
      { path: '/login', component: SignInPage },
      { path: '/signin/notes', component: NotesPage },
    ],
    beforeEach: [(to) => to.path === '/login' || signedIn()],
  })
  onMount(() => {
    if (!signedIn()) router.replace('/login')
  })

  return (
    <RouterProvider router={router}>
      <RouterView />
    </RouterProvider>
  )
}
