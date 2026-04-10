import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import {
  createSettlementEntry,
  getPeerLedger,
  listUsersForSelect,
} from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
import { formatTwd } from '#/lib/money/amount'
import { yuanToCents } from '#/lib/money/dollars'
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

export const Route = createFileRoute('/settlements/new')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  loader: async () => {
    return listUsersForSelect()
  },
  component: NewSettlementPage,
})

function NewSettlementPage() {
  const router = useRouter()
  const { users, currentUserId } = Route.useLoaderData()
  const submitFn = useServerFn(createSettlementEntry)
  const loadPeer = useServerFn(getPeerLedger)

  const others = users.filter((u) => u.id !== currentUserId)

  const [toUserId, setToUserId] = useState('')
  const [amountYuan, setAmountYuan] = useState('')
  const [maxOweCents, setMaxOweCents] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (others.length && !toUserId) {
      setToUserId(others[0].id)
    }
  }, [others, toUserId])

  useEffect(() => {
    if (!toUserId) {
      setMaxOweCents(null)
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const data = await loadPeer({ data: { peerId: toUserId } })
        if (cancelled) return
        const owe = data.expenseCents < 0 ? -data.expenseCents : 0
        setMaxOweCents(owe)
      } catch {
        if (!cancelled) setMaxOweCents(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [toUserId, loadPeer])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPending(true)
    try {
      const y = Number(amountYuan)
      if (!Number.isInteger(y) || y <= 0) {
        throw new Error('請輸入正整數金額（元）')
      }
      const cents = yuanToCents(y)
      if (maxOweCents !== null && cents > maxOweCents) {
        throw new Error('還款金額不可超過目前消費欠款')
      }
      await submitFn({
        data: { toUserId, amountCents: cents },
      })
      await router.invalidate()
      await router.navigate({ to: '/' })
    } catch (err) {
      setError(err instanceof Error ? err.message : '建立失敗')
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">還款</h1>
        <p className="text-muted-foreground mt-1 text-sm">僅能償還消費欠款，且不可超過目前欠款餘額。</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>入帳</CardTitle>
          <CardDescription>還款對象為你欠消費款的同事</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            {others.length === 0 ? (
              <p className="text-muted-foreground text-sm">尚無其他使用者可選。</p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>還給</Label>
                  <Select value={toUserId} onValueChange={setToUserId} required>
                    <SelectTrigger>
                      <SelectValue placeholder="選擇同事" />
                    </SelectTrigger>
                    <SelectContent>
                      {others.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.username}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {maxOweCents !== null ? (
                  <p className="text-muted-foreground text-sm">
                    目前消費欠款上限：{' '}
                    <span className="text-foreground font-medium tabular-nums">
                      {formatTwd(maxOweCents)}
                    </span>
                    {maxOweCents === 0 ? '（無須還款）' : null}
                  </p>
                ) : null}

                <div className="space-y-2">
                  <Label htmlFor="amt">金額（元，整數）</Label>
                  <Input
                    id="amt"
                    inputMode="numeric"
                    value={amountYuan}
                    onChange={(e) => setAmountYuan(e.target.value)}
                    required
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={pending || maxOweCents === 0}
                >
                  {pending ? '處理中…' : '確認還款'}
                </Button>
              </>
            )}
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
