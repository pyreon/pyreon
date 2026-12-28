/**
 * End-to-end tests for `@pyreon/react-compat` running in real Chromium.
 *
 * The compat layer's value prop is "behaves like real React in a real
 * app" — vitest-browser smoke tests prove the shim's surface but not
 * that an app shipping React code runs end-to-end through Pyreon's
 * reactive engine. This suite exercises the example app at
 * `examples/compat/react` to close that gap.
 *
 * A re-render changes the DOM in place, as in React, so an element handle taken
 * before a click is still the element on the page after it. The browser tests
 * in `react-compat-rerender.browser.test.tsx` cover focus, caret and scroll.
 */

import { expect, test } from '@playwright/test'

test.describe('react-compat — real-app smoke', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test('app boots + renders header + counter component', async ({ page }) => {
    await expect(page.locator('h1')).toHaveText('Pyreon — React Compat')
    await expect(page.locator('#app-root')).toBeVisible()
    // The UseStateDemo renders "Count: <strong>0</strong>" inside the first demo section.
    await expect(page.locator('section.demo').first()).toBeVisible()
    await expect(page.locator('section.demo').first()).toContainText('Count:')
  })

  test('useState — clicking Increment updates DOM through the compat re-render path', async ({
    page,
  }) => {
    const useStateDemo = page.locator('section.demo').first()
    // Start at 0 (from initialValue in UseStateDemo).
    await expect(useStateDemo).toContainText('Count:')
    await expect(useStateDemo.locator('strong').first()).toHaveText('0')

    const shown = await useStateDemo.locator('strong').first().elementHandle()

    // Click Increment three times.
    const incrementBtn = useStateDemo.locator('button', { hasText: 'Increment' })
    await incrementBtn.click()
    await incrementBtn.click()
    await incrementBtn.click()
    await expect(useStateDemo.locator('strong').first()).toHaveText('3')
    // The same element as before the clicks.
    expect(await shown?.textContent()).toBe('3')

    // Decrement once — verifies the same path on the reverse direction.
    await useStateDemo.locator('button', { hasText: 'Decrement' }).click()
    await expect(useStateDemo.locator('strong').first()).toHaveText('2')

    // Reset clears state.
    await useStateDemo.locator('button', { hasText: 'Reset' }).click()
    await expect(useStateDemo.locator('strong').first()).toHaveText('0')
  })

  test('multiple demos can co-exist + interact independently (lifecycle smoke)', async ({
    page,
  }) => {
    // The example app mounts ~14 demo sections. They each have their own
    // hook state. Verifying independence + no console errors covers the
    // "mount/unmount lifecycle works for many components" surface.
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text()
        // Filter dev-warn noise that's not actually an error
        if (text.includes('favicon')) return
        errors.push(text)
      }
    })

    const demos = page.locator('section.demo')
    await expect(demos).not.toHaveCount(0)
    const count = await demos.count()
    expect(count).toBeGreaterThanOrEqual(10) // app declares 14, allow drift

    // Click Increment in the first demo. This proves at least one component
    // is interactive after the full app finished mounting.
    await demos.first().locator('button', { hasText: 'Increment' }).click()
    await expect(demos.first().locator('strong').first()).toHaveText('1')

    expect(errors).toEqual([])
  })

  test('import React from "react" and import ReactDOM from "react-dom"', async ({ page }) => {
    const demo = page.locator('section.demo', { hasText: 'Default Import' })
    await demo.getByRole('button', { name: 'Add one' }).click()

    await expect(demo.locator('strong')).toHaveText('1')
    await expect(page.locator('#default-import-portal')).toHaveText('portal 1')
  })

  test('zustand: a store shared by two components', async ({ page }) => {
    await page.getByRole('button', { name: 'Add to zustand', exact: true }).click()

    await expect(page.locator('#zustand-count')).toHaveText('1')
    await expect(page.locator('#zustand-traditional-count')).toHaveText('0')
  })

  test('zustand/traditional: a CommonJS dependency that calls require("react")', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Add to zustand/traditional' }).click()

    await expect(page.locator('#zustand-traditional-count')).toHaveText('1')
  })

  test('React Hook Form: validation, then submit', async ({ page }) => {
    const form = page.locator('#hook-form')
    await form.getByRole('button', { name: 'Sign up' }).click()
    await expect(form.locator('output')).toHaveText('Enter an email address')

    await form.getByLabel('Email').fill('ada@example.com')
    await form.getByRole('button', { name: 'Sign up' }).click()
    await expect(form.locator('output')).toHaveText('Signed up: ada@example.com')
  })
})
