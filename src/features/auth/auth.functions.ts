import { createServerFn } from '@tanstack/react-start'
import { deleteCookie, getCookie, setCookie } from '@tanstack/react-start/server'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { PrepaymentRequestKind, PrepaymentRequestStatus } from '@prisma/client'
import { prisma } from '#/lib/db/prisma'
import { computeAllocations } from '#/features/ledger/domain/allocation'
import {
  getRemainingTransactionDebtCents,
  reconcileReceivableExpenseItems,
  summarizePairLedger,
} from '#/features/ledger/domain/ledger-state'
import { parseAdditionExpressionToCents } from '#/features/ledger/domain/parse-addition'
import { yuanToCents } from '#/lib/money/dollars'
import { validatePasswordChangeInput } from '#/features/auth/change-password'
import {
  applyExpenseDebtForParticipant,
  applyPrepayment,
  applyPrepaymentRefund,
  applySettlement,
} from '#/features/ledger/server/ledger.service.server'
import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SEC } from '#/features/auth/session-constants'

function cookieOpts() {
  const secure = process.env.NODE_ENV === 'production'
  return {
    httpOnly: true as const,
    secure,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_MAX_AGE_SEC,
  }
}

async function resolveSessionUserId(): Promise<string | null> {
  const token = getCookie(SESSION_COOKIE_NAME)
  if (!token) return null
  const session = await prisma.session.findUnique({
    where: { token },
    include: { user: true },
  })
  if (!session || session.expiresAt < new Date()) {
    return null
  }
  return session.userId
}

export const getSessionUser = createServerFn({ method: 'GET' }).handler(async () => {
  const userId = await resolveSessionUserId()
  if (!userId) return { user: null as null | { id: string; username: string; email: string } }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, email: true },
  })
  return { user }
})

export const registerUser = createServerFn({ method: 'POST' })
  .inputValidator(
    (d: { username: string; email: string; password: string }) => d,
  )
  .handler(async ({ data }) => {
    const username = data.username.trim()
    const email = data.email.trim().toLowerCase()
    if (username.length < 2) throw new Error('使用者名稱至少 2 字元')
    if (!email.includes('@')) throw new Error('請輸入有效 Email')
    if (data.password.length < 6) throw new Error('密碼至少 6 字元')

    const exists = await prisma.user.findFirst({
      where: { OR: [{ email }, { username }] },
    })
    if (exists) throw new Error('此 Email 或使用者名稱已被使用')

    const passwordHash = await bcrypt.hash(data.password, 10)
    const user = await prisma.user.create({
      data: { username, email, passwordHash },
    })

    const token = randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SEC * 1000)
    await prisma.session.create({
      data: { token, userId: user.id, expiresAt },
    })
    setCookie(SESSION_COOKIE_NAME, token, cookieOpts())

    return { ok: true as const, userId: user.id }
  })

export const loginUser = createServerFn({ method: 'POST' })
  .inputValidator((d: { email: string; password: string }) => d)
  .handler(async ({ data }) => {
    const email = data.email.trim().toLowerCase()
    const user = await prisma.user.findUnique({ where: { email } })
    if (!user) throw new Error('帳號或密碼錯誤')
    const ok = await bcrypt.compare(data.password, user.passwordHash)
    if (!ok) throw new Error('帳號或密碼錯誤')

    const token = randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SEC * 1000)
    await prisma.session.create({
      data: { token, userId: user.id, expiresAt },
    })
    setCookie(SESSION_COOKIE_NAME, token, cookieOpts())

    return { ok: true as const, userId: user.id }
  })

export const logoutUser = createServerFn({ method: 'POST' }).handler(async () => {
  const token = getCookie(SESSION_COOKIE_NAME)
  if (token) {
    await prisma.session.deleteMany({ where: { token } })
  }
  deleteCookie(SESSION_COOKIE_NAME, { path: '/' })
  return { ok: true as const }
})

