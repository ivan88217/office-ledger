import type { PrismaClient } from '@prisma/client'
import { PaymentLogType } from '@prisma/client'

type Tx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>

export async function getOrCreateBalance(
  tx: Tx,
  userId: string,
  peerId: string,
): Promise<{ id: string; expenseCents: number; prepaymentCents: number }> {
  const existing = await tx.accountBalance.findUnique({
    where: { userId_peerId: { userId, peerId } },
  })
  if (existing) {
    return {
      id: existing.id,
      expenseCents: existing.expenseCents,
      prepaymentCents: existing.prepaymentCents,
    }
  }
  const created = await tx.accountBalance.create({
    data: { userId, peerId, expenseCents: 0, prepaymentCents: 0 },
  })
  return {
    id: created.id,
    expenseCents: created.expenseCents,
    prepaymentCents: created.prepaymentCents,
  }
}

/**
 * 建立一筆「B 應付給 A（墊款人）」的消費債務，先沖 B→A 的預付款，再記剩餘消費債務。
 * expense 語意（以 B 相對於 A）：負數表示 B 欠 A；正數表示 A 欠 B。
 */
export async function applyExpenseDebtForParticipant(
  tx: Tx,
  params: {
    debtorId: string
    creditorId: string
    debtCents: number
    transactionId: string
  },
): Promise<void> {
  const { debtorId, creditorId, debtCents, transactionId } = params
  if (debtCents <= 0) return

  const forward = await getOrCreateBalance(tx, debtorId, creditorId)
  const reverse = await getOrCreateBalance(tx, creditorId, debtorId)

  const prepayAvailable = Math.max(0, forward.prepaymentCents)
  const applyPrepay = Math.min(prepayAvailable, debtCents)
  const debtRemain = debtCents - applyPrepay

  if (applyPrepay > 0) {
    await tx.accountBalance.update({
      where: { id: forward.id },
      data: { prepaymentCents: forward.prepaymentCents - applyPrepay },
    })
    await tx.accountBalance.update({
      where: { id: reverse.id },
      data: { prepaymentCents: reverse.prepaymentCents + applyPrepay },
    })
    await tx.paymentLog.create({
      data: {
        fromUserId: debtorId,
        toUserId: creditorId,
        amountCents: applyPrepay,
        type: PaymentLogType.EXPENSE_PREPAY_APPLY,
        transactionId,
        note: '沖抵預付款',
      },
    })
  }

  if (debtRemain > 0) {
    await tx.accountBalance.update({
      where: { id: forward.id },
      data: { expenseCents: forward.expenseCents - debtRemain },
    })
    await tx.accountBalance.update({
      where: { id: reverse.id },
      data: { expenseCents: reverse.expenseCents + debtRemain },
    })
    await tx.paymentLog.create({
      data: {
        fromUserId: debtorId,
        toUserId: creditorId,
        amountCents: debtRemain,
        type: PaymentLogType.EXPENSE_DEBT,
        transactionId,
      },
    })
  }
}

export async function applyPrepayment(
  tx: Tx,
  params: { fromUserId: string; toUserId: string; amountCents: number },
): Promise<void> {
  const { fromUserId, toUserId, amountCents } = params
  if (amountCents <= 0) return

  const forward = await getOrCreateBalance(tx, fromUserId, toUserId)
  const reverse = await getOrCreateBalance(tx, toUserId, fromUserId)

  await tx.accountBalance.update({
    where: { id: forward.id },
    data: { prepaymentCents: forward.prepaymentCents + amountCents },
  })
  await tx.accountBalance.update({
    where: { id: reverse.id },
    data: { prepaymentCents: reverse.prepaymentCents - amountCents },
  })

  await tx.paymentLog.create({
    data: {
      fromUserId,
      toUserId,
      amountCents,
      type: PaymentLogType.PREPAYMENT,
      note: '預付款',
    },
  })
}

/** 還款：減少「我欠對方」的消費債務（fromUser 付給 toUser） */
export async function applySettlement(
  tx: Tx,
  params: { fromUserId: string; toUserId: string; amountCents: number },
): Promise<void> {
  const { fromUserId, toUserId, amountCents } = params
  if (amountCents <= 0) return

  const forward = await getOrCreateBalance(tx, fromUserId, toUserId)
  const reverse = await getOrCreateBalance(tx, toUserId, fromUserId)

  const owedByFrom = -forward.expenseCents
  if (owedByFrom < amountCents) {
    throw new Error('還款金額超過目前消費欠款，請調整金額')
  }

  await tx.accountBalance.update({
    where: { id: forward.id },
    data: { expenseCents: forward.expenseCents + amountCents },
  })
  await tx.accountBalance.update({
    where: { id: reverse.id },
    data: { expenseCents: reverse.expenseCents - amountCents },
  })

  await tx.paymentLog.create({
    data: {
      fromUserId,
      toUserId,
      amountCents,
      type: PaymentLogType.SETTLEMENT,
      note: '還款',
    },
  })
}
