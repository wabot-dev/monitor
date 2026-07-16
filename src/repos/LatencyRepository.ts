import { Pool } from 'pg'
import { singleton } from '@wabot-dev/framework'

/**
 * Minimal row needed to compute turn-based response latency. Only `type` and
 * `createdAt` (the DB column, single clock) drive the windowing — message text
 * is irrelevant, so we don't load `data` at all.
 */
export interface ILatencyItem {
  chatId: string
  type: 'humanMessage' | 'botMessage' | 'functionCall'
  createdAt: number
}

/**
 * Read-only source for response-latency computation. Returns chat_item rows
 * ordered by `created_at` ASC (the clock the windowing algorithm uses), limited
 * to the fields the turn analyzer needs. Fault-tolerant like the other repos.
 */
@singleton()
export class LatencyRepository {
  constructor(private pool: Pool) {}

  async itemsSince(since: Date): Promise<ILatencyItem[]> {
    try {
      const { rows } = await this.pool.query(
        `SELECT chat_id, (data->>'type') AS type, created_at
           FROM wabot.chat_item
          WHERE created_at >= $1 AND data->>'type' IN ('humanMessage', 'botMessage', 'functionCall')
          ORDER BY chat_id, created_at ASC`,
        [since],
      )
      return rows.map((r: any) => ({
        chatId: r.chat_id,
        type: r.type,
        createdAt: r.created_at ? new Date(r.created_at).getTime() : 0,
      }))
    } catch {
      return []
    }
  }
}
