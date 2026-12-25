import { h } from '@pyreon/core'
import { providerCases } from '@pyreon/test-utils/provider-cases'
import { FormProvider } from '../context'
import { useForm } from '../use-form'

const form = () => useForm({ initialValues: { email: '' }, onSubmit: () => {} })
providerCases('<FormProvider>', (children) => h(FormProvider as never, { form: form() }, children))
