import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import {
  confirmPrepaymentRequest,
  createPrepaymentRefundRequest,
  getPeerLedger,
  recordPeerRefundToMe,
  settlePeerExpenseItem,
} from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
import { yuanToCents } from '#/lib/money/dollars'
import { formatTwd } from '#/lib/money/amount'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'

export const Route = createFileRoute('/peers/$peerId')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  loader: async ({ params }) => {
    return getPeerLedger({ data: { peerId: params.peerId } })
  },
  component: PeerLedgerPage,
})

function typeLabel(t: string) {
  switch (t) {
    case 'EXPENSE_DEBT':
      return '消費欠款'
    case 'EXPENSE_PREPAY_APPLY':
      return '沖預付'
    case 'PREPAYMENT':
      return '預付款'
    case 'PREPAYMENT_REFUND':
      return '預付返還'
    case 'SETTLEMENT':
      return '還款'
    case 'ADJUSTMENT':
      return '調整'
    default:
      return t
  }
}

function PeerLedgerPage() {
  const router = useRouter()
  const data = Route.useLoaderData()
  const confirmFn = useServerFn(confirmPrepaymentRequest)
  const requestRefundFn = useServerFn(createPrepaymentRefundRequest)
  const settleExpenseItemFn = useServerFn(settlePeerExpenseItem)
  const recordRefundFn = useServerFn(recordPeerRefundToMe)
  const [pendingConfirmId, setPendingConfirmId] = useState<string | null>(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [requestRefundYuan, setRequestRefundYuan] = useState('')
  const [recordRefundYuan, setRecordRefundYuan] = useState('')
  const [refundActionPending, setRefundActionPending] = useState<null | 'request' | 'record'>(null)
  const [refundActionError, setRefundActionError] = useState<string | null>(null)
  const [settlementPendingDebtLogId, setSettlementPendingDebtLogId] = useState<string | null>(null)
  const [settlementError, setSettlementError] = useState<string | null>(null)

  async function onConfirmPrepayment(requestId: string) {
    setConfirmError(null)
    setPendingConfirmId(requestId)
    try {
      await confirmFn({ data: { requestId } })
      await router.invalidate()
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : '確認失敗')
    } finally {
      setPendingConfirmId(null)
    }
  }

  async function onRequestRefund(e: React.FormEvent) {
    e.preventDefault()
    setRefundActionError(null)
    setRefundActionPending('request')
    try {
      const yuan = Number(requestRefundYuan)
      if (!Number.isInteger(yuan) || yuan <= 0) throw new Error('請輸入正整數金額（元）')
      await requestRefundFn({ data: { peerUserId: data.peer.id, amountCents: yuanToCents(yuan) } })
      setRequestRefundYuan('')
      await router.invalidate()
    } catch (err) {
      setRefundActionError(err instanceof Error ? err.message : '送出失敗')
    } finally {
      setRefundActionPending(null)
    }
  }

  async function onRecordRefund(e: React.FormEvent) {
    e.preventDefault()
    setRefundActionError(null)
    setRefundActionPending('record')
    try {
      const yuan = Number(recordRefundYuan)
      if (!Number.isInteger(yuan) || yuan <= 0) throw new Error('請輸入正整數金額（元）')
      await recordRefundFn({ data: { peerUserId: data.peer.id, amountCents: yuanToCents(yuan) } })
      setRecordRefundYuan('')
      await router.invalidate()
    } catch (err) {
      setRefundActionError(err instanceof Error ? err.message : '入帳失敗')
    } finally {
      setRefundActionPending(null)
    }
  }

  async function onMarkExpenseItemSettled(debtLogId: string) {
    setSettlementError(null)
    setSettlementPendingDebtLogId(debtLogId)
    try {
      await settleExpenseItemFn({
        data: { peerUserId: data.peer.id, debtLogId },
      })
      await router.invalidate()
    } catch (err) {
      setSettlementError(err instanceof Error ? err.message : '銷帳失敗')
    } finally {
      setSettlementPendingDebtLogId(null)
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">與 {data.peer.username} 的帳</h1>
          <p className="text-muted-foreground mt-1 text-sm">雙向紀錄，金額以你的視角入帳。</p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/">返回總覽</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>目前關係</CardTitle>
          <CardDescription>與列表一致的四個指標</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {settlementError ? (
            <Alert variant="destructive">
              <AlertDescription>{settlementError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border p-3">
              <p className="text-muted-foreground text-xs">我欠他</p>
              <p className="text-lg font-semibold tabular-nums">{formatTwd(data.iOweCents)}</p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-muted-foreground text-xs">他欠我</p>
              <p className="text-lg font-semibold tabular-nums">{formatTwd(data.theyOweMeCents)}</p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-muted-foreground text-xs">我在他那邊的預付餘額</p>
              <p className="text-lg font-semibold tabular-nums">{formatTwd(data.myPrepaymentBalanceCents)}</p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-muted-foreground text-xs">他在我這的預付餘額</p>
              <p className="text-lg font-semibold tabular-nums">{formatTwd(data.peerPrepaymentBalanceCents)}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>代墊待還款款項</CardTitle>
          <CardDescription>可逐筆按已還款，不需一次全還</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {settlementError ? (
            <Alert variant="destructive">
              <AlertDescription>{settlementError}</AlertDescription>
            </Alert>
          ) : null}
          {data.receivableExpenseItems.length === 0 ? (
            <p className="text-muted-foreground text-sm">目前沒有待銷帳款項。</p>
          ) : (
            data.receivableExpenseItems.map((item) => (
              <div key={item.debtLogId} className="flex items-center justify-between rounded-md border p-3">
                <div className="space-y-1">
                  <p className="text-sm font-medium tabular-nums">{formatTwd(item.remainingCents)}</p>
                  <p className="text-muted-foreground text-xs">
                    {item.transactionId ? (
                      <Link
                        to="/transactions/$transactionId"
                        params={{ transactionId: item.transactionId }}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {item.transactionTitle ?? '交易'}
                      </Link>
                    ) : (
                      '交易'
                    )}
                  </p>
                </div>
                <Button
                  size="sm"
                  className="cursor-pointer disabled:cursor-not-allowed"
                  onClick={() => onMarkExpenseItemSettled(item.debtLogId)}
                  disabled={settlementPendingDebtLogId === item.debtLogId}
                >
                  {settlementPendingDebtLogId === item.debtLogId ? '銷帳中…' : '已還款'}
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>實際關係（含預付）</CardTitle>
          <CardDescription>已把預付影響納入後的最終欠款方向</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-sm tabular-nums">
            {data.effectiveNetCents > 0
              ? `對方欠我 ${formatTwd(data.effectiveNetCents)}`
              : data.effectiveNetCents < 0
                ? `我欠對方 ${formatTwd(-data.effectiveNetCents)}`
                : '已平'}
          </p>
          <p className="text-muted-foreground text-xs tabular-nums">
            我墊給對方（預付餘額）：{formatTwd(data.myPrepaymentBalanceCents)} · 對方預付給我（預付餘額）
            ：{formatTwd(data.peerPrepaymentBalanceCents)}
          </p>
        </CardContent>
      </Card>

      {data.pendingIncomingPrepayments.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>待你確認的預付款</CardTitle>
            <CardDescription>對方送出的預付，確認後才會正式入帳</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {confirmError ? (
              <Alert variant="destructive">
                <AlertDescription>{confirmError}</AlertDescription>
              </Alert>
            ) : null}
            {data.pendingIncomingPrepayments.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-md border p-3">
                <p className="text-sm">
                  {p.kind === 'PREPAYMENT' ? (
                    <>
                      {data.peer.username} 預付了{' '}
                      <span className="font-medium">{formatTwd(p.amountCents)}</span>
                    </>
                  ) : (
                    <>
                      {data.peer.username} 申請你確認返還預付款{' '}
                      <span className="font-medium">{formatTwd(p.amountCents)}</span>
                    </>
                  )}
                </p>
                <Button
                  size="sm"
                  onClick={() => onConfirmPrepayment(p.id)}
                  disabled={pendingConfirmId === p.id}
                >
                  {pendingConfirmId === p.id ? '確認中…' : '確認入帳'}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>預付返還操作</CardTitle>
          <CardDescription>可送出待審核返還，或直接記錄對方還你預付</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {refundActionError ? (
            <Alert variant="destructive">
              <AlertDescription>{refundActionError}</AlertDescription>
            </Alert>
          ) : null}
          <div className="rounded-md border p-3">
            <p className="mb-2 text-sm">
              把對方預付給我的錢還回去（需對方審核） · 可用餘額{' '}
              {formatTwd(data.peerPrepaymentAvailableToRefundCents)}
              {data.pendingOutgoingRefundCents > 0 ? (
                <span className="text-muted-foreground ml-2">
                  （待審核占用 {formatTwd(data.pendingOutgoingRefundCents)}）
                </span>
              ) : null}
            </p>
            <form onSubmit={onRequestRefund} className="flex gap-2">
              <Input
                inputMode="numeric"
                value={requestRefundYuan}
                onChange={(e) => setRequestRefundYuan(e.target.value)}
                placeholder="金額（元）"
                required
              />
              <Button type="submit" disabled={refundActionPending === 'request'}>
                {refundActionPending === 'request' ? '送出中…' : '送出待審核'}
              </Button>
            </form>
          </div>
          <div className="rounded-md border p-3">
            <p className="mb-2 text-sm">
              記錄對方還我預付的錢（免審核） · 可用餘額 {formatTwd(data.myPrepaymentBalanceCents)}
            </p>
            <form onSubmit={onRecordRefund} className="flex gap-2">
              <Input
                inputMode="numeric"
                value={recordRefundYuan}
                onChange={(e) => setRecordRefundYuan(e.target.value)}
                placeholder="金額（元）"
                required
              />
              <Button type="submit" disabled={refundActionPending === 'record'}>
                {refundActionPending === 'record' ? '入帳中…' : '直接入帳'}
              </Button>
            </form>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>往來紀錄</CardTitle>
          <CardDescription>最近 100 筆</CardDescription>
        </CardHeader>
        <CardContent>
          {data.logs.length === 0 ? (
            <p className="text-muted-foreground text-sm">尚無紀錄。</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>類型</TableHead>
                  <TableHead>說明</TableHead>
                  <TableHead className="text-right">金額</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.logs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <Badge variant="secondary">{typeLabel(l.type)}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {l.transactionId ? (
                        <Link
                          to="/transactions/$transactionId"
                          params={{ transactionId: l.transactionId }}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {l.transactionTitle ?? '交易'}
                        </Link>
                      ) : (
                        <span>{l.note ?? '—'}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatTwd(l.amountCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
