import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { createExpenseTransaction, listUsersForSelect } from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
import { yuanToCents } from '#/lib/money/dollars'
import { parseAdditionExpressionToCents } from '#/features/ledger/domain/parse-addition'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Separator } from '#/components/ui/separator'

export const Route = createFileRoute('/transactions/new')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  loader: async () => {
    return listUsersForSelect()
  },
  component: NewTransactionPage,
})

type Row = { userId: string; expression: string }

function NewTransactionPage() {
  const router = useRouter()
  const { users } = Route.useLoaderData()
  const submitFn = useServerFn(createExpenseTransaction)

  const [title, setTitle] = useState('')
  const [payerId, setPayerId] = useState('')
  const [finalYuan, setFinalYuan] = useState('')
  const [rows, setRows] = useState<Row[]>([{ userId: '', expression: '' }])
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (users.length && !payerId) {
      setPayerId(users[0].id)
    }
  }, [users, payerId])

  function addRow() {
    setRows((r) => [...r, { userId: '', expression: '' }])
  }

  function removeRow(i: number) {
    setRows((r) => r.filter((_, j) => j !== i))
  }

  function updateRow(i: number, patch: Partial<Row>) {
    setRows((r) => r.map((row, j) => (j === i ? { ...row, ...patch } : row)))
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPending(true)
    try {
      const fy = Number(finalYuan)
      if (!Number.isInteger(fy) || fy < 0) {
        throw new Error('實付總額請輸入非負整數（元）')
      }
      const finalCents = yuanToCents(fy)

      const filled = rows.filter((r) => r.userId && r.expression.trim())
      if (filled.length === 0) {
        throw new Error('請至少新增一位參與者並填寫金額算式')
      }

      const participants: { userId: string; originalExpression: string; order: number }[] = []
      for (let order = 0; order < filled.length; order++) {
        const r = filled[order]
        try {
          parseAdditionExpressionToCents(r.expression)
        } catch (e) {
          throw new Error(
            e instanceof Error ? `第 ${order + 1} 列原始金額：${e.message}` : '原始金額格式錯誤',
          )
        }
        participants.push({
          userId: r.userId,
          originalExpression: r.expression.trim(),
          order,
        })
      }

      const res = await submitFn({
        data: {
          title,
          payerId,
          finalCents,
          participants,
        },
      })

      await router.invalidate()
      await router.navigate({
        to: '/transactions/$transactionId',
        params: { transactionId: res.transactionId },
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : '建立失敗')
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">新交易</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          原始金額可填算式（元、整數），例如 <code className="bg-muted rounded px-1">50 + 20 + 15</code>
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>分攤設定</CardTitle>
          <CardDescription>折扣後實付總額會依原始金額比例分配並補齊差額</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-6">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="title">標題</Label>
              <Input
                id="title"
                placeholder="例如：4/10 午餐"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label>付款人（墊款）</Label>
              <Select value={payerId} onValueChange={setPayerId} required>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="選擇使用者" />
                </SelectTrigger>
                <SelectContent>
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.username}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="final">折扣後實付總額（元，整數）</Label>
              <Input
                id="final"
                inputMode="numeric"
                value={finalYuan}
                onChange={(e) => setFinalYuan(e.target.value)}
                required
              />
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label>參與者</Label>
                <Button type="button" variant="outline" size="sm" onClick={addRow}>
                  新增列
                </Button>
              </div>
              {rows.map((row, i) => (
                <div key={i} className="bg-muted/40 flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label className="text-xs">使用者</Label>
                    <Select
                      value={row.userId}
                      onValueChange={(v) => updateRow(i, { userId: v })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="選擇" />
                      </SelectTrigger>
                      <SelectContent>
                        {users.map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            {u.username}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label className="text-xs">原始金額（元，可含 +）</Label>
                    <Input
                      value={row.expression}
                      onChange={(e) => updateRow(i, { expression: e.target.value })}
                      placeholder="250 或 50+20+15"
                    />
                  </div>
                  {rows.length > 1 ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => removeRow(i)}>
                      移除
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>

            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? '建立中…' : '建立並入帳'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
