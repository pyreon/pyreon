import { isNativeCompat } from '@pyreon/core/compat'
import { describe, expect, it } from 'vitest'
import { Col, Container, Row } from '..'

describe('native-compat markers — @pyreon/coolgrid', () => {
  it.each(Object.entries({ Col, Container, Row }))('%s is marked native', (_name, component) => {
    expect(isNativeCompat(component)).toBe(true)
  })
})
