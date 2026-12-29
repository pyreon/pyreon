import { Suspense, lazy } from '@pyreon/core'

/** `../../posts/first.tsx` → `first` */
const slugOf = (file: string) => file.replace(/^.*\/|\.tsx$/g, '')

export const getStaticPaths = () => Object.keys(import.meta.glob('../../posts/*.tsx')).map((file) => ({ params: { slug: slugOf(file) } }))

/** Its params are a prop, because the test process loads the server file a second time for a page with a file of its own, and a hook finds no router there. */
export default function Post(props: { params: { slug: string } }) {
  const slug = props.params.slug
  const Text = lazy(() => import(`../../posts/${slug}.tsx`))

  return (
    <Suspense fallback={<p>Loading</p>}>
      <Text />
    </Suspense>
  )
}
