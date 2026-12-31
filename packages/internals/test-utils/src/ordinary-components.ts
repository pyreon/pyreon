/**
 * One file per framework of a compat layer, written as its users write it. An
 * app with `pyreon({ compat })` runs it as it is, so none of our tools may call
 * something in it an error.
 */
const reactLike = (hooks: string, extra: string) => `import { ${extra} } from '${hooks}'
import { Words } from './words'

interface CardProps {
  title: string
  tone?: 'plain' | 'loud'
  className?: string
  children?: unknown
}

export function Card({ title, tone = 'plain', className, children, ...rest }: CardProps) {
  return (
    <section className={\`card \${tone} \${className ?? ''}\`} {...rest}>
      <h2 className="card-title">{title}</h2>
      {children}
    </section>
  )
}

export default function Tasks({ first }: { first: string }) {
  const [tasks, setTasks] = useState([{ id: 1, name: first }])
  const [name, setName] = useState('')
  const { addWord } = useContext(Words)
  const [place] = useState(() => (typeof window !== 'undefined' ? window.location.hash : ''))
  const input = useRef<HTMLInputElement>(null)
  const count = useMemo(() => tasks.length, [tasks])

  useEffect(() => {
    document.title = \`\${count} tasks\`
  }, [count])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setName('')
    }
    window.addEventListener('keydown', onKey)
    localStorage.setItem('name', name)
    const saved = setInterval(() => localStorage.setItem('name', name), 60_000)

    return () => {
      window.removeEventListener('keydown', onKey)
      clearInterval(saved)
    }
  }, [name])

  useLayoutEffect(() => {
    input.current?.focus()
    window.scrollTo(0, 0)
  }, [])

  const toTop = useCallback(() => {
    window.scrollTo({ top: 0 })
  }, [])

  const add = () => {
    if (location.pathname === '/full') return
    setTasks([...tasks, { id: tasks.length + 1, name }])
    setName('')
  }

  if (tasks.length > 99) return <p>Too many</p>

  return (
    <Card title="Tasks" className="wide">
      <label htmlFor="name">Name</label>
      <input id="name" ref={input} value={name} onChange={(event) => setName(event.target.value)} />
      <button type="button" onClick={add}>
        {addWord}
      </button>
      <button type="button" onClick={toTop}>
        Top
      </button>
      <ul style={{ display: count > 0 ? 'block' : 'none' }}>
        {tasks.map((task) => (
          <li key={task.id}>{task.name}</li>
        ))}
      </ul>
      {count > 3 && <p>Busy {place}</p>}
      {count > 9 ? <p>Very busy</p> : null}
    </Card>
  )
}
`

