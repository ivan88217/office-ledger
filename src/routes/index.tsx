import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { getDashboard } from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
import { formatTwd } from '#/lib/money/amount'
import { Badge } from '#/components/ui/badge'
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

function Dashboard() {
  const data = Route.useLoaderData()
  const navigate = useNavigate()

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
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
          <CardDescription>點擊列上的同事查看往來明細（可點擊進入詳細）</CardDescription>
        </CardHeader>
        <CardContent>
          {data.peers.length === 0 ? (
            <p className="text-muted-foreground text-sm">尚無帳務紀錄，先建立一筆交易吧。</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>同事</TableHead>
                  <TableHead className="text-right">他還欠我</TableHead>
                  <TableHead className="text-right">我還欠他</TableHead>
                  <TableHead className="text-right">我墊給他（預付餘額）</TableHead>
                  <TableHead className="text-right">他預付給我（預付餘額）</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.peers.map((p) => (
                  <TableRow
                    key={p.peerId}
                    role="link"
                    tabIndex={0}
                    className="cursor-pointer"
                    onClick={() => navigate({ to: '/peers/$peerId', params: { peerId: p.peerId } })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        navigate({ to: '/peers/$peerId', params: { peerId: p.peerId } })
                      }
                    }}
                  >
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <span>{p.peerUsername}</span>
                        {p.pendingIncomingPrepaymentCount > 0 ? (
                          <Badge variant="destructive">
                            待審核 {p.pendingIncomingPrepaymentCount}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatTwd(p.theyOweMeCents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatTwd(p.iOweCents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatTwd(p.myPrepaymentBalanceCents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatTwd(p.peerPrepaymentBalanceCents)}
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
          <CardTitle>我代墊待還款</CardTitle>
          <CardDescription>同事欠你的消費款項，點擊項目可進入明細後按「已還款」銷帳</CardDescription>
        </CardHeader>
        <CardContent>
          {data.peers.filter((p) => p.theyOweMeCents > 0).length === 0 ? (
            <p className="text-muted-foreground text-sm">目前沒有待還款的代墊款項。</p>
          ) : (
            <div className="space-y-2">
              {data.peers
                .filter((p) => p.theyOweMeCents > 0)
                .map((p) => (
                  <Link
                    key={p.peerId}
                    to="/peers/$peerId"
                    params={{ peerId: p.peerId }}
                    className="hover:bg-muted/60 flex items-center justify-between rounded-md border p-3 text-sm"
                  >
                    <span className="font-medium">{p.peerUsername}</span>
                    <span className="tabular-nums">{formatTwd(p.theyOweMeCents)}</span>
                  </Link>
                ))}
            </div>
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
