import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useRef, useState } from 'react'
import { createExpenseTransaction } from '#/features/auth/auth.functions'
import { computeAllocations } from '#/features/ledger/domain/allocation'
import { parseAdditionExpressionToCents } from '#/features/ledger/domain/parse-addition'
import { formatTwd } from '#/lib/money/amount'
import { yuanToCents } from '#/lib/money/dollars'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Separator } from '#/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'

export type Row = { userId: string; userInput: string; expression: string }
export type SelectUser = { id: string; username: string }

export type ExpensePreview = {
  title: string
  payerId: string
  payerUsername: string
  finalCents: number
  participants: { userId: string; originalExpression: string; order: number }[]
  allocations: {
    userId: string
    username: string
    originalCents: number
    allocatedCents: number
  }[]
}

type TransactionPreviewSubmitFn = (input: {
  data: {
    title: string
    payerId: string
    finalCents: number
    participants: { userId: string; originalExpression: string; order: number }[]
  }
}) => Promise<{ transactionId: string }>

type TransactionPreviewRouter = {
  invalidate: () => Promise<unknown>
  navigate: (input: {
    to: '/transactions/$transactionId'
    params: { transactionId: string }
  }) => Promise<unknown>
}

type BuildExpensePreviewInput = {
  title: string
  payerId: string
  finalYuan: string
  rows: Row[]
  users: SelectUser[]
}

export function buildExpensePreview(input: BuildExpensePreviewInput): ExpensePreview {
  const title = input.title.trim()
  if (!title) {
    throw new Error('請輸入交易標題')
  }

  const payer = input.users.find((user) => user.id === input.payerId)
  if (!payer) {
    throw new Error('付款人不存在')
  }

  const fy = Number(input.finalYuan)
  if (!Number.isInteger(fy) || fy < 0) {
    throw new Error('實付總額請輸入非負整數（元）')
  }
  const finalCents = yuanToCents(fy)

  const invalidRowIndex = input.rows.findIndex((row) => {
    const hasUserInput = Boolean(row.userInput.trim())
    const hasExpression = Boolean(row.expression.trim())
    const rowTouched = hasUserInput || hasExpression
    if (!rowTouched) return false
    return !row.userId || !hasExpression
  })
  if (invalidRowIndex >= 0) {
    throw new Error(`第 ${invalidRowIndex + 1} 列請完整選擇使用者並填寫原始金額`)
  }

  const filledRows = input.rows.filter((row) => row.userId && row.expression.trim())
  if (filledRows.length === 0) {
    throw new Error('請至少新增一位參與者並填寫金額算式')
  }

  const participants: { userId: string; originalExpression: string; order: number }[] = []
  const parsedParticipants: { userId: string; originalCents: number; order: number }[] = []

  for (let order = 0; order < filledRows.length; order++) {
    const row = filledRows[order]
    try {
      const originalYuan = parseAdditionExpressionToCents(row.expression)
      participants.push({
        userId: row.userId,
        originalExpression: row.expression.trim(),
        order,
      })
      parsedParticipants.push({
        userId: row.userId,
        originalCents: yuanToCents(originalYuan),
        order,
      })
    } catch (error) {
      throw new Error(
        error instanceof Error ? `第 ${order + 1} 列原始金額：${error.message}` : '原始金額格式錯誤',
      )
    }
  }

  const userById = new Map(input.users.map((user) => [user.id, user.username]))
  const allocations = computeAllocations({
    finalCents,
    participants: parsedParticipants,
  }).map((allocation) => ({
    userId: allocation.userId,
    username: userById.get(allocation.userId) ?? '未知使用者',
    originalCents: allocation.originalCents,
    allocatedCents: allocation.allocatedCents,
  }))

  return {
    title,
    payerId: payer.id,
    payerUsername: payer.username,
    finalCents,
    participants,
    allocations,
  }
}

export async function submitPreviewTransaction(params: {
  preview: ExpensePreview
  submitFn: TransactionPreviewSubmitFn
  router: TransactionPreviewRouter
}) {
  const response = await params.submitFn({
    data: {
      title: params.preview.title,
      payerId: params.preview.payerId,
      finalCents: params.preview.finalCents,
      participants: params.preview.participants,
    },
  })

  await params.router.invalidate()
  await params.router.navigate({
    to: '/transactions/$transactionId',
    params: { transactionId: response.transactionId },
  })
}

type NewTransactionPageProps = {
  users: SelectUser[]
  currentUserId: string | null
}

