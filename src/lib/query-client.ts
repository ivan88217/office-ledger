import { QueryClient } from '@tanstack/react-query'

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
      },
    },
  })
}

let browserClient: QueryClient | undefined

export function getQueryClient() {
  if (typeof window === 'undefined') {
    return makeClient()
  }
  browserClient ??= makeClient()
  return browserClient
}
