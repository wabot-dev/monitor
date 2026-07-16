/**
 * Expected JSONB shapes the monitor's SQL depends on. These mirror the
 * framework's serialization format (IChatData, IChatItem, IJobData, cron_job)
 * but are NOT enforced at the DB boundary — only inside the framework's
 * TypeScript build. This map is the monitor's declaration of that implicit
 * contract, checked at boot to turn silent drift into a loud warning.
 */
export type JsonKind = 'string' | 'number' | 'boolean' | 'array' | 'object'

export interface IFieldExpectation {
  path: string
  kind: JsonKind
  allowedValues?: string[]
  /** Only check this field when this sibling path is present (e.g. 'error' for 'error.message'). */
  requires?: string
  /** Field may be absent with no sibling condition. */
  optional?: boolean
}

export interface ITableExpectation {
  table: string
  fields: IFieldExpectation[]
}

export const EXPECTED_SHAPES: ITableExpectation[] = [
  {
    table: 'wabot.chat',
    fields: [
      { path: 'type', kind: 'string' },
      { path: 'connections', kind: 'array' },
    ],
  },
  {
    table: 'wabot.chat_item',
    fields: [
      { path: 'type', kind: 'string', allowedValues: ['botMessage', 'humanMessage', 'functionCall'] },
    ],
  },
  {
    table: 'wabot.job',
    fields: [
      { path: 'commandName', kind: 'string' },
      { path: 'error.message', kind: 'string', requires: 'error' },
      { path: 'error.time', kind: 'number', requires: 'error' },
    ],
  },
  {
    table: 'wabot.cron_job',
    fields: [
      { path: 'name', kind: 'string' },
      { path: 'commandName', kind: 'string' },
      { path: 'cron', kind: 'string' },
      { path: 'enabled', kind: 'boolean' },
    ],
  },
]
