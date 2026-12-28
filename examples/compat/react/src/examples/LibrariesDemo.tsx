import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { create } from 'zustand'
import { createWithEqualityFn } from 'zustand/traditional'
import Demo from './Demo'

interface Counter {
  count: number
  increment: () => void
}

const useCounter = create<Counter>((set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
}))

// `zustand/traditional` uses `use-sync-external-store`, a CommonJS module that calls `require('react')`.
const useTally = createWithEqualityFn<Counter>((set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
}))

function CounterValue() {
  const count = useCounter((state) => state.count)
  return <strong id="zustand-count">{count}</strong>
}

function TallyValue() {
  const count = useTally((state) => state.count, Object.is)
  return <strong id="zustand-traditional-count">{count}</strong>
}

function SignupForm() {
  const { register, handleSubmit, formState } = useForm<{ email: string }>()
  const [sent, setSent] = useState('')

  return (
    <form id="hook-form" onSubmit={handleSubmit((values) => setSent(values.email))}>
      <input aria-label="Email" {...register('email', { required: 'Enter an email address' })} />
      <button type="submit">Sign up</button>
      <output>{formState.errors.email?.message ?? (sent && `Signed up: ${sent}`)}</output>
    </form>
  )
}

export default function LibrariesDemo() {
  const increment = useCounter((state) => state.increment)
  const incrementTally = useTally((state) => state.increment)

  return (
    <Demo
      title="React Libraries"
      apis="zustand, react-hook-form"
      code={`import { create } from "zustand";
import { useForm } from "react-hook-form";

const useCounter = create((set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
}));

const { register, handleSubmit } = useForm();`}
    >
      <p>
        zustand: <CounterValue /> | zustand/traditional: <TallyValue />
      </p>
      <div class="row">
        <button type="button" onClick={increment}>
          Add to zustand
        </button>
        <button type="button" onClick={incrementTally}>
          Add to zustand/traditional
        </button>
      </div>
      <SignupForm />
    </Demo>
  )
}