export const ORDINARY_COMPONENTS = {
  react: reactLike('react', 'useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState'),
  preact: reactLike('preact/hooks', 'useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState'),
  vue: `import { computed, defineComponent, onBeforeUnmount, onMounted, onUnmounted, ref, watch } from 'vue'

export const Card = defineComponent({
  props: ['title'],
  setup(props: { title: string }, { slots }: { slots: { default?: () => unknown } }) {
    return () => (
      <section class="card">
        <h2>{props.title}</h2>
        {slots.default?.()}
      </section>
    )
  },
})

export function Badge({ text }: { text: string }) {
  return <b class="badge">{text}</b>
}

export default function Tasks() {
  const tasks = ref([{ id: 1, name: 'one' }])
  const name = ref('')
  const count = computed(() => tasks.value.length)

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') name.value = ''
  }

  const add = () => {
    tasks.value.push({ id: tasks.value.length + 1, name: name.value })
  }

  let clock: ReturnType<typeof setInterval> | undefined

  onMounted(() => {
    document.title = \`\${count.value} tasks\`
    window.addEventListener('keydown', onKey)
    clock = setInterval(() => tasks.value.reverse(), 60_000)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKey)
    clearInterval(clock)
  })
  onUnmounted(() => {
    document.title = ''
  })
  watch(count, (now) => {
    localStorage.setItem('count', String(now))
  })

  return () => (
    <div class={\`tasks \${count.value > 3 ? 'busy' : ''}\`} style={{ display: count.value > 0 ? 'block' : 'none' }}>
      <input value={name.value} onInput={(event) => (name.value = (event.target as HTMLInputElement).value)} onChange={add} />
      <ul>
        {tasks.value.map((task) => (
          <li key={task.id}>{task.name}</li>
        ))}
      </ul>
      <Badge text={String(count.value)} />
      {count.value > 3 && <p>Busy</p>}
      {count.value > 9 ? <p>Very busy</p> : null}
    </div>
  )
}
`,
  solid: `import { createEffect, createSignal, For, onCleanup, onMount, Show, splitProps } from 'solid-js'

export function Card(props: { title: string; class?: string; children?: unknown }) {
  const [local, rest] = splitProps(props, ['title', 'children'])

  return (
    <section {...rest}>
      <h2>{local.title}</h2>
      {local.children}
    </section>
  )
}

export default function Tasks() {
  const [tasks, setTasks] = createSignal([{ id: 1, name: 'one' }])
  const [name, setName] = createSignal('')
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setName('')
  }

  createEffect(() => {
    document.title = \`\${tasks().length} tasks\`
    const clock = setInterval(() => setName(''), 60_000)
    onCleanup(() => clearInterval(clock))
  })
  onMount(() => {
    document.querySelector<HTMLInputElement>('#name')?.focus()
  })

  return (
    <Card title="Tasks" class="wide">
      <label for="name">Name</label>
      <input id="name" value={name()} onKeyDown={onKey} onChange={(event) => setName(event.currentTarget.value)} />
      <button type="button" onClick={() => setTasks([...tasks(), { id: tasks().length + 1, name: name() }])}>
        Add
      </button>
      <ul class={\`list \${name()}\`} style={{ 'max-width': '20em' }}>
        <For each={tasks()}>{(task) => <li>{task.name}</li>}</For>
      </ul>
      <Show when={tasks().length > 3}>
        <p>Busy</p>
      </Show>
    </Card>
  )
}
`,
  svelte: `import { afterUpdate, onDestroy, onMount } from 'svelte'
import { writable } from 'svelte/store'

export const tasks = writable([{ id: 1, name: 'one' }])

export function Badge({ text }: { text: string }) {
  return <b class="badge">{text}</b>
}

export default function Tasks() {
  let opened = false
  onMount(() => {
    document.title = 'Tasks'
    opened = true
  })
  afterUpdate(() => {
    window.scrollTo(0, 0)
  })
  onDestroy(() => tasks.set([]))

  return (
    <div class={\`tasks \${opened ? 'on' : ''}\`} style={{ width: '100%' }}>
      <Badge text="one" />
    </div>
  )
}
`,
} as const

/**
 * The same with packages around the framework that have names of Pyreon's too:
 * TanStack Query a `useQuery`, Chakra UI a `<For>`, Emotion a `css` prop.
 */
export const COMPONENTS_WITH_PACKAGES = {
  react: `import { Box, For, Text } from '@chakra-ui/react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { load, loadMore } from './api'

export function Groups({ groups }: { groups: { id: string; names: string[] }[] }) {
  return (
    <Box css={{ display: 'grid' }}>
      {groups.map((group) => (
        <For key={group.id} each={group.names}>
          {(name) => <Text key={name}>{name}</Text>}
        </For>
      ))}
      <For each={groups} key="last">
        {(group) => <Text key={group.id}>{group.names.length}</Text>}
      </For>
    </Box>
  )
}

export function Todos() {
  const { data, isPending } = useQuery({ queryKey: ['todos'], queryFn: load })
  const more = useInfiniteQuery({ queryKey: ['more'], queryFn: loadMore, initialPageParam: 0, getNextPageParam: () => 1 })
  if (isPending) return <p>Loading</p>

  return <Groups groups={[...data, ...(more.data?.pages ?? [])]} />
}
`,
  vue: `import { useQuery } from '@tanstack/vue-query'
import { defineComponent, type VNodeChild } from 'vue'
import { load } from './api'

export const Todos = defineComponent({
  setup() {
    const { data } = useQuery({ queryKey: ['todos'], queryFn: load })

    return () => (<ul>{data.value?.map((todo) => <li key={todo.id}>{todo.name}</li>)}</ul>) as unknown as VNodeChild
  },
})
`,
} as const
