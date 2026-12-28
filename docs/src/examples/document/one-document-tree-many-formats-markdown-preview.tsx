import { Document, Heading, Page, render, Table, Text } from '@pyreon/document'
import { createResource, signal } from '@pyreon/reactivity'

const regions = [
  ['US', '$1.2M', '+30%'],
  ['EU', '$800K', '+15%'],
  ['APAC', '$500K', '+40%'],
]

function Report(props: { title: string; revenue: string; growth: string }) {
  return (
    <Document title={props.title}>
      <Page>
        <Heading level={1}>{props.title}</Heading>
        <Text>{`Revenue grew ${props.growth}% quarter over quarter.`}</Text>
        <Table columns={['Region', 'Revenue', 'Growth']} rows={regions} />
        <Text bold>{`Total: ${props.revenue}`}</Text>
      </Page>
    </Document>
  )
}

function Field(props: { label: string; value: string; onInput: (value: string) => void }) {
  return (
    <label class="col" style={{ gap: '4px', flex: '1 1 140px' }}>
      {props.label}
      <input value={props.value} onInput={(e) => props.onInput(e.currentTarget.value)} />
    </label>
  )
}

/**
 * Edit a field: the report is built again and rendered as Markdown.
 * `render(report, 'pdf')` or `'docx'` would make a file from the same report.
 */
export default function OneDocumentTreeManyFormatsMarkdownPreview() {
  const title = signal('Q4 Sales Report')
  const revenue = signal('$2.5M')
  const growth = signal('25')

  const markdown = createResource(
    () => ({ title: title(), revenue: revenue(), growth: growth() }),
    (data) => render(<Report {...data} />, 'md'),
  )

  return (
    <div class="col">
      <div class="row">
        <Field label="Title" value={title()} onInput={(value) => title.set(value)} />
        <Field label="Revenue" value={revenue()} onInput={(value) => revenue.set(value)} />
        <Field label="Growth in %" value={growth()} onInput={(value) => growth.set(value)} />
      </div>
      <pre class="card" style={{ margin: '0', whiteSpace: 'pre-wrap', overflowX: 'auto' }}>
        {markdown.data()}
      </pre>
    </div>
  )
}
