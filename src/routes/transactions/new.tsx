import { createFileRoute } from '@tanstack/react-router'
import { listUsersForSelect } from '#/features/auth/auth.functions'
import { requireSessionUser } from '#/features/auth/require-session'
import { NewTransactionPage } from './-new-transaction-page'

export const Route = createFileRoute('/transactions/new')({
  beforeLoad: async () => {
    await requireSessionUser()
  },
  loader: async () => {
    return listUsersForSelect()
  },
  component: NewTransactionRoutePage,
})

function NewTransactionRoutePage() {
  const { users, currentUserId } = Route.useLoaderData()
  return <NewTransactionPage users={users} currentUserId={currentUserId} />
}
