// Returns text, not JSX: `@pyreon/core` is not a dependency of
// `@pyreon/zero-cli` and would not resolve from this fixture. The
// build tests only BUNDLE this file (mode "ssr" runs no prerender), so
// the component body is never executed.
export default function Home() {
  return 'Hello from the zero build fixture'
}

export const meta = {
  title: 'Home',
}
