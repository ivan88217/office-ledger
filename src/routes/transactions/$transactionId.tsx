import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import { getTransactionDetail, settleTransactionParticipant } from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
import { formatTwd } from '#/lib/money/amount'
import { Button } from '#/components/ui/button'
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

export const Route = createFileRoute('/transactions/$transactionId')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  loader: async ({ params }) => {
    return getTransactionDetail({ data: { transactionId: params.transactionId } })
  },
  component: TransactionDetailPage,
})

function TransactionDetailPage() {
  const router = useRouter()
  const t = Route.useLoaderData()
  const settleFn = useServerFn(settleTransactionParticipant)
  const [pendingUserId, setPendingUserId] = useState<string | null>(null)
  const [settleError, setSettleError] = useState<string | null>(null)

  async function onSettleParticipant(userId: string) {
    setSettleError(null)
    setPendingUserId(userId)
    try {
      await settleFn({
        data: { transactionId: t.id, participantUserId: userId },
      })
      await router.invalidate()
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : '銷帳失敗')
    } finally {
      setPendingUserId(null)
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-4 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t.title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            付款人：{t.payerUsername} · 實付 {formatTwd(t.finalCents)}
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/">返回總覽</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>分攤結果</CardTitle>
          <CardDescription>儲存為分，畫面以新台幣格式顯示</CardDescription>
        </CardHeader>
        <CardContent>
          {settleError ? (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{settleError}</AlertDescription>
            </Alert>
          ) : null}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>參與者</TableHead>
                <TableHead className="text-right">原始</TableHead>
                <TableHead className="text-right">分攤</TableHead>
                <TableHead className="text-right">銷帳</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {t.participants.map((p) => (
                <TableRow key={p.userId}>
                  <TableCell className="font-medium">
                    {p.username}
                    {p.userId === t.payerId ? (
                      <span className="text-muted-foreground ml-2 text-xs">（墊款）</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatTwd(p.originalCents)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatTwd(p.allocatedCents)}
                  </TableCell>
                  <TableCell className="text-right">
                    {p.userId === t.payerId ? (
                      <span className="text-muted-foreground text-xs">—</span>
                    ) : (
                      <div className="flex flex-col items-end gap-1">
                        {p.coveredCents > 0 ? (
                          <span className="text-muted-foreground text-xs">
                            已沖抵 / 已還款 {formatTwd(p.coveredCents)}
                          </span>
                        ) : null}
                        {t.currentUserId === t.payerId && p.settleableCents > 0 ? (
                          <Button
                            size="sm"
                            className="cursor-pointer disabled:cursor-not-allowed"
                            onClick={() => onSettleParticipant(p.userId)}
                            disabled={pendingUserId === p.userId}
                          >
                            {pendingUserId === p.userId ? '銷帳中…' : `已付款 ${formatTwd(p.settleableCents)}`}
                          </Button>
                        ) : (
                          <span className="text-muted-foreground text-xs">
                            {p.coveredCents > 0 ? '已結清' : '—'}
                          </span>
                        )}
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  )
}
