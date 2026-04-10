import { createFileRoute, Link } from '@tanstack/react-router'
import { getPeerLedger } from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
import { formatTwd } from '#/lib/money/amount'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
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
    case 'SETTLEMENT':
      return '還款'
    case 'ADJUSTMENT':
      return '調整'
    default:
      return t
  }
}

function PeerLedgerPage() {
  const data = Route.useLoaderData()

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

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>消費淨額</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{formatTwd(data.expenseCents)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-xs">
              負值表示你欠對方消費款；正值表示對方欠你。
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>預付淨額</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{formatTwd(data.prepaymentCents)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-xs">預付與沖抵分開於消費債務。</p>
          </CardContent>
        </Card>
      </div>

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
