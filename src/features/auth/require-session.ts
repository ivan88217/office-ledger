import { redirect } from '@tanstack/react-router'
import { getSessionUser } from '#/features/auth/auth.functions'

export async function requireSessionUser() {
  const { user } = await getSessionUser()
  if (!user) {
    throw redirect({ to: '/login' })
  }
  return user
}
