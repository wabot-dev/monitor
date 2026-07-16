import type { ILatencyItem } from '../repos/LatencyRepository'

/**
 * A recognized turn: a maximal run of non-botMessage items, terminated by a
 * botMessage (answered) or by thread end (unanswered). `latencyMs` is
 * `botMessage.createdAt − firstItem.createdAt`, measured entirely on the
 * `created_at` column (single clock). Extra humans in the run are *superseded*
 * (counted, but they don't spawn their own turn) — the processLoop addresses
 * the combined context, so they were answered, just slowly.
 */
export interface ITurn {
  chatId: string
  /** epoch ms of the run's first item */
  startedAt: number
  /** epoch ms of the terminating botMessage; null for unanswered turns */
  endedAt: number | null
  /** ms from the run's first item to the terminating bot (null if unanswered) */
  latencyMs: number | null
  /** humanMessages in the run beyond the first (they don't anchor a turn) */
  supersededHumans: number
  answered: boolean
}

/**
 * Turn-windowing over a chat's items ordered by created_at ASC, per design
 * Decision 5. A turn is a maximal run of non-botMessage items:
 *  - terminated by a botMessage → answered (latency = bot − first item).
 *  - not terminated (thread ends with no bot) → unanswered.
 * A second humanMessage inside a run does NOT close it — it is superseded,
 * because the processLoop answers the combined context. Same-timestamp items
 * are grouped into one run to tolerate ordering ambiguity.
 *
 * Pure function over a single chat's ordered items — tested in isolation.
 */
export function analyzeTurns(items: ILatencyItem[]): ITurn[] {
  const turns: ITurn[] = []
  let start: ILatencyItem | null = null
  let superseded = 0

  for (const item of items) {
    if (item.type === 'botMessage') {
      if (start) {
        turns.push({
          chatId: start.chatId,
          startedAt: start.createdAt,
          endedAt: item.createdAt,
          latencyMs: item.createdAt - start.createdAt,
          supersededHumans: superseded,
          answered: true,
        })
        start = null
        superseded = 0
      }
      // a botMessage with no open run: orphan reply, ignore
      continue
    }

    // humanMessage or functionCall
    if (!start) {
      start = item
      superseded = 0
    } else if (item.type === 'humanMessage') {
      // extra human in the open run — superseded, run continues
      superseded++
    }
    // functionCall within an open run: belongs to the current turn, no action
  }

  if (start) {
    turns.push({
      chatId: start.chatId,
      startedAt: start.createdAt,
      endedAt: null,
      latencyMs: null,
      supersededHumans: superseded,
      answered: false,
    })
  }

  return turns
}

export interface ITurnAggregate {
  /** answered turns only */
  latenciesMs: number[]
  unanswered: number
  total: number
}

export function aggregateTurns(turns: ITurn[]): ITurnAggregate {
  const latenciesMs = turns.filter((t) => t.answered).map((t) => t.latencyMs!)
  const unanswered = turns.filter((t) => !t.answered).length
  return { latenciesMs, unanswered, total: turns.length }
}

export function percentile(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null
  const idx = Math.min(sortedAsc.length - 1, Math.ceil((p / 100) * sortedAsc.length) - 1)
  return sortedAsc[Math.max(0, idx)]
}