export const changePassword = createServerFn({ method: 'POST' })
  .inputValidator((d: { currentPassword: string; newPassword: string; confirmPassword: string }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')

    validatePasswordChangeInput(data)

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true },
    })
    if (!user) throw new Error('找不到使用者')

    const currentPasswordMatches = await bcrypt.compare(data.currentPassword, user.passwordHash)
    if (!currentPasswordMatches) throw new Error('目前密碼錯誤')

    const newPasswordHash = await bcrypt.hash(data.newPassword, 10)
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newPasswordHash },
    })

    return { ok: true as const }
  })

export const listUsersForSelect = createServerFn({ method: 'GET' }).handler(async () => {
  const userId = await resolveSessionUserId()
  if (!userId) throw new Error('請先登入')
  const users = await prisma.user.findMany({
    orderBy: { username: 'asc' },
    select: { id: true, username: true },
  })
  return { users, currentUserId: userId }
})

/** 已登入者可預先建立同事帳號（不必等對方自行註冊）。未填 Email 時產生唯一占位信箱供登入。 */
export const createColleague = createServerFn({ method: 'POST' })
  .inputValidator((d: { username: string; password: string; email?: string }) => d)
  .handler(async ({ data }) => {
    const sessionUserId = await resolveSessionUserId()
    if (!sessionUserId) throw new Error('請先登入')

    const username = data.username.trim()
    if (username.length < 2) throw new Error('使用者名稱至少 2 字元')
    if (data.password.length < 6) throw new Error('初始密碼至少 6 字元')

    let email = (data.email ?? '').trim().toLowerCase()
    if (email && !email.includes('@')) throw new Error('請輸入有效 Email')

    if (!email) {
      for (let i = 0; i < 24; i++) {
        const candidate = `pending.${randomBytes(12).toString('hex')}@colleagues.office-ledger`
        const taken = await prisma.user.findUnique({ where: { email: candidate } })
        if (!taken) {
          email = candidate
          break
        }
      }
      if (!email) throw new Error('無法產生占位信箱，請稍後再試')
    }

    const exists = await prisma.user.findFirst({
      where: { OR: [{ email }, { username }] },
    })
    if (exists) throw new Error('此 Email 或使用者名稱已被使用')

    const passwordHash = await bcrypt.hash(data.password, 10)
    const user = await prisma.user.create({
      data: { username, email, passwordHash },
    })

    return {
      ok: true as const,
      userId: user.id,
      username: user.username,
      email: user.email,
      emailWasGenerated: !data.email?.trim(),
    }
  })

export const listOfficeColleagues = createServerFn({ method: 'GET' }).handler(async () => {
  const userId = await resolveSessionUserId()
  if (!userId) throw new Error('請先登入')
  const colleagues = await prisma.user.findMany({
    orderBy: { username: 'asc' },
    select: { id: true, username: true, email: true, createdAt: true },
  })
  return { colleagues }
})

export const createExpenseTransaction = createServerFn({ method: 'POST' })
  .inputValidator(
    (d: {
      title: string
      payerId: string
      finalCents: number
      participants: { userId: string; originalExpression: string; order: number }[]
    }) => d,
  )
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')

    const title = data.title.trim()
    if (!title) throw new Error('請輸入交易標題')

    const payerExists = await prisma.user.findUnique({ where: { id: data.payerId } })
    if (!payerExists) throw new Error('付款人不存在')

    const parsed = data.participants.map((p) => ({
      userId: p.userId,
      originalCents: yuanToCents(parseAdditionExpressionToCents(p.originalExpression)),
      order: p.order,
    }))

    const allocations = computeAllocations({
      finalCents: data.finalCents,
      participants: parsed,
    })

    const tx = await prisma.$transaction(async (ptx) => {
      const t = await ptx.transaction.create({
        data: {
          title,
          payerId: data.payerId,
          finalCents: data.finalCents,
          participants: allocations.map((a) => ({
            userId: a.userId,
            originalCents: a.originalCents,
            allocatedCents: a.allocatedCents,
          })),
        },
      })

      for (const a of allocations) {
        if (a.userId === data.payerId) continue
        if (a.allocatedCents <= 0) continue
        await applyExpenseDebtForParticipant(ptx, {
          debtorId: a.userId,
          creditorId: data.payerId,
          debtCents: a.allocatedCents,
          transactionId: t.id,
        })
      }

      return t
    })

    return { ok: true as const, transactionId: tx.id }
  })

