import React from 'react'
import ReactDOM from 'react-dom'
import type { FC, ReactNode } from 'react'
import Demo from './Demo'

const Badge: React.FC<{ label: React.ReactNode }> = (props) => <strong>{props.label}</strong>
const Note: FC<{ children?: ReactNode }> = (props) => <p class="muted">{props.children}</p>

export default function DefaultImportDemo() {
  const [count, setCount] = React.useState(0)

  return (
    <Demo
      title="Default Import"
      apis="React, ReactDOM"
      code={`import React from "react";
import ReactDOM from "react-dom";

const [count, setCount] = React.useState(0);

{ReactDOM.createPortal(<p>…</p>, document.body)}`}
    >
      <button type="button" onClick={() => setCount((c) => c + 1)}>
        Add one
      </button>
      <Badge label={count} />
      {ReactDOM.createPortal(<div id="default-import-portal">portal {count}</div>, document.body)}
      <Note>The same functions as the named imports</Note>
    </Demo>
  )
}
