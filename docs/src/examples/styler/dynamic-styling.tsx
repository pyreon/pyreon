import { signal } from '@pyreon/reactivity'
import { styled } from '@pyreon/styler'

type Tone = 'info' | 'success' | 'danger'
const colors: Record<Tone, string> = { info: '#2563eb', success: '#15803d', danger: '#b91c1c' }

const Message = styled('p')<{ $tone: Tone }>`
  margin: 0;
  padding: 0.8em 1em;
  font-size: var(--message-size);
  color: white;
  background: ${(props) => colors[props.$tone]};
  border-radius: 8px;
`

/**
 * Each `$tone` gives `Message` its own CSS class, which is made once, when the message is built.
 * For a value that changes later, set a CSS variable: the slider moves `--message-size`.
 */
export default function DynamicStyling() {
  const size = signal(16)

  return (
    <div class="col">
      <div class="row">
        <label class="row">
          Text size
          <input
            type="range"
            min="12"
            max="28"
            value={size()}
            onInput={(e) => size.set(e.currentTarget.valueAsNumber)}
          />
        </label>
        <span class="badge">{size()}px</span>
      </div>
      <div class="col" style={`--message-size: ${size()}px`}>
        <Message $tone="info">A new version is ready.</Message>
        <Message $tone="success">Your changes are saved.</Message>
        <Message $tone="danger">The file could not be read.</Message>
      </div>
    </div>
  )
}