export const createPrepaymentEntry = createServerFn({ method: 'POST' })
  .inputValidator(
    (d: {
      direction: 'PAYER_TO_RECEIVER' | 'RECEIVER_RECORDS_PAYER'
      peerUserId: string
      amountCents: number
    }) => d,
  )
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')
    if (data.peerUserId === userId) throw new Error('對象不可為自己')
    if (!Number.isInteger(data.amountCents) || data.amountCents <= 0) {
      throw new Error('金額必須為正整數（分）')
    }
    const peer = await prisma.user.findUnique({ where: { id: data.peerUserId } })
    if (!peer) throw new Error('對象不存在')

    const fromUserId = data.direction === 'PAYER_TO_RECEIVER' ? userId : data.peerUserId
    const toUserId = data.direction === 'PAYER_TO_RECEIVER' ? data.peerUserId : userId

    await prisma.$transaction(async (ptx) => {
      if (data.direction === 'RECEIVER_RECORDS_PAYER') {
        await applyPrepayment(ptx, {
          fromUserId,
          toUserId,
          amountCents: data.amountCents,
        })
        return
      }

      await ptx.prepaymentRequest.create({
        data: {
          fromUserId,
          toUserId,
          amountCents: data.amountCents,
          createdByUserId: userId,
          kind: PrepaymentRequestKind.PREPAYMENT,
          status: PrepaymentRequestStatus.PENDING,
        },
      })
    })

    return {
      ok: true as const,
      requiresConfirmation: data.direction === 'PAYER_TO_RECEIVER',
    }
  })

export const confirmPrepaymentRequest = createServerFn({ method: 'POST' })
  .inputValidator((d: { requestId: string }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')

    await prisma.$transaction(async (ptx) => {
      const request = await ptx.prepaymentRequest.findUnique({
        where: { id: data.requestId },
      })
      if (!request) throw new Error('找不到待確認預付款')
      if (request.toUserId !== userId) throw new Error('你無權確認此預付款')
      if (request.status !== PrepaymentRequestStatus.PENDING) {
        throw new Error('此預付款已處理')
      }

      if (request.kind === PrepaymentRequestKind.PREPAYMENT) {
        await applyPrepayment(ptx, {
          fromUserId: request.fromUserId,
          toUserId: request.toUserId,
          amountCents: request.amountCents,
        })
      } else {
        await applyPrepaymentRefund(ptx, {
          fromUserId: request.fromUserId,
          toUserId: request.toUserId,
          amountCents: request.amountCents,
        })
      }

      await ptx.prepaymentRequest.update({
        where: { id: request.id },
        data: { status: PrepaymentRequestStatus.CONFIRMED, confirmedAt: new Date() },
      })
    })

    return { ok: true as const }
  })

