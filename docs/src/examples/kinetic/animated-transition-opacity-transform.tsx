import { kinetic } from '@pyreon/kinetic'
import { signal } from '@pyreon/reactivity'

const Panel = kinetic('div')
  .enter({ opacity: 0, transform: 'translateY(-12px)' })
  .enterTo({ opacity: 1, transform: 'translateY(0)' })
  .enterTransition('opacity 300ms ease-out, transform 300ms ease-out')
  .leave({ opacity: 1, transform: 'translateY(0)' })
  .leaveTo({ opacity: 0, transform: 'translateY(-12px)' })
  .leaveTransition('opacity 200ms ease-in, transform 200ms ease-in')

/**
 * The panel fades and slides in, and does the reverse when it leaves.
 * After the last frame it is removed from the page, which the status line reports.
 */
export default function AnimatedTransitionOpacityTransform() {
  const open = signal(true)
  const status = signal('The panel is on the page.')

  return (
    <div class="col" style={{ minHeight: '150px' }}>
      <div class="row">
        <button onClick={() => open.update((value) => !value)}>
          {open() ? 'Hide' : 'Show'} the panel
        </button>
        <output class="muted">{status()}</output>
      </div>
      <Panel
        class="card"
        show={() => open()}
        onEnter={() => status.set('The panel is on the page.')}
        onAfterLeave={() => status.set('The panel is removed.')}
      >
        <strong>Order sent</strong>
        <div class="muted">You will get an email in a few minutes.</div>
      </Panel>
    </div>
  )
}
