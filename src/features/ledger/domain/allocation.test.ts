import { describe, expect, it } from 'vitest'
import { computeAllocations } from './allocation'

describe('computeAllocations', () => {
  it('allocates proportionally and sums to finalCents', () => {
    const payerId = 'p'
    const res = computeAllocations({
      finalCents: 100,
      payerId,
      participants: [
        { userId: 'a', originalCents: 30, order: 0 },
        { userId: 'b', originalCents: 70, order: 1 },
        { userId: payerId, originalCents: 0, order: 2 },
      ],
    })
    expect(res.reduce((s, r) => s + r.allocatedCents, 0)).toBe(100)
    const byId = Object.fromEntries(res.map((r) => [r.userId, r.allocatedCents]))
    expect(byId.a + byId.b + byId[payerId]).toBe(100)
  })

  it('tie-break: same remainder puts payer last for bonus cents', () => {
    // Three equal originals, finalCents=100 → floor 33 each, remainder 1
    const payerId = 'payer'
    const res = computeAllocations({
      finalCents: 100,
      payerId,
      participants: [
        { userId: 'a', originalCents: 1, order: 0 },
        { userId: 'b', originalCents: 1, order: 1 },
        { userId: payerId, originalCents: 1, order: 2 },
      ],
    })
    const byId = Object.fromEntries(res.map((r) => [r.userId, r.allocatedCents]))
    // Payer should not get the +1 when remainders tie
    expect(byId[payerId]).toBe(33)
    expect(byId.a + byId.b).toBe(67)
  })

  it('throws on duplicate user ids', () => {
    expect(() =>
      computeAllocations({
        finalCents: 10,
        payerId: 'a',
        participants: [
          { userId: 'a', originalCents: 5, order: 0 },
          { userId: 'a', originalCents: 5, order: 1 },
        ],
      }),
    ).toThrow('重複')
  })
})
