/** What server code has from `.env.development` (`e2e/public-env.spec.ts`). */
export const GET = () => Response.json({ message: process.env.ZERO_PRIVATE_MESSAGE ?? null })
