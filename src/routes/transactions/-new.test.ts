import { beforeEach, describe, expect, it, vi } from 'vitest'

import { buildExpensePreview, submitPreviewTransaction } from './-new-transaction-page'

describe('transactions/new', () => {
  const mockSubmitTransaction = vi.fn()
  const mockInvalidate = vi.fn()
  const mockNavigate = vi.fn()

  beforeEach(() => {
    mockSubmitTransaction.mockReset()
    mockSubmitTransaction.mockResolvedValue({ transactionId: 'tx-1' })
    mockNavigate.mockReset()
    mockInvalidate.mockReset()
  })

  it('builds preview allocations before submit', () => {
    const preview = buildExpensePreview({
      title: '午餐',
      payerId: 'bob-id',
      finalYuan: '90',
      rows: [{ userId: 'alice-id', userInput: 'alice', expression: '60+40' }],
      users: [
        { id: 'alice-id', username: 'alice' },
        { id: 'bob-id', username: 'bob' },
      ],
    })

    expect(preview.title).toBe('午餐')
    expect(preview.payerUsername).toBe('bob')
    expect(preview.finalCents).toBe(9000)
    expect(preview.participants).toEqual([
      { userId: 'alice-id', originalExpression: '60+40', order: 0 },
    ])
    expect(preview.allocations).toEqual([
      {
        userId: 'alice-id',
        username: 'alice',
        originalCents: 10000,
        allocatedCents: 9000,
      },
    ])
  })

  it('submits only the preview payload on confirmation', async () => {
    const preview = buildExpensePreview({
      title: '午餐',
      payerId: 'bob-id',
      finalYuan: '90',
      rows: [{ userId: 'alice-id', userInput: 'alice', expression: '60+40' }],
      users: [
        { id: 'alice-id', username: 'alice' },
        { id: 'bob-id', username: 'bob' },
      ],
    })

    await submitPreviewTransaction({
      preview,
      submitFn: mockSubmitTransaction,
      router: {
        invalidate: mockInvalidate,
        navigate: mockNavigate,
      },
    })

    expect(mockSubmitTransaction).toHaveBeenCalledWith({
      data: {
        title: '午餐',
        payerId: 'bob-id',
        finalCents: 9000,
        participants: [{ userId: 'alice-id', originalExpression: '60+40', order: 0 }],
      },
    })
    expect(mockInvalidate).toHaveBeenCalled()
    expect(mockNavigate).toHaveBeenCalledWith({
        to: '/transactions/$transactionId',
        params: { transactionId: 'tx-1' },
    })
  })
})
