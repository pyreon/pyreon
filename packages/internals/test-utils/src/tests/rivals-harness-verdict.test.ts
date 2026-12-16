import { describe, expect, it } from 'vitest'
import { judgeOp, type Cell } from '../../../../../scripts/bench/rivals-harness'

/**
 * `styler-floors` marks its zero-runtime arms `ranking: false`. On "new value
 * every render" all three were 4.7–14.8× ahead of Pyreon and the harness still
 * printed `win` (against Emotion), because the verdict looked at ranking rivals
 * only. An exclusion from the ranking must not be able to hide a result.
 */
const cell = (median: number, spread = 0.02): Cell => ({
  median,
  ci: [median * (1 - spread), median * (1 + spread)],
  processes: 5,
})

type Id = 'pyreon' | 'emotion' | 'goober' | 'tailwind' | 'stylex'
const ranking = (id: Id): boolean => id !== 'tailwind' && id !== 'stylex'

describe('rivals-harness judgeOp', () => {
  it('a row that beats every ranking rival but loses to a non-ranking arm is not a bare win', () => {
    const cells = new Map<Id, Cell>([
      ['pyreon', cell(1266)],
      ['emotion', cell(3320)],
      ['goober', cell(307_000)],
      ['tailwind', cell(85.7)],
      ['stylex', cell(270)],
    ])
    const j = judgeOp<Id>('pyreon', cells, ranking)
    expect(j.ranking?.id).toBe('emotion')
    expect(j.ranking?.verdict).toBe('win')
    expect(j.all?.id).toBe('tailwind')
    expect(j.all?.verdict).toBe('loss')
    expect(j.all?.ratio).toBeCloseTo(85.7 / 1266, 5)
    expect(j.summary).toBe('win vs ranking rivals; loss vs all arms')
  })

  it('a row ahead of every arm, floors included, is a plain win', () => {
    const cells = new Map<Id, Cell>([
      ['pyreon', cell(24.4)],
      ['emotion', cell(201)],
      ['goober', cell(124)],
      ['tailwind', cell(60)],
      ['stylex', cell(79.8)],
    ])
    const j = judgeOp<Id>('pyreon', cells, ranking)
    expect(j.ranking?.id).toBe('goober')
    expect(j.all?.id).toBe('tailwind')
    expect(j.summary).toBe('win')
  })

  it('overlapping intervals with the fastest non-ranking arm read as a tie beside the ranking win', () => {
    const cells = new Map<Id, Cell>([
      ['pyreon', cell(24.4, 0.2)],
      ['emotion', cell(201)],
      ['tailwind', cell(28, 0.2)],
    ])
    const j = judgeOp<Id>('pyreon', cells, ranking)
    expect(j.summary).toBe('win vs ranking rivals; tie vs all arms')
  })

  it('with no non-ranking arm both judgements name the same rival', () => {
    const cells = new Map<Id, Cell>([
      ['pyreon', cell(100)],
      ['emotion', cell(50)],
      ['goober', cell(400)],
    ])
    const j = judgeOp<Id>('pyreon', cells, () => true)
    expect(j.ranking?.id).toBe('emotion')
    expect(j.all?.id).toBe('emotion')
    expect(j.summary).toBe('loss')
  })

  it('an op with only non-ranking arms beside Pyreon still gets an all-arms verdict', () => {
    const cells = new Map<Id, Cell>([
      ['pyreon', cell(100)],
      ['tailwind', cell(40)],
    ])
    const j = judgeOp<Id>('pyreon', cells, ranking)
    expect(j.ranking).toBeNull()
    expect(j.summary).toBe('loss vs all arms (no ranking rival)')
  })
})
