import { createFileRoute, Link } from '@tanstack/react-router'
import { getDashboard } from '#/features/auth/auth.functions'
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
import { ScrollArea } from '#/components/ui/scroll-area'

export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  loader: async () => {
    return getDashboard()
  },
  component: Dashboard,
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

function Dashboard() {
  const data = Route.useLoaderData()

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">總覽</h1>
        <p className="text-muted-foreground mt-1 text-sm">消費債務與預付款分開計算，明細可回溯交易。</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>我欠他人（消費）</CardDescription>
            <CardTitle className="text-destructive text-2xl">
              {formatTwd(data.totalOwedByMeCents)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>他人欠我（消費）</CardDescription>
            <CardTitle className="text-2xl">{formatTwd(data.totalOwedToMeCents)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>與同事的帳</CardTitle>
          <CardDescription>點擊列上的同事查看往來明細</CardDescription>
        </CardHeader>
        <CardContent>
          {data.peers.length === 0 ? (
            <p className="text-muted-foreground text-sm">尚無帳務紀錄，先建立一筆交易吧。</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>同事</TableHead>
                  <TableHead className="text-right">消費淨額</TableHead>
                  <TableHead className="text-right">預付淨額</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.peers.map((p) => (
                  <TableRow key={p.peerId}>
                    <TableCell className="font-medium">{p.peerUsername}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatTwd(p.expenseCents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatTwd(p.prepaymentCents)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="outline" size="sm" asChild>
                        <Link to="/peers/$peerId" params={{ peerId: p.peerId }}>
                          明細
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>最近變動</CardTitle>
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-[320px] pr-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>類型</TableHead>
                  <TableHead>說明</TableHead>
                  <TableHead className="text-right">金額</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recentLogs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <Badge variant="secondary">{typeLabel(l.type)}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {l.fromUsername} → {l.toUsername}
                      {l.transactionId ? (
                        <>
                          {' · '}
                          <Link
                            to="/transactions/$transactionId"
                            params={{ transactionId: l.transactionId }}
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            {l.transactionTitle ?? '交易'}
                          </Link>
                        </>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatTwd(l.amountCents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
        </CardContent>
      </Card>
    </main>
  )
}