export function NewTransactionPage({ users, currentUserId }: NewTransactionPageProps) {
  const router = useRouter()
  const submitFn = useServerFn(createExpenseTransaction)

  const [title, setTitle] = useState('')
  const [payerId, setPayerId] = useState(currentUserId ?? '')
  const [finalYuan, setFinalYuan] = useState('')
  const [rows, setRows] = useState<Row[]>([{ userId: '', userInput: '', expression: '' }])
  const [preview, setPreview] = useState<ExpensePreview | null>(null)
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
    setRows((currentRows) => [...currentRows, { userId: '', userInput: '', expression: '' }])
  }

  function removeRow(index: number) {
    setRows((currentRows) => currentRows.filter((_, rowIndex) => rowIndex !== index))
  }

  function updateRow(index: number, patch: Partial<Row>) {
    setRows((currentRows) =>
      currentRows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    )
  }

  function onParticipantUserInput(index: number, userInput: string) {
    const matchedUser = users.find((user) => user.username === userInput)
    updateRow(index, { userInput, userId: matchedUser?.id ?? '' })
  }

  function onParticipantUserInputTab(event: React.KeyboardEvent<HTMLInputElement>, rowIndex: number) {
    if (event.key !== 'Tab' || event.shiftKey) return
    const row = rows[rowIndex]
    if (!row || row.userId) return

    const keyword = row.userInput.trim().toLowerCase()
    const firstMatchedUser =
      users.find((user) => user.username.toLowerCase().startsWith(keyword)) ?? users[0]

    if (!firstMatchedUser) return
    updateRow(rowIndex, { userId: firstMatchedUser.id, userInput: firstMatchedUser.username })
  }

  function onExpressionInputTab(event: React.KeyboardEvent<HTMLInputElement>, rowIndex: number) {
    if (event.key !== 'Tab' || event.shiftKey || rowIndex !== rows.length - 1) return
    event.preventDefault()
    setRows((currentRows) => [...currentRows, { userId: '', userInput: '', expression: '' }])
    requestAnimationFrame(() => {
      participantUserInputRefs.current[rowIndex + 1]?.focus()
    })
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    try {
      setPreview(
        buildExpensePreview({
          title,
          payerId,
          finalYuan,
          rows,
          users,
        }),
      )
    } catch (error) {
      setError(error instanceof Error ? error.message : '建立失敗')
    }
  }

  async function onConfirmCreate() {
    if (!preview) return

    setError(null)
    setPending(true)
    try {
      await submitPreviewTransaction({
        preview,
        submitFn,
        router: {
          invalidate: router.invalidate,
          navigate: router.navigate,
        },
      })
    } catch (error) {
      setError(error instanceof Error ? error.message : '建立失敗')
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
                onChange={(event) => setTitle(event.target.value)}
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
                  {users.map((user) => (
                    <SelectItem key={user.id} value={user.id}>
                      {user.username}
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
                onChange={(event) => setFinalYuan(event.target.value)}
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
              {rows.map((row, index) => (
                <div key={index} className="bg-muted/40 flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label className="text-xs whitespace-nowrap">使用者</Label>
                    <Input
                      ref={(element) => {
                        participantUserInputRefs.current[index] = element
                      }}
                      value={row.userInput}
                      onChange={(event) => onParticipantUserInput(index, event.target.value)}
                      onKeyDown={(event) => onParticipantUserInputTab(event, index)}
                      onFocus={() => {
                        if (!row.userInput && row.userId) {
                          onParticipantUserInput(
                            index,
                            users.find((user) => user.id === row.userId)?.username ?? '',
                          )
                        }
                      }}
                      placeholder="輸入或選擇使用者"
                      list={`participant-users-${index}`}
                    />
                  </div>
                  <datalist id={`participant-users-${index}`}>
                    {users.map((user) => (
                      <option key={user.id} value={user.username} />
                    ))}
                  </datalist>
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label className="text-xs whitespace-nowrap">原始金額（元，可含 +）</Label>
                    <Input
                      value={row.expression}
                      onChange={(event) => updateRow(index, { expression: event.target.value })}
                      onKeyDown={(event) => onExpressionInputTab(event, index)}
                      placeholder="250 或 50+20+15"
                    />
                  </div>
                  {rows.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeRow(index)}
                      tabIndex={-1}
                    >
                      移除
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>

            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? '建立中…' : '預覽分攤'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setPreview(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>確認記帳內容</DialogTitle>
            <DialogDescription>請先確認基本資料與分攤結果，確認後才會正式建立交易。</DialogDescription>
          </DialogHeader>

          {preview ? (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
                <div className="space-y-1">
                  <p className="text-muted-foreground text-xs">標題</p>
                  <p className="font-medium">{preview.title}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-muted-foreground text-xs">付款人</p>
                  <p className="font-medium">{preview.payerUsername}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-muted-foreground text-xs">折扣後實付總額</p>
                  <p className="font-medium tabular-nums">{formatTwd(preview.finalCents)}</p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">分攤預覽</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>參與者</TableHead>
                      <TableHead className="text-right">原始</TableHead>
                      <TableHead className="text-right">分攤</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.allocations.map((allocation) => (
                      <TableRow key={allocation.userId}>
                        <TableCell className="font-medium">
                          {allocation.username}
                          {allocation.userId === preview.payerId ? (
                            <span className="text-muted-foreground ml-2 text-xs">（墊款）</span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatTwd(allocation.originalCents)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatTwd(allocation.allocatedCents)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)} disabled={pending}>
              返回修改
            </Button>
            <Button onClick={onConfirmCreate} disabled={pending}>
              {pending ? '建立中…' : '確認建立'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
