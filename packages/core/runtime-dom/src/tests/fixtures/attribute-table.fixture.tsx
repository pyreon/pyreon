import type { ComponentFn } from '@pyreon/core'

/**
 * `attributeTableSource()` as a module. The text here is only its shape: the
 * compiled-fixtures plugin puts the written components in its place before it
 * runs the real transform.
 */
export const DYNAMIC: Record<string, ComponentFn<{ value: unknown }>> = {}
export const STATIC: Record<string, ComponentFn[]> = {}
export const SPREAD: Record<string, ComponentFn<Record<string, unknown>>> = {}
