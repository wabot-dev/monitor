// Side-effect imports: register every @uiController before run(). With
// directories: [] the runner scans nothing, so this is how controllers register.
import './controllers/MonitorController'
import './controllers/ChatBrowserController'
import './controllers/LatencyController'
import './controllers/AuthController'

import { run, type IProjectRunnerConfig } from '@wabot-dev/framework'

function requireEnv(name: string): string {
  const v = process.env[name]
  if (!v || v.trim() === '') {
    console.error(`Missing required env var: ${name}. Set it before starting the monitor.`)
    process.exit(1)
  }
  return v
}

// Module-level guards run on import in BOTH paths: the generated prod entry
// (WABOT_BUNDLED=1) imports this module BEFORE it calls run(), so a missing key
// fails fast before the server ever listens. Contract validation no longer runs
// here — it is lazy, on the first authenticated request, via
// ContractDriftMiddleware, so it fires in both dev and prod (there is no
// post-run lifecycle hook in the runner).
requireEnv('DATABASE_URL')
requireEnv('MONITOR_USERNAME')
requireEnv('MONITOR_PASSWORD')
requireEnv('MONITOR_JWT_SECRET')

export const config: IProjectRunnerConfig = {
  // directories: [] → no bot/command/cron scanning; only PG + HTTP + the
  // monitor's own @uiController routes come up (registered by the imports above).
  directories: [],
}

export default config

// Dev boots run() itself; the prod bundle's generated entry calls run(), so we
// must NOT call it here when bundled (would double-boot).
if (process.env.WABOT_BUNDLED !== '1') {
  run(config)
}
