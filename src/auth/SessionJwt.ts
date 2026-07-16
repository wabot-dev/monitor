import { createHmac, timingSafeEqual } from 'node:crypto'
import { singleton } from '@wabot-dev/framework'

export interface ISessionClaims {
  sub: string
}

/**
 * Self-contained HS256 JWT sign/verify for browser sessions. Deliberately does
 * NOT use the framework's `Jwt` service: that persists refresh tokens to
 * Postgres, which would violate the monitor's read-only posture. This signs and
 * verifies stateless access tokens held in an httpOnly cookie — no DB writes.
 */
@singleton()
export class SessionJwt {
  sign(claims: ISessionClaims, secret: string, ttlSeconds: number): string {
    const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    const now = Math.floor(Date.now() / 1000)
    const payload = b64url(JSON.stringify({ ...claims, iat: now, exp: now + ttlSeconds }))
    const data = `${header}.${payload}`
    return `${data}.${this.signature(data, secret)}`
  }

  verify(token: string, secret: string): ISessionClaims | null {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const data = `${parts[0]}.${parts[1]}`
    if (!safeEqual(parts[2], this.signature(data, secret))) return null
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString())
      if (typeof payload.exp !== 'number' || Math.floor(Date.now() / 1000) >= payload.exp)
        return null
      if (typeof payload.sub !== 'string') return null
      return { sub: payload.sub }
    } catch {
      return null
    }
  }

  private signature(data: string, secret: string): string {
    return createHmac('sha256', secret).update(data).digest('base64url')
  }
}

const b64url = (s: string): string => Buffer.from(s).toString('base64url')

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return timingSafeEqual(ab, bb)
}
