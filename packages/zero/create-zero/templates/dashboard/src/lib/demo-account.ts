/**
 * The demo account: `lib/auth.ts` creates it, the sign-in page fills it in and
 * the landing page names it. It exists ONLY under `vite dev`. A production build
 * replaces `process.env.NODE_ENV` with "production", so neither the account nor
 * its password is in a deployed app.
 */
export const demoAccount =
  process.env.NODE_ENV !== 'production'
    ? { email: 'demo@example.com', password: 'demo1234' }
    : undefined
