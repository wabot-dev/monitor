import test from 'node:test'
import assert from 'node:assert/strict'
import { createUiHarness } from '@wabot-dev/framework/testing'
import { MonitorController } from './MonitorController'
import { AuthController } from './AuthController'
import { MonitorStatsService } from '../services/MonitorStatsService'
import { MonitorStatsRepository } from '../repos/MonitorStatsRepository'
import { LatencyService } from '../services/LatencyService'
import { MonitorConfig } from '../config/MonitorConfig'
import { SessionJwt } from '../auth/SessionJwt'
import type { IMonitorDashboard } from '../repos/IMonitorStats'

const SECRET = 'unit-test-secret'
const USER = 'admin'
const PASS = 's3cret'
const COOKIE = 'monitor_session'

const dashboard: IMonitorDashboard = {
  conversations: {
    total: 42,
    byType: [{ name: 'PRIVATE', count: 42 }],
    byChannel: [{ name: 'whatsapp', count: 40 }],
    new24h: 3,
    new7d: 9,
  },
  messages: { total: 500, byType: [{ name: 'humanMessage', count: 250 }], last24h: 30 },
  errors: { total: 2, last24h: 0, byCommand: [{ name: 'send-x', count: 2 }] },
  jobs: { running: 1, pending: 0, succeeded: 88, failed: 2 },
  cron: [
    {
      name: 'cleanup',
      commandName: 'cleanup',
      cron: '0 * * * *',
      enabled: true,
      lastRunAt: 1_700_000_000_000,
      nextRunAt: 1_700_003_600_000,
    },
  ],
  generatedAt: 1_700_000_000_000,
}

const fakeStats = { getDashboard: async () => dashboard } as unknown as MonitorStatsService
const fakeRepo = {
  listErrors: async () => [],
  countErrors: async () => 0,
  listJobs: async () => [],
  countJobs: async () => 0,
  listMessages: async () => [],
  countMessages: async () => 0,
} as unknown as MonitorStatsRepository
const fakeLatency = {
  unansweredCount: async () => 5,
  report: async () => ({}),
} as unknown as LatencyService

let harness: Awaited<ReturnType<typeof createUiHarness>>
let sessionCookie: string

test.before(async () => {
  process.env.MONITOR_USERNAME = USER
  process.env.MONITOR_PASSWORD = PASS
  process.env.MONITOR_JWT_SECRET = SECRET
  const config = new MonitorConfig()
  const jwt = new SessionJwt()
  sessionCookie = `${COOKIE}=${jwt.sign({ sub: USER }, SECRET, 3600)}`
  harness = await createUiHarness({
    controllers: [MonitorController, AuthController],
    register: [
      [MonitorStatsService, fakeStats],
      [MonitorStatsRepository, fakeRepo],
      [LatencyService, fakeLatency],
      [MonitorConfig, config],
      [SessionJwt, jwt],
    ],
  })
})

test.after(async () => {
  delete process.env.MONITOR_USERNAME
  delete process.env.MONITOR_PASSWORD
  delete process.env.MONITOR_JWT_SECRET
  await harness.close()
})

test('overview without session → redirects to the login page', async () => {
  const res = await harness.get('/monitor') // follows 302 → /monitor/login
  assert.equal(res.status, 200)
  assert.match(res.text, /Wabot Monitor/)
  assert.match(res.text, /Contraseña/)
})

test('overview with valid session → 200 and renders KPIs + unanswered turns', async () => {
  const res = await harness.get('/monitor', { headers: { Cookie: sessionCookie } })
  assert.equal(res.status, 200)
  assert.match(res.text, /Overview/)
  assert.match(res.text, /Conversaciones/)
  assert.match(res.text, /Turnos sin respuesta/)
  assert.match(res.text, /5/) // unanswered count from fakeLatency
})

test('errors page renders empty state when authenticated', async () => {
  const res = await harness.get('/monitor/errors', { headers: { Cookie: sessionCookie } })
  assert.equal(res.status, 200)
  assert.match(res.text, /Errores/)
})
