import { Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, LogOut, Menu } from 'lucide-react'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetTrigger } from '#/components/ui/sheet'
import { getSessionUser, logoutUser } from '#/features/auth/auth.functions'
import ThemeToggle from '#/components/ThemeToggle'

const nav = [
  { to: '/' as const, label: '總覽' },
  { to: '/transactions/new' as const, label: '記帳' },
  { to: '/prepayments/new' as const, label: '預付款' },
  { to: '/settlements/new' as const, label: '還款' },
  { to: '/colleagues' as const, label: '同事列表' },
]

export function AppHeader() {
  const router = useRouter()
  const getSession = useServerFn(getSessionUser)
  const doLogout = useServerFn(logoutUser)

  const { data: session } = useQuery({
    queryKey: ['session'],
    queryFn: () => getSession(),
  })

  const user = session?.user

  async function onLogout() {
    await doLogout()
    await router.invalidate()
    window.location.href = '/login'
  }

  return (
    <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-50 border-b backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
        <Link
          to="/"
          className="text-foreground flex items-center gap-2 font-semibold tracking-tight"
        >
          <img
            src="/office-ledger-logo.png"
            alt="OfficeLedger"
            width={32}
            height={32}
            className="h-8 w-8 shrink-0 rounded-lg object-cover shadow-sm ring-1 ring-border"
          />
          <span className="hidden sm:inline">OfficeLedger</span>
        </Link>

        {user ? (
          <nav className="hidden items-center gap-1 md:flex">
            {nav.map((item) => (
              <Button key={item.to} variant="ghost" size="sm" asChild>
                <Link to={item.to}>{item.label}</Link>
              </Button>
            ))}
          </nav>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          {user ? (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="hidden sm:inline-flex">
                    {user.username}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link to="/settings/password">
                      <KeyRound className="mr-2 h-4 w-4" />
                      更換密碼
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onLogout()}>
                    <LogOut className="mr-2 h-4 w-4" />
                    登出
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" size="icon" className="md:hidden">
                    <Menu className="h-4 w-4" />
                    <span className="sr-only">選單</span>
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-64">
                  <div className="mt-8 flex flex-col gap-2">
                    <p className="text-muted-foreground text-sm">{user.username}</p>
                    {nav.map((item) => (
                      <Button key={item.to} variant="ghost" className="justify-start" asChild>
                        <Link to={item.to}>{item.label}</Link>
                      </Button>
                    ))}
                    <Button variant="ghost" className="justify-start" asChild>
                      <Link to="/settings/password">
                        <KeyRound className="mr-2 h-4 w-4" />
                        更換密碼
                      </Link>
                    </Button>
                    <Button variant="ghost" className="justify-start" onClick={() => onLogout()}>
                      <LogOut className="mr-2 h-4 w-4" />
                      登出
                    </Button>
                  </div>
                </SheetContent>
              </Sheet>
            </>
          ) : (
            <Button size="sm" variant="default" asChild>
              <Link to="/login">登入</Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