export const createPrepaymentRefundRequest = createServerFn({ method: 'POST' })
  .inputValidator((d: { peerUserId: string; amountCents: number }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')
    if (data.peerUserId === userId) throw new Error('對象不可為自己')
    if (!Number.isInteger(data.amountCents) || data.amountCents <= 0) {
      throw new Error('金額必須為正整數（分）')
    }
    const peer = await prisma.user.findUnique({ where: { id: data.peerUserId } })
    if (!peer) throw new Error('對象不存在')

    await prisma.$transaction(async (ptx) => {
      const pairLogs = await ptx.paymentLog.findMany({
        where: {
          OR: [{ fromUserId: userId, toUserId: data.peerUserId }, { fromUserId: data.peerUserId, toUserId: userId }],
        },
        select: {
          id: true,
          fromUserId: true,
          toUserId: true,
          type: true,
          amountCents: true,
          transactionId: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      })
      const pairSummary = summarizePairLedger({
        userId,
        peerId: data.peerUserId,
        logs: pairLogs,
      })
      const pendingOutgoingRefunds = await ptx.prepaymentRequest.findMany({
        where: {
          fromUserId: userId,
          toUserId: data.peerUserId,
          kind: PrepaymentRequestKind.REFUND,
          status: PrepaymentRequestStatus.PENDING,
        },
        select: { amountCents: true },
      })
      const pendingReservedCents = pendingOutgoingRefunds.reduce((sum, r) => sum + r.amountCents, 0)
      const refundable = Math.max(0, pairSummary.peerPrepaymentBalanceCents - pendingReservedCents)
      if (refundable < data.amountCents) {
        throw new Error('返還金額超過對方已預付給你的餘額')
      }
      await ptx.prepaymentRequest.create({
        data: {
          fromUserId: userId,
          toUserId: data.peerUserId,
          amountCents: data.amountCents,
          kind: PrepaymentRequestKind.REFUND,
          createdByUserId: userId,
          status: PrepaymentRequestStatus.PENDING,
        },
      })
    })

    return { ok: true as const }
  })

export const recordPeerRefundToMe = createServerFn({ method: 'POST' })
  .inputValidator((d: { peerUserId: string; amountCents: number }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')
    if (data.peerUserId === userId) throw new Error('對象不可為自己')
    if (!Number.isInteger(data.amountCents) || data.amountCents <= 0) {
      throw new Error('金額必須為正整數（分）')
    }
    const peer = await prisma.user.findUnique({ where: { id: data.peerUserId } })
    if (!peer) throw new Error('對象不存在')

    await prisma.$transaction(async (ptx) => {
      await applyPrepaymentRefund(ptx, {
        fromUserId: data.peerUserId,
        toUserId: userId,
        amountCents: data.amountCents,
      })
    })

    return { ok: true as const }
  })

export const createSettlementEntry = createServerFn({ method: 'POST' })
  .inputValidator((d: { toUserId: string; amountCents: number }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')
    if (data.toUserId === userId) throw new Error('還款對象不可為自己')
    if (!Number.isInteger(data.amountCents) || data.amountCents <= 0) {
      throw new Error('金額必須為正整數（分）')
    }

    await prisma.$transaction(async (ptx) => {
      await applySettlement(ptx, {
        fromUserId: userId,
        toUserId: data.toUserId,
        amountCents: data.amountCents,
      })
    })

    return { ok: true as const }
  })

export const recordPeerSettlementReceived = createServerFn({ method: 'POST' })
  .inputValidator((d: { peerUserId: string; amountCents: number }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')
    if (data.peerUserId === userId) throw new Error('對象不可為自己')
    if (!Number.isInteger(data.amountCents) || data.amountCents <= 0) {
      throw new Error('金額必須為正整數（分）')
    }

    const peer = await prisma.user.findUnique({ where: { id: data.peerUserId } })
    if (!peer) throw new Error('對象不存在')

    await prisma.$transaction(async (ptx) => {
      await applySettlement(ptx, {
        fromUserId: data.peerUserId,
        toUserId: userId,
        amountCents: data.amountCents,
      })
    })

    return { ok: true as const }
  })

export const settlePeerExpenseItem = createServerFn({ method: 'POST' })
  .inputValidator((d: { peerUserId: string; debtLogId: string }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')
    if (data.peerUserId === userId) throw new Error('對象不可為自己')

    await prisma.$transaction(async (ptx) => {
      const debtAndSettlementLogs = await ptx.paymentLog.findMany({
        where: {
          fromUserId: data.peerUserId,
          toUserId: userId,
          type: { in: ['EXPENSE_DEBT', 'SETTLEMENT', 'EXPENSE_PREPAY_APPLY'] },
        },
        orderBy: { createdAt: 'asc' },
      })
      const reconciledReceivableItems = reconcileReceivableExpenseItems({
        debtorId: data.peerUserId,
        creditorId: userId,
        logs: debtAndSettlementLogs,
      })
      const targetItem = reconciledReceivableItems.find((item) => item.debtLogId === data.debtLogId)
      if (!targetItem || targetItem.remainingCents <= 0) {
        throw new Error('此款項已無需銷帳')
      }

      await applySettlement(ptx, {
        fromUserId: data.peerUserId,
        toUserId: userId,
        amountCents: targetItem.remainingCents,
        transactionId: targetItem.transactionId ?? null,
      })
    })

    return { ok: true as const }
  })

export const settleTransactionParticipant = createServerFn({ method: 'POST' })
  .inputValidator((d: { transactionId: string; participantUserId: string }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')

    await prisma.$transaction(async (ptx) => {
      const tx = await ptx.transaction.findUnique({
        where: { id: data.transactionId },
      })
      if (!tx) throw new Error('找不到交易')
      if (tx.payerId !== userId) throw new Error('只有付款人可在此銷帳')
      if (data.participantUserId === tx.payerId) throw new Error('付款人本身不可銷帳')

      const participant = tx.participants.find((p) => p.userId === data.participantUserId)
      if (!participant) throw new Error('參與者不在此交易中')

      const participantLogs = await ptx.paymentLog.findMany({
        where: {
          fromUserId: data.participantUserId,
          toUserId: tx.payerId,
          type: { in: ['EXPENSE_DEBT', 'SETTLEMENT', 'EXPENSE_PREPAY_APPLY'] },
        },
        select: {
          id: true,
          fromUserId: true,
          toUserId: true,
          amountCents: true,
          type: true,
          transactionId: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      })
      const settleableCents = getRemainingTransactionDebtCents({
        debtorId: data.participantUserId,
        creditorId: tx.payerId,
        transactionId: tx.id,
        logs: participantLogs,
      })
      if (settleableCents <= 0) throw new Error('目前沒有可銷帳金額')
      await applySettlement(ptx, {
        fromUserId: data.participantUserId,
        toUserId: tx.payerId,
        amountCents: settleableCents,
        transactionId: tx.id,
      })
    })

    return { ok: true as const }
  })

export const getDashboard = createServerFn({ method: 'GET' }).handler(async () => {
  const userId = await resolveSessionUserId()
  if (!userId) throw new Error('請先登入')

  const pendingIncomingPrepayments = await prisma.prepaymentRequest.findMany({
    where: { toUserId: userId, status: PrepaymentRequestStatus.PENDING },
    select: { fromUserId: true },
  })
  const pendingCountByPeerId = new Map<string, number>()
  for (const request of pendingIncomingPrepayments) {
    pendingCountByPeerId.set(
      request.fromUserId,
      (pendingCountByPeerId.get(request.fromUserId) ?? 0) + 1,
    )
  }
  const pairLogs = await prisma.paymentLog.findMany({
    where: { OR: [{ fromUserId: userId }, { toUserId: userId }] },
    select: {
      id: true,
      fromUserId: true,
      toUserId: true,
      type: true,
      amountCents: true,
      transactionId: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  })
  const peerIds = new Set<string>()
  for (const log of pairLogs) {
    peerIds.add(log.fromUserId === userId ? log.toUserId : log.fromUserId)
  }
  for (const request of pendingIncomingPrepayments) {
    peerIds.add(request.fromUserId)
  }
  const peerIdList = [...peerIds]
  const peerUsers = peerIdList.length
    ? await prisma.user.findMany({
        where: { id: { in: peerIdList } },
        select: { id: true, username: true },
      })
    : []
  const peerNameById = new Map(peerUsers.map((peer) => [peer.id, peer.username]))

  let totalOwedByMe = 0
  let totalOwedToMe = 0
  const peers = peerIdList
    .map((peerId) => {
      const pairSummary = summarizePairLedger({
        userId,
        peerId,
        logs: pairLogs,
      })
      totalOwedByMe += pairSummary.iOweCents
      totalOwedToMe += pairSummary.theyOweMeCents
      return {
        peerId,
        peerUsername: peerNameById.get(peerId) ?? peerId,
        expenseCents: pairSummary.expenseBalanceCents,
        myPrepaymentBalanceCents: pairSummary.myPrepaymentBalanceCents,
        peerPrepaymentBalanceCents: pairSummary.peerPrepaymentBalanceCents,
        iOweCents: pairSummary.iOweCents,
        theyOweMeCents: pairSummary.theyOweMeCents,
        effectiveNetCents: pairSummary.effectiveNetCents,
        pendingIncomingPrepaymentCount: pendingCountByPeerId.get(peerId) ?? 0,
      }
    })
    .sort((a, b) => a.peerUsername.localeCompare(b.peerUsername))

  const recentLogs = await prisma.paymentLog.findMany({
    where: { OR: [{ fromUserId: userId }, { toUserId: userId }] },
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: {
      fromUser: { select: { username: true } },
      toUser: { select: { username: true } },
      transaction: { select: { id: true, title: true } },
    },
  })

  return {
    totalOwedByMeCents: totalOwedByMe,
    totalOwedToMeCents: totalOwedToMe,
    peers,
    recentLogs: recentLogs.map((l) => ({
      id: l.id,
      type: l.type,
      amountCents: l.amountCents,
      createdAt: l.createdAt.toISOString(),
      fromUsername: l.fromUser.username,
      toUsername: l.toUser.username,
      transactionId: l.transactionId,
      transactionTitle: l.transaction?.title ?? null,
    })),
  }
})

export const getPeerLedger = createServerFn({ method: 'GET' })
  .inputValidator((d: { peerId: string }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')
    if (data.peerId === userId) throw new Error('無效的對象')

    const peer = await prisma.user.findUnique({
      where: { id: data.peerId },
      select: { id: true, username: true },
    })
    if (!peer) throw new Error('找不到使用者')

    const pairLogs = await prisma.paymentLog.findMany({
      where: {
        OR: [
          { fromUserId: userId, toUserId: data.peerId },
          { fromUserId: data.peerId, toUserId: userId },
        ],
      },
      select: {
        id: true,
        fromUserId: true,
        toUserId: true,
        type: true,
        amountCents: true,
        transactionId: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    })
    const pairSummary = summarizePairLedger({
      userId,
      peerId: data.peerId,
      logs: pairLogs,
    })

    const logs = await prisma.paymentLog.findMany({
      where: {
        OR: [
          { fromUserId: userId, toUserId: data.peerId },
          { fromUserId: data.peerId, toUserId: userId },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { transaction: { select: { id: true, title: true } } },
    })
    const debtAndSettlementLogs = await prisma.paymentLog.findMany({
      where: {
        fromUserId: data.peerId,
        toUserId: userId,
        type: { in: ['EXPENSE_DEBT', 'SETTLEMENT', 'EXPENSE_PREPAY_APPLY'] },
      },
      orderBy: { createdAt: 'asc' },
      include: { transaction: { select: { id: true, title: true } } },
    })
    const debtMetaById = new Map(
      debtAndSettlementLogs
        .filter((log) => log.type === 'EXPENSE_DEBT')
        .map((log) => [
          log.id,
          {
            transactionTitle: log.transaction?.title ?? null,
            createdAt: log.createdAt.toISOString(),
          },
        ]),
    )
    const receivableExpenseItems = reconcileReceivableExpenseItems({
      debtorId: data.peerId,
      creditorId: userId,
      logs: debtAndSettlementLogs,
    }).map((item) => ({
      debtLogId: item.debtLogId,
      transactionId: item.transactionId,
      transactionTitle: debtMetaById.get(item.debtLogId)?.transactionTitle ?? null,
      createdAt: debtMetaById.get(item.debtLogId)?.createdAt ?? new Date(0).toISOString(),
      originalCents: item.originalCents,
      remainingCents: item.remainingCents,
    }))
    const pendingOutgoingRefundRequests = await prisma.prepaymentRequest.findMany({
      where: {
        fromUserId: userId,
        toUserId: data.peerId,
        kind: PrepaymentRequestKind.REFUND,
        status: PrepaymentRequestStatus.PENDING,
      },
      select: { amountCents: true },
    })
    const pendingOutgoingRefundCents = pendingOutgoingRefundRequests.reduce(
      (sum, request) => sum + request.amountCents,
      0,
    )
    const peerPrepaymentAvailableToRefundCents = Math.max(
      0,
      pairSummary.peerPrepaymentBalanceCents - pendingOutgoingRefundCents,
    )
    return {
      peer,
      expenseCents: pairSummary.expenseBalanceCents,
      prepaymentCents: pairSummary.effectiveNetCents - pairSummary.expenseBalanceCents,
      iOweCents: pairSummary.iOweCents,
      theyOweMeCents: pairSummary.theyOweMeCents,
      myPrepaymentBalanceCents: pairSummary.myPrepaymentBalanceCents,
      peerPrepaymentBalanceCents: pairSummary.peerPrepaymentBalanceCents,
      pendingOutgoingRefundCents,
      peerPrepaymentAvailableToRefundCents,
      effectiveNetCents: pairSummary.effectiveNetCents,
      pendingIncomingPrepayments: await prisma.prepaymentRequest.findMany({
        where: {
          fromUserId: data.peerId,
          toUserId: userId,
          status: PrepaymentRequestStatus.PENDING,
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          fromUserId: true,
          toUserId: true,
          amountCents: true,
          kind: true,
          createdAt: true,
        },
      }),
      receivableExpenseItems: receivableExpenseItems.sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : -1,
      ),
      logs: logs.map((l) => ({
        id: l.id,
        type: l.type,
        amountCents: l.amountCents,
        createdAt: l.createdAt.toISOString(),
        fromUserId: l.fromUserId,
        toUserId: l.toUserId,
        transactionId: l.transactionId,
        transactionTitle: l.transaction?.title ?? null,
        note: l.note,
      })),
    }
  })

export const getTransactionDetail = createServerFn({ method: 'GET' })
  .inputValidator((d: { transactionId: string }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')

    const t = await prisma.transaction.findUnique({
      where: { id: data.transactionId },
      include: {
        payer: { select: { username: true } },
      },
    })
    if (!t) throw new Error('找不到交易')

    const participantIds = t.participants.map((p) => p.userId)
    const involved = t.payerId === userId || participantIds.includes(userId)
    if (!involved) throw new Error('無權檢視此交易')

    const users = await prisma.user.findMany({
      where: { id: { in: [...new Set([...participantIds, t.payerId])] } },
      select: { id: true, username: true },
    })
    const nameById = Object.fromEntries(users.map((u) => [u.id, u.username]))
    const participantLogs = await prisma.paymentLog.findMany({
      where: {
        fromUserId: { in: participantIds.filter((id) => id !== t.payerId) },
        toUserId: t.payerId,
        type: { in: ['EXPENSE_DEBT', 'SETTLEMENT', 'EXPENSE_PREPAY_APPLY'] },
      },
      select: {
        id: true,
        fromUserId: true,
        toUserId: true,
        amountCents: true,
        type: true,
        transactionId: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    })

    return {
      id: t.id,
      title: t.title,
      finalCents: t.finalCents,
      createdAt: t.createdAt.toISOString(),
      payerId: t.payerId,
      payerUsername: t.payer.username,
      currentUserId: userId,
      participants: t.participants.map((p) => {
        const settleableCents =
          p.userId === t.payerId
            ? 0
            : getRemainingTransactionDebtCents({
                debtorId: p.userId,
                creditorId: t.payerId,
                transactionId: t.id,
                logs: participantLogs,
              })
        return {
          userId: p.userId,
          username: nameById[p.userId] ?? p.userId,
          originalCents: p.originalCents,
          allocatedCents: p.allocatedCents,
          settleableCents,
          coveredCents: p.userId === t.payerId ? 0 : Math.max(0, p.allocatedCents - settleableCents),
        }
      }),
    }
  })
