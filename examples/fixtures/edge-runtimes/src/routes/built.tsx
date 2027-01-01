import { useLoaderData } from '@pyreon/router'

export const renderMode = 'ssg'

/** Another value for each run: the page has the one of the build for as long as it comes from its file. */
export const loader = (): string => crypto.randomUUID()

export default function Built() {
  return <p data-testid="built-id">{useLoaderData<string>()}</p>
}
