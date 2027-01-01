export const getStaticPaths = () => [{ params: { lang: 'de' } }, { params: { lang: 'fr' } }]

export default function Team() {
  return <h1>Team</h1>
}
