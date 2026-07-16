import { timingSafeEqual } from 'node:crypto'
import { singleton } from '@wabot-dev/framework'

const req = (name: string): string => {
  const v = process.env[name]
  if (!v || v.trim() === '') throw new Error(`Missing required env var: ${name}`)
  return v
}
const num = (name: string, def: number): number => {
  const n = Number(process.env[name])
  return Number.isFinite(n) ? n : def
}
const str = (name: string, def: string): string => process.env[name]?.trim() || def
const bool = (name: string, def: boolean): boolean => {
  const v = process.env[name]?.trim().toLowerCase()
  if (v === undefined || v === '') return def
  return v === '1' || v === 'true' || v === 'yes'
}

/**
 * Env-driven configuration for the monitor. Required vars (USERNAME, PASSWORD,
 * JWT_SECRET) are also checked at module load in `_run_.ts` for fail-fast boot;
 * reading them here again is a safety net for direct resolution (e.g. tests).
 */
@singleton()
export class MonitorConfig {
  readonly username: string
  readonly password: string
  readonly jwtSecret: string
  readonly sessionTtlSeconds: number
  readonly sessionCookie: string
  readonly cookieSecure: boolean
  readonly pageSize: number
  readonly maxPageSize: number
  readonly threadLimit: number

  constructor() {
    this.username = req('MONITOR_USERNAME')
    this.password = req('MONITOR_PASSWORD')
    this.jwtSecret = req('MONITOR_JWT_SECRET')
    this.sessionTtlSeconds = num('MONITOR_SESSION_TTL_SECONDS', 43_200) // 12h
    this.sessionCookie = str('MONITOR_SESSION_COOKIE', 'monitor_session')
    this.cookieSecure = bool('MONITOR_COOKIE_SECURE', false)
    this.pageSize = num('MONITOR_PAGE_SIZE', 50)
    this.maxPageSize = num('MONITOR_MAX_PAGE_SIZE', 200)
    this.threadLimit = num('MONITOR_THREAD_LIMIT', 1000)
  }

  /** Constant-time credential check against the env-provided user/pass. */
  credentialsMatch(user: string, pass: string): boolean {
    return safeEq(user, this.username) && safeEq(pass, this.password)
  }
}

function safeEq(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return timingSafeEqual(ab, bb)
}
