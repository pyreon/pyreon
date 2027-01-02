import { useLoaderData } from '@pyreon/router'

export const renderMode = 'ssg'

export const getStaticPaths = () => [{ params: { id: '1' } }]

/** Says where it ran: the test sets the variable for the build only. */
export const loader = ({ params }: { params: { id: string } }) => `Post ${params.id}, loaded in ${process.env.PYREON_TEST_LOADED_IN ?? 'a request'}`

export default function Post() {
  return <main>{useLoaderData<string>()}</main>
}
