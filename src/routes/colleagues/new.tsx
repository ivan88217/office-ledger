import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import { createColleague } from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'

export const Route = createFileRoute('/colleagues/new')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  component: NewColleaguePage,
})

function NewColleaguePage() {
  const router = useRouter()
  const submitFn = useServerFn(createColleague)

  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [success, setSuccess] = useState<{
    username: string
    email: string
    emailWasGenerated: boolean
  } | null>(null)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    setPending(true)
    try {
      const res = await submitFn({
        data: {
          username,
          password,
          email: email.trim() || undefined,
        },
      })
      setSuccess({
        username: res.username,
        email: res.email,
        emailWasGenerated: res.emailWasGenerated,
      })
      setUsername('')
      setEmail('')
      setPassword('')
      await router.invalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : '建立失敗')
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-6 px-4 py-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">新增同事</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            建立後請把<strong className="text-foreground">登入 Email</strong>與<strong className="text-foreground">密碼</strong>交給對方（我們不會再次顯示密碼）。
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/colleagues">返回列表</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>帳號內容</CardTitle>
          <CardDescription>
            Email 可留空，系統會產生占位地址；同事仍可用該 Email 在登入頁進入系統。
          </CardDescription>
        </CardHeader>
        <CardContent>
          {success ? (
            <Alert className="border-green-600/50 bg-green-50/50 dark:bg-green-950/20">
              <AlertTitle>已建立</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  <span className="font-medium">名稱：</span>
                  {success.username}
                </p>
                <p className="break-all">
                  <span className="font-medium">登入 Email：</span>
                  <code className="bg-muted rounded px-1 py-0.5 text-sm">{success.email}</code>
                </p>
                {success.emailWasGenerated ? (
                  <p className="text-muted-foreground text-xs">
                    此為系統產生的信箱，請務必複製給同事；無法收信，僅供登入帳號使用。
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button type="button" variant="secondary" asChild>
                    <Link to="/colleagues">回到同事列表</Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSuccess(null)}
                  >
                    再新增一位
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              {error ? (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}

              <div className="space-y-2">
                <Label htmlFor="username">顯示名稱 / 使用者名稱</Label>
                <Input
                  id="username"
                  autoComplete="off"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="例如：王小明"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Email（選填）</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="若已知同事信箱可填；留空則自動產生"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">初始密碼</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                />
                <p className="text-muted-foreground text-xs">至少 6 字元，請另以安全管道告知同事。</p>
              </div>

              <Button type="submit" className="w-full" disabled={pending}>
                {pending ? '建立中…' : '建立帳號'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
