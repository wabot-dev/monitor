import { Cookies, isNotEmpty, isOptional, isString } from '@wabot-dev/framework'
import { action, redirect, uiController, view } from '@wabot-dev/framework/ui'
import { MonitorConfig } from '../config/MonitorConfig'
import { SessionJwt } from '../auth/SessionJwt'
import { LoginPage } from '../ui/LoginPage'

class LoginQuery {
  @isOptional()
  @isString()
  error?: string
}

class LoginDto {
  @isString()
  @isNotEmpty()
  username?: string

  @isString()
  @isNotEmpty()
  password?: string
}

/**
 * Login/logout under `/monitor`. Has NO auth middleware so the login page and
 * its actions are reachable while unauthenticated. On valid credentials it
 * signs a stateless HS256 session JWT and stores it in an httpOnly cookie, then
 * redirects to the dashboard. Logout clears the cookie.
 */
@uiController({ path: '/monitor' })
export class AuthController {
  constructor(
    private config: MonitorConfig,
    private jwt: SessionJwt,
    private cookies: Cookies,
  ) {}

  @view({ path: 'login', title: 'Iniciar sesión · Monitor' })
  loginPage(input: LoginQuery) {
    return <LoginPage error={input.error === '1'} />
  }

  @action()
  async login(input: LoginDto) {
    const user = input.username ?? ''
    const pass = input.password ?? ''
    if (!this.config.credentialsMatch(user, pass)) {
      return redirect('/monitor/login?error=1')
    }
    const token = this.jwt.sign({ sub: user }, this.config.jwtSecret, this.config.sessionTtlSeconds)
    this.cookies.set(this.config.sessionCookie, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.cookieSecure,
      maxAge: this.config.sessionTtlSeconds * 1000,
      path: '/monitor',
    })
    return redirect('/monitor')
  }

  @action()
  async logout() {
    this.cookies.clear(this.config.sessionCookie, { path: '/monitor' })
    return redirect('/monitor/login')
  }
}
