import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { createPrepaymentEntry, listUsersForSelect } from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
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

export const Route = createFileRoute('/prepayments/new')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  loader: async () => {
    return listUsersForSelect()
  },
  component: NewPrepaymentPage,
})

function NewPrepaymentPage() {
  const router = useRouter()
  const { users, currentUserId } = Route.useLoaderData()
  const submitFn = useServerFn(createPrepaymentEntry)

  const [toUserId, setToUserId] = useState('')
  const [amountYuan, setAmountYuan] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const others = users.filter((u) => u.id !== currentUserId)

  useEffect(() => {
    if (others.length && !toUserId) {
      setToUserId(others[0].id)
    }
  }, [others, toUserId])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPending(true)
    try {
      const y = Number(amountYuan)
      if (!Number.isInteger(y) || y <= 0) {
        throw new Error('請輸入正整數金額（元）')
      }
      await submitFn({
        data: { toUserId, amountCents: yuanToCents(y) },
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
        <h1 className="text-2xl font-semibold tracking-tight">預付款</h1>
        <p className="text-muted-foreground mt-1 text-sm">先付給同事，之後消費會優先沖抵預付。</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>入帳</CardTitle>
          <CardDescription>預付對象不可為自己</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            {others.length === 0 ? (
              <p className="text-muted-foreground text-sm">尚無其他使用者可選，請先請同事註冊。</p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>付給</Label>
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

                <Button type="submit" className="w-full" disabled={pending}>
                  {pending ? '處理中…' : '確認預付'}
                </Button>
              </>
            )}
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
