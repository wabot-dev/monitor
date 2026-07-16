import { injectable, type IMiddleware } from '@wabot-dev/framework'
import type { Request, Response } from 'express'
import { MonitorConfig } from '../config/MonitorConfig'
import { SessionJwt } from './SessionJwt'

/**
 * Session guard for the monitor: reads the JWT from the session cookie and
 * verifies it. On a missing/invalid/expired session it redirects (302) to
 * /monitor/login — a browser navigation cannot send an Authorization header, so
 * a cookie + redirect is the correct UX (not a 401 error page). Wired on the
 * protected controllers; the AuthController (login/logout) has no middleware.
 */
@injectable()
export class MonitorAuthMiddleware implements IMiddleware {
  constructor(
    private config: MonitorConfig,
    private jwt: SessionJwt,
  ) {}

  async handle(req: Request, res: Response): Promise<void> {
    const token = readCookie(req.headers.cookie, this.config.sessionCookie)
    const claims = token ? this.jwt.verify(token, this.config.jwtSecret) : null
    if (!claims) {
      res.redirect(302, '/monitor/login')
    }
    // valid session → fall through; the framework continues to the handler
  }
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=')
    if (k === name) return decodeURIComponent(rest.join('='))
  }
  return undefined
}
