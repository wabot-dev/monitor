import { uiController, view } from '@wabot-dev/framework/ui'
import { MonitorAuthMiddleware } from '../auth/MonitorAuthMiddleware'
import { ContractDriftMiddleware } from '../auth/ContractDriftMiddleware'
import { LatencyService } from '../services/LatencyService'
import { ListLatencyQuery } from './QueryDto'
import { LatencyPage } from '../ui/latency'
import { clamp } from '../ui/format'

/**
 * Response-latency view under `/monitor/latency`. Renders turn-based p50/p95
 * and the unanswered-turn count over a selectable window. SSR, no client JS.
 */
@uiController({
  path: '/monitor',
  middlewares: [MonitorAuthMiddleware, ContractDriftMiddleware],
  head: { preconnect: ['https://design.wabot.dev'] },
})
export class LatencyController {
  constructor(private latency: LatencyService) {}

  @view({ path: 'latency', title: 'Latencia · Monitor' })
  async index(input: ListLatencyQuery) {
    const days = clamp(Number(input.days) || 7, 1, 90)
    const report = await this.latency.report(days)
    return <LatencyPage report={report} query={input} />
  }
}
