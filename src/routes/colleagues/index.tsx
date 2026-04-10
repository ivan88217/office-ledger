import { createFileRoute, Link } from '@tanstack/react-router'
import { listOfficeColleagues } from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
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
import { UserPlus } from 'lucide-react'

export const Route = createFileRoute('/colleagues/')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  loader: async () => {
    return listOfficeColleagues()
  },
  component: ColleaguesPage,
})

function ColleaguesPage() {
  const { colleagues } = Route.useLoaderData()

  return (
    <main className="mx-auto max-w-4xl space-y-8 px-4 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">同事</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            可預先建立帳號，不必等對方自行註冊；登入一律使用 Email 與密碼。
          </p>
        </div>
        <Button asChild>
          <Link to="/colleagues/new">
            <UserPlus className="mr-2 h-4 w-4" />
            新增同事
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>所有人員</CardTitle>
          <CardDescription>分攤、預付、還款下拉選單會使用此名單</CardDescription>
        </CardHeader>
        <CardContent>
          {colleagues.length === 0 ? (
            <p className="text-muted-foreground text-sm">尚無使用者。</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>名稱</TableHead>
                  <TableHead>登入 Email</TableHead>
                  <TableHead className="text-right">建立時間</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {colleagues.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.username}</TableCell>
                    <TableCell className="text-muted-foreground max-w-[280px] truncate font-mono text-sm">
                      {c.email}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-right text-sm">
                      {new Date(c.createdAt).toLocaleString('zh-TW')}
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
