import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useRef, useState } from 'react'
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

type Row = { userId: string; userInput: string; expression: string }

function NewTransactionPage() {
  const router = useRouter()
  const { users, currentUserId } = Route.useLoaderData()
  const submitFn = useServerFn(createExpenseTransaction)

  const [title, setTitle] = useState('')
  const [payerId, setPayerId] = useState(currentUserId ?? '')
  const [finalYuan, setFinalYuan] = useState('')
  const [rows, setRows] = useState<Row[]>([{ userId: '', userInput: '', expression: '' }])
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const participantUserInputRefs = useRef<Array<HTMLInputElement | null>>([])

  useEffect(() => {
    if (users.length && !payerId) {
      const preferredPayerId =
        users.find((user) => user.id === currentUserId)?.id ?? users[0].id
      setPayerId(preferredPayerId)
    }
  }, [users, payerId, currentUserId])

  function addRow() {
    setRows((r) => [...r, { userId: '', userInput: '', expression: '' }])
  }

  function removeRow(i: number) {
    setRows((r) => r.filter((_, j) => j !== i))
  }

  function updateRow(i: number, patch: Partial<Row>) {
    setRows((r) => r.map((row, j) => (j === i ? { ...row, ...patch } : row)))
  }

  function onParticipantUserInput(i: number, userInput: string) {
    const matchedUser = users.find((u) => u.username === userInput)
    updateRow(i, { userInput, userId: matchedUser?.id ?? '' })
  }

  function onParticipantUserInputTab(e: React.KeyboardEvent<HTMLInputElement>, rowIndex: number) {
    if (e.key !== 'Tab' || e.shiftKey) return
    const row = rows[rowIndex]
    if (!row || row.userId) return

    const keyword = row.userInput.trim().toLowerCase()
    const firstMatchedUser =
      users.find((user) => user.username.toLowerCase().startsWith(keyword)) ?? users[0]

    if (!firstMatchedUser) return
    updateRow(rowIndex, { userId: firstMatchedUser.id, userInput: firstMatchedUser.username })
  }

  function onExpressionInputTab(e: React.KeyboardEvent<HTMLInputElement>, rowIndex: number) {
    if (e.key !== 'Tab' || e.shiftKey || rowIndex !== rows.length - 1) return
    e.preventDefault()
    setRows((currentRows) => [...currentRows, { userId: '', userInput: '', expression: '' }])
    requestAnimationFrame(() => {
      participantUserInputRefs.current[rowIndex + 1]?.focus()
    })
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

      const invalidRowIndex = rows.findIndex((r) => {
        const hasUserInput = Boolean(r.userInput.trim())
        const hasExpression = Boolean(r.expression.trim())
        const rowTouched = hasUserInput || hasExpression
        if (!rowTouched) return false
        return !r.userId || !hasExpression
      })
      if (invalidRowIndex >= 0) {
        throw new Error(`第 ${invalidRowIndex + 1} 列請完整選擇使用者並填寫原始金額`)
      }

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
        <h1 className="text-2xl font-semibold tracking-tight">記帳</h1>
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
                <Button type="button" variant="outline" size="sm" onClick={addRow} tabIndex={-1}>
                  新增列
                </Button>
              </div>
              {rows.map((row, i) => (
                <div key={i} className="bg-muted/40 flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label className="text-xs whitespace-nowrap">使用者</Label>
                    <Input
                      ref={(el) => {
                        participantUserInputRefs.current[i] = el
                      }}
                      value={row.userInput}
                      onChange={(e) => onParticipantUserInput(i, e.target.value)}
                      onKeyDown={(e) => onParticipantUserInputTab(e, i)}
                      onFocus={() => {
                        if (!row.userInput && row.userId) {
                          onParticipantUserInput(i, users.find((u) => u.id === row.userId)?.username ?? '')
                        }
                      }}
                      placeholder="輸入或選擇使用者"
                      list={`participant-users-${i}`}
                    />
                  </div>
                  <datalist id={`participant-users-${i}`}>
                    {users.map((u) => (
                      <option key={u.id} value={u.username} />
                    ))}
                  </datalist>
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label className="text-xs whitespace-nowrap">原始金額（元，可含 +）</Label>
                    <Input
                      value={row.expression}
                      onChange={(e) => updateRow(i, { expression: e.target.value })}
                      onKeyDown={(e) => onExpressionInputTab(e, i)}
                      placeholder="250 或 50+20+15"
                    />
                  </div>
                  {rows.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeRow(i)}
                      tabIndex={-1}
                    >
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
