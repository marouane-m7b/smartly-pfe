import type { NextRequest } from 'next/server'

export function isSameOrigin(request: NextRequest) {
  const host = request.headers.get('host')
  if (!host) return false

  return request.headers.get('origin') === `${request.nextUrl.protocol}//${host}`
}

export function redirectAfterPost(path: string) {
  return new Response(null, { status: 303, headers: { Location: path } })
}
