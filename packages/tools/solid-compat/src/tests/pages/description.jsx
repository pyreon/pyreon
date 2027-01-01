/** JSX is a node in Solid, and here the description of one: what follows from that. */
import { createSignal, onMount } from 'solid-js'

export const log = []
const [n, setN] = createSignal(1)
const Made = (props) => { log.push('made ' + props.of); return <i>{props.of}</i> }

export default function App() {
  const unused = <Made of="never shown" />
  const once = <b>once</b>
  const kept = <Made of="kept" />
  log.push('body')
  onMount(() => () => log.push('returned'))

  return <div>
    <p>{once}</p>
    <p>{once}</p>
    <p>{n() === 2 ? null : kept}</p>
    <ul><li key="a">{unused === once}</li></ul>
  </div>
}

export const steps = [['away', () => setN(2)], ['back', () => setN(3)]]
const component = 'A component is made when it is shown, and not where the JSX for it stands.'
const page = 'One piece of JSX in two places is shown in both, and in Solid in the last one. `key` is no attribute.'
const again = page + ' JSX that comes back is made again, and in Solid it is the same node.'

export const differs = [
  { step: 'start', why: component, what: 'log', solid: 'made never shown, made kept, body', layer: 'body, made kept' },
  { step: 'back', why: component, what: 'log', solid: '', layer: 'made kept' },
  { step: 'end', why: 'A function that `onMount` returns runs at the end.', what: 'log', solid: '', layer: 'returned' },
  {
    step: 'start',
    why: page,
    what: 'dom',
    solid: '<div 1><p 2></><p 3><b 4>once</></><p 5><i 6>kept</></><ul 7><li 8 key="a"></></></>',
    layer: '<div 1><p 2><b 3>once</></><p 4><b 5>once</></><p 6><i 7>kept</></><ul 8><li 9></></></>',
  },
  {
    step: 'away',
    why: page,
    what: 'dom',
    solid: '<div 1><p 2></><p 3><b 4>once</></><p 5></><ul 7><li 8 key="a"></></></>',
    layer: '<div 1><p 2><b 3>once</></><p 4><b 5>once</></><p 6></><ul 8><li 9></></></>',
  },
  {
    step: 'back',
    why: again,
    what: 'dom',
    solid: '<div 1><p 2></><p 3><b 4>once</></><p 5><i 6>kept</></><ul 7><li 8 key="a"></></></>',
    layer: '<div 1><p 2><b 3>once</></><p 4><b 5>once</></><p 6><i 10>kept</></><ul 8><li 9></></></>',
  },
]
