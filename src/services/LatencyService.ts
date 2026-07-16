import { injectable } from '@wabot-dev/framework'
import { LatencyRepository } from '../repos/LatencyRepository'
import { aggregateTurns, analyzeTurns, percentile, type ITurn } from './turnAnalyzer'

const DAY_MS = 86_400_000

export interface ILatencyReport {
  windowDays: number
  generatedAt: number
  /** answered-turn latencies, ms */
  p50Ms: number | null
  p95Ms: number | null
  answeredTurns: number
  unansweredTurns: number
  totalTurns: number
  /** simple histogram buckets in ms: 0–500, 500–1k, 1k–2k, 2k–5k, 5k–10k, 10k+ */
  histogram: { label: string; count: number }[]
}

/**
 * Builds the response-latency report over a window. Fetches chat_item rows
 * (type + created_at only), groups by chat, runs the turn analyzer per chat,
 * then aggregates across all chats. Fault-tolerant: an empty/missing table
 * yields a zero report.
 */
@injectable()
export class LatencyService {
  constructor(private repo: LatencyRepository) {}

  async report(windowDays = 7): Promise<ILatencyReport> {
    const since = new Date(Date.now() - windowDays * DAY_MS)
    const items = await this.repo.itemsSince(since)

    const byChat = new Map<string, typeof items>()
    for (const it of items) {
      const arr = byChat.get(it.chatId)
      if (arr) arr.push(it)
      else byChat.set(it.chatId, [it])
    }

    const allTurns: ITurn[] = []
    for (const [, chatItems] of byChat) {
      allTurns.push(...analyzeTurns(chatItems))
    }

    const agg = aggregateTurns(allTurns)
    const sorted = [...agg.latenciesMs].sort((a, b) => a - b)
    return {
      windowDays,
      generatedAt: Date.now(),
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      answeredTurns: sorted.length,
      unansweredTurns: agg.unanswered,
      totalTurns: agg.total,
      histogram: buildHistogram(sorted),
    }
  }

  /** Unanswered-turn count over the last 7 days, for the overview KPI. */
  async unansweredCount(): Promise<number> {
    return (await this.report(7)).unansweredTurns
  }
}

const BUCKETS: Array<{ label: string; max: number }> = [
  { label: '0–500ms', max: 500 },
  { label: '500ms–1s', max: 1_000 },
  { label: '1–2s', max: 2_000 },
  { label: '2–5s', max: 5_000 },
  { label: '5–10s', max: 10_000 },
  { label: '10s+', max: Infinity },
]

function buildHistogram(sortedAsc: number[]): { label: string; count: number }[] {
  const out = BUCKETS.map((b) => ({ label: b.label, count: 0, max: b.max }))
  for (const ms of sortedAsc) {
    for (const b of out) {
      if (ms <= b.max) {
        b.count++
        break
      }
    }
  }
  return out.map(({ label, count }) => ({ label, count }))
}
