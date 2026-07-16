import test from 'node:test'
import assert from 'node:assert/strict'
import { ContractValidator } from './ContractValidator'

type Sample = any | null | 'missing'

function fakePool(samples: Record<string, Sample>): any {
  return {
    async query(sql: string) {
      for (const table of Object.keys(samples)) {
        if (sql.startsWith(`SELECT data FROM ${table} `)) {
          const s = samples[table]
          if (s === 'missing') throw new Error(`relation ${table} does not exist`)
          return { rows: s === null ? [] : [{ data: s }] }
        }
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }
}

test('matching shapes produce no findings', async () => {
  const v = new ContractValidator(
    fakePool({
      'wabot.chat': { type: 'PRIVATE', connections: [{ channelName: 'whatsapp' }] },
      'wabot.chat_item': { type: 'botMessage', botMessage: { text: 'hi' } },
      'wabot.job': { commandName: 'x', error: { message: 'e', time: 1 } },
      'wabot.cron_job': { name: 'c', commandName: 'x', cron: '* * * * *', enabled: true },
    }) as any,
  )
  assert.deepEqual(await v.validate(), [])
})

test('renamed error.message is reported as field drift', async () => {
  const v = new ContractValidator(
    fakePool({
      'wabot.chat': { type: 'PRIVATE', connections: [] },
      'wabot.chat_item': { type: 'humanMessage' },
      'wabot.job': { commandName: 'x', error: { msg: 'renamed', time: 1 } },
      'wabot.cron_job': { name: 'c', commandName: 'x', cron: '*', enabled: false },
    }) as any,
  )
  const findings = await v.validate()
  const f = findings.find((x) => x.field === 'error.message')
  assert.ok(f, 'expected a drift finding for error.message')
  assert.equal(f!.kind, 'field-drift')
  assert.match(f!.message, /wabot\.job data\.error\.message expected string but got absent/)
})

test('empty tables produce no findings (nothing to sample)', async () => {
  const v = new ContractValidator(
    fakePool({
      'wabot.chat': null,
      'wabot.chat_item': null,
      'wabot.job': null,
      'wabot.cron_job': null,
    }) as any,
  )
  assert.deepEqual(await v.validate(), [])
})

test('missing table is reported distinctly from field drift', async () => {
  const v = new ContractValidator(
    fakePool({
      'wabot.chat': { type: 'PRIVATE', connections: [] },
      'wabot.chat_item': { type: 'humanMessage' },
      'wabot.job': { commandName: 'x' },
      'wabot.cron_job': 'missing',
    }) as any,
  )
  const findings = await v.validate()
  const f = findings.find((x) => x.table === 'wabot.cron_job')
  assert.ok(f, 'expected a finding for cron_job')
  assert.equal(f!.kind, 'table-missing')
  assert.match(f!.message, /table missing: wabot\.cron_job/)
})

test('wrong chat_item type value is reported with allowed-values hint', async () => {
  const v = new ContractValidator(
    fakePool({
      'wabot.chat': { type: 'PRIVATE', connections: [] },
      'wabot.chat_item': { type: 'systemMessage' },
      'wabot.job': { commandName: 'x' },
      'wabot.cron_job': { name: 'c', commandName: 'x', cron: '*', enabled: true },
    }) as any,
  )
  const findings = await v.validate()
  const f = findings.find((x) => x.field === 'type' && x.table === 'wabot.chat_item')
  assert.ok(f, 'expected a drift finding for chat_item.type')
  assert.match(f!.message, /one of botMessage, humanMessage, functionCall/)
})

test('optional error fields absent on a successful job are not drift', async () => {
  const v = new ContractValidator(
    fakePool({
      'wabot.chat': { type: 'PRIVATE', connections: [] },
      'wabot.chat_item': { type: 'humanMessage' },
      'wabot.job': { commandName: 'x' },
      'wabot.cron_job': { name: 'c', commandName: 'x', cron: '*', enabled: true },
    }) as any,
  )
  const findings = await v.validate()
  assert.equal(findings.find((x) => x.field?.startsWith('error')), undefined)
})
