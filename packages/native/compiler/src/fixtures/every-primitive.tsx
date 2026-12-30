import { signal } from '@pyreon/reactivity'
import {
  Stack, Inline, Layer, Scroll, Text, Image, Video, Audio, Transition, Link, Modal, Press, WebView, Field, Select, Gesture,
  Canvas, CanvasRect, CanvasCircle, CanvasLine, CanvasPath, CanvasText,
  Tabs, Tab, Split,
} from '@pyreon/primitives'
import { For } from '@pyreon/core'

export function ProbeApp() {
  const open = signal(false)
  const shown = signal(true)
  const day = signal('2026-10-22')
  const fruit = signal('')
  const notes = signal('')
  const rows = signal(4)
  const zoom = signal(1)
  const dx = signal(0)
  const turn = signal(0)
  const pts = signal([{ x: 10, y: 20 }, { x: 40, y: 50 }])
  const trail = signal('M0 0 L10 10')
  const tab = signal('home')
  const picked = signal('')

  return (
    <Stack margin={4} marginX={2} marginY={1} padding={2} background="primary" radius="md">
      <Inline margin={2} gap={2}>
        <Text color="primary" size="lg" weight="bold">hello</Text>
        <WebView html="<p>row</p>" grow data-testid="probe-web-row" />
      </Inline>
      <WebView src="probe.html" data-testid="probe-web" />
      <WebView src="probe.html" grow padding={1} data-testid="probe-web-grow" />
      <Layer margin={1}>
        <WebView html="<p>layer</p>" grow />
        <Image src="https://x.test/a.png" alt="remote cover" fit="cover" />
      </Layer>
      <Scroll margin={1} axis="horizontal">
        <Image src="https://x.test/b.png" alt="remote contain" fit="contain" width={100} height={50} />
        <Image src="https://x.test/c.png" alt="remote fill" fit="fill" />
        <Image src="https://x.test/d.png" alt="remote none" fit="none" />
      </Scroll>
      <Video src="https://x.test/a.mp4" controls={false} autoPlay loop muted />
      <Audio src="https://x.test/a.mp3" data-testid="probe-audio" accessibilityLabel="Audio" />
      <Transition show={shown()} name="slideUp" data-testid="probe-trans" accessibilityLabel="Fading">
        <Text>animated</Text>
      </Transition>
      <Link to="/next" data-testid="probe-link" accessibilityLabel="Go next">next</Link>
      <Press onPress={() => open.set(true)} disabled><Text>tap</Text></Press>
      <Field kind="date" value={day} onChangeText={(v) => day.set(v)} min="2026-01-01" max="2026-12-31" data-testid="probe-day" />
      <Field kind="time" value={day()} onChangeText={(v) => day.set(v)} placeholder="Time" />
      <Field kind="datetime" value={day} onChangeText={(v) => day.set(v)} disabled />
      <Select value={fruit()} options={[{ value: 'a', label: 'Apple' }, { value: 'p', label: 'Pear', disabled: true }]} onChange={(v) => fruit.set(v)} placeholder="Fruit" data-testid="probe-select" />
      <Gesture
        data-testid="probe-gesture"
        onPan={(e) => dx.set(e.dx)}
        onPinch={(e) => { zoom.set(e.scale); if (e.phase === 'end') open.set(false) }}
        onRotate={(e) => turn.set(e.degrees)}
      >
        <Layer translateX={dx()} translateY={-4} scale={zoom()} rotate={turn()}>
          <Text rotate={15}>transformed</Text>
        </Layer>
      </Gesture>
      <Canvas width={200} height={120} background="surface" data-testid="probe-canvas" rotate={-3}>
        <CanvasRect x={4} y={4} width={dx()} height={40} radius={6} fill="primary" stroke="#00000080" strokeWidth={1.5} />
        <CanvasCircle cx={100} cy={60} r={zoom()} />
        <CanvasLine x1={0} y1={119} x2={199} y2={119} stroke="muted" />
        <CanvasPath d={trail()} stroke="danger" strokeWidth={3} />
        <CanvasPath d="M10 10 h20 v20 a10 10 0 0 1 -20 0 z" fill="success" />
        <For each={pts()} by={(p) => p.x}>
          {(p) => <CanvasCircle cx={p.x} cy={p.y} r={4} fill="warning" />}
        </For>
        <CanvasText x={8} y={90} size={12} fill="secondary">Zoom {zoom()}</CanvasText>
      </Canvas>
      <Field value={notes} onChangeText={(v) => notes.set(v)} kind="email" onSubmit={() => open.set(true)} />
      <Field multiline value={notes} onChangeText={(v) => notes.set(v)} placeholder="Notes" data-testid="probe-notes" />
      <Field multiline lines={rows()} value={notes()} onChangeText={(v) => notes.set(v)} />
      <Tabs value={tab} onChange={(v) => tab.set(v)} data-testid="probe-tabs">
        <Tab value="home" label="Home" icon="home" data-testid="probe-tab-home">
          <Text>home tab</Text>
        </Tab>
        <Tab value="inbox" label="Inbox" icon="email">
          <Split
            sidebar={<Press onPress={() => picked.set('a')}><Text>row a</Text></Press>}
            showDetail={picked() !== ''}
            onBack={() => picked.set('')}
            data-testid="probe-split"
          >
            <Text>{picked()}</Text>
          </Split>
        </Tab>
      </Tabs>
      <Modal open={open()} onClose={() => open.set(false)} data-testid="probe-modal" accessibilityLabel="Dialog" aria-hidden={!open()} role={open() ? 'heading' : undefined}>
        <Text>modal body</Text>
      </Modal>
    </Stack>
  )
}
