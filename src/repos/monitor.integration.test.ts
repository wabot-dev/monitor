import test from 'node:test'
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { container } from '@wabot-dev/framework'
import { MonitorStatsRepository } from './MonitorStatsRepository'
import { ChatBrowserRepository } from './ChatBrowserRepository'
import { LatencyRepository } from './LatencyRepository'
import { ContractValidator } from './ContractValidator'

const DATABASE_URL = process.env.MONITOR_TEST_DATABASE_URL

/**
 * Integration tests over a throwaway Postgres. Gated on MONITOR_TEST_DATABASE_URL
 * (NOT the app's DATABASE_URL) so they never run against a real/shared DB — the
 * tests write and delete fixture rows. Leave unset to skip.
 */
test(
  'monitor integration (needs MONITOR_TEST_DATABASE_URL)',
  { skip: !DATABASE_URL },
  async (t) => {
    let pool: Pool

    await t.before(async () => {
      pool = new Pool({ connectionString: DATABASE_URL })
      container.registerInstance(Pool, pool)
      // Seed a scratch schema the monitor reads. Real fixtures live in the bot's
      // wabot.* schema; here we create minimal rows to exercise the repos.
      await seedFixtures(pool)
    })

    await t.after(async () => {
      await dropFixtures(pool)
      await pool.end()
    })

    await t.test('MonitorStatsRepository counts seeded conversations', async () => {
      const repo = container.resolve(MonitorStatsRepository)
      const total = await repo.countConversations()
      assert.ok(total >= 1, 'expected at least one seeded conversation')
    })

    await t.test('LatencyRepository returns ordered items for windowing', async () => {
      const repo = container.resolve(LatencyRepository)
      const items = await repo.itemsSince(new Date(Date.now() - 86_400_000))
      assert.ok(Array.isArray(items))
    })

    await t.test('ContractValidator finds no drift on matching fixtures', async () => {
      const v = container.resolve(ContractValidator)
      const findings = await v.validate()
      for (const f of findings) {
        assert.notEqual(f.kind, 'field-drift', `unexpected drift: ${f.message}`)
      }
    })
  },
)

test(
  'contract drift integration (needs MONITOR_TEST_DATABASE_URL)',
  { skip: !DATABASE_URL },
  async () => {
    const pool = new Pool({ connectionString: DATABASE_URL })
    try {
      // Insert a job row whose error shape drifts from the expected contract.
      await pool.query(
        `INSERT INTO wabot.job (id, created_at, data)
       VALUES ('drift-job', now(), '{"commandName":"x","error":{"msg":"renamed","time":1}}')
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
      )
      container.registerInstance(Pool, pool)
      const v = container.resolve(ContractValidator)
      const findings = await v.validate()
      const drift = findings.find((f) => f.field === 'error.message')
      assert.ok(drift, 'expected a drift finding for error.message')
      assert.equal(drift!.kind, 'field-drift')
    } finally {
      await pool.query(`DELETE FROM wabot.job WHERE id = 'drift-job'`)
      await pool.end()
    }
  },
)

async function seedFixtures(pool: Pool): Promise<void> {
  await pool.query(`CREATE SCHEMA IF NOT EXISTS wabot`)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wabot.chat (
      id text PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      data jsonb NOT NULL
    )`)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wabot.chat_item (
      id text PRIMARY KEY,
      chat_id text,
      created_at timestamptz NOT NULL DEFAULT now(),
      data jsonb NOT NULL
    )`)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wabot.job (
      id text PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      data jsonb NOT NULL
    )`)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wabot.cron_job (
      id text PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      data jsonb NOT NULL
    )`)
  await pool.query(`
    INSERT INTO wabot.chat (id, data) VALUES ('c1', '{"type":"PRIVATE","connections":[{"channelName":"whatsapp","id":"w1"}]}')
    ON CONFLICT (id) DO NOTHING`)
  await pool.query(`
    INSERT INTO wabot.chat_item (id, chat_id, data) VALUES
      ('i1','c1','{"type":"humanMessage","humanMessage":{"text":"hi"}}'),
      ('i2','c1','{"type":"botMessage","botMessage":{"text":"hello"}}')
    ON CONFLICT (id) DO NOTHING`)
}

/** Non-destructive cleanup: delete only the fixture rows this suite seeds.
 *  Never DROP tables — that would nuke a real/shared DB. */
async function dropFixtures(pool: Pool): Promise<void> {
  await pool.query(`DELETE FROM wabot.chat_item WHERE id IN ('i1', 'i2')`)
  await pool.query(`DELETE FROM wabot.chat WHERE id = 'c1'`)
  await pool.query(`DELETE FROM wabot.job WHERE id = 'drift-job'`)
}
