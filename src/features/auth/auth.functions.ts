import { createServerFn } from '@tanstack/react-start'
import { deleteCookie, getCookie, setCookie } from '@tanstack/react-start/server'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { prisma } from '#/lib/db/prisma'
import { computeAllocations } from '#/features/ledger/domain/allocation'
import { parseAdditionExpressionToCents } from '#/features/ledger/domain/parse-addition'
import { yuanToCents } from '#/lib/money/dollars'
import {
  applyExpenseDebtForParticipant,
  applyPrepayment,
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

    const payerIn = parsed.some((p) => p.userId === data.payerId)
    if (!payerIn) throw new Error('付款人必須在參與者清單內')

    const allocations = computeAllocations({
      finalCents: data.finalCents,
      payerId: data.payerId,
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
  .inputValidator((d: { toUserId: string; amountCents: number }) => d)
  .handler(async ({ data }) => {
    const userId = await resolveSessionUserId()
    if (!userId) throw new Error('請先登入')
    if (data.toUserId === userId) throw new Error('不能預付給自己')
    if (!Number.isInteger(data.amountCents) || data.amountCents <= 0) {
      throw new Error('金額必須為正整數（分）')
    }
    const peer = await prisma.user.findUnique({ where: { id: data.toUserId } })
    if (!peer) throw new Error('對象不存在')

    await prisma.$transaction(async (ptx) => {
      await applyPrepayment(ptx, {
        fromUserId: userId,
        toUserId: data.toUserId,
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

export const getDashboard = createServerFn({ method: 'GET' }).handler(async () => {
  const userId = await resolveSessionUserId()
  if (!userId) throw new Error('請先登入')

  const balances = await prisma.accountBalance.findMany({
    where: { userId },
    include: { peer: { select: { id: true, username: true } } },
  })

  let totalOwedByMe = 0
  let totalOwedToMe = 0
  const peers = balances.map((b) => {
    const iOwe = b.expenseCents < 0 ? -b.expenseCents : 0
    const theyOwe = b.expenseCents > 0 ? b.expenseCents : 0
    totalOwedByMe += iOwe
    totalOwedToMe += theyOwe
    return {
      peerId: b.peerId,
      peerUsername: b.peer.username,
      expenseCents: b.expenseCents,
      prepaymentCents: b.prepaymentCents,
      iOweCents: iOwe,
      theyOweMeCents: theyOwe,
    }
  })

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

    const forward = await prisma.accountBalance.findUnique({
      where: { userId_peerId: { userId, peerId: data.peerId } },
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

    return {
      peer,
      expenseCents: forward?.expenseCents ?? 0,
      prepaymentCents: forward?.prepaymentCents ?? 0,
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

    return {
      id: t.id,
      title: t.title,
      finalCents: t.finalCents,
      createdAt: t.createdAt.toISOString(),
      payerId: t.payerId,
      payerUsername: t.payer.username,
      participants: t.participants.map((p) => ({
        userId: p.userId,
        username: nameById[p.userId] ?? p.userId,
        originalCents: p.originalCents,
        allocatedCents: p.allocatedCents,
      })),
    }
  })
