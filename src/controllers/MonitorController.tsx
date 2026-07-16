import { uiController, view } from '@wabot-dev/framework/ui'
import { MonitorAuthMiddleware } from '../auth/MonitorAuthMiddleware'
import { ContractDriftMiddleware } from '../auth/ContractDriftMiddleware'
import { MonitorConfig } from '../config/MonitorConfig'
import { MonitorStatsRepository } from '../repos/MonitorStatsRepository'
import { MonitorStatsService } from '../services/MonitorStatsService'
import { LatencyService } from '../services/LatencyService'
import { ListErrorsQuery, ListJobsQuery, ListMessagesQuery } from './QueryDto'
import { limitOf, pageOf } from '../ui/format'
import { ErrorsPage, HubPage, JobsPage, MessagesPage } from '../ui/pages'

/**
 * Operational monitor at `/monitor`: the Overview hub plus drill-down list
 * views for errors, jobs and messages. SSR, no client JS; auth via
 * MonitorAuthMiddleware. Shares the `/monitor` base path with ChatBrowserController
 * and LatencyController (disjoint sub-paths).
 */
@uiController({
  path: '/monitor',
  middlewares: [MonitorAuthMiddleware, ContractDriftMiddleware],
  head: { preconnect: ['https://design.wabot.dev'] },
})
export class MonitorController {
  constructor(
    private stats: MonitorStatsService,
    private repo: MonitorStatsRepository,
    private latency: LatencyService,
    private config: MonitorConfig,
  ) {}

  @view({ title: 'Wabot Monitor' })
  async hub() {
    const [stats, unansweredTurns] = await Promise.all([
      this.stats.getDashboard(),
      this.latency.unansweredCount(),
    ])
    return <HubPage stats={stats} unansweredTurns={unansweredTurns} />
  }

  @view({ path: 'errors', title: 'Errores · Monitor' })
  async errors(input: ListErrorsQuery) {
    const page = pageOf(input.page)
    const pageSize = limitOf(input.limit, this.config.pageSize, this.config.maxPageSize)
    const [rows, total] = await Promise.all([
      this.repo.listErrors(pageSize, (page - 1) * pageSize),
      this.repo.countErrors(),
    ])
    return <ErrorsPage rows={rows} total={total} page={page} pageSize={pageSize} query={input} />
  }

  @view({ path: 'jobs', title: 'Jobs · Monitor' })
  async jobs(input: ListJobsQuery) {
    const page = pageOf(input.page)
    const pageSize = limitOf(input.limit, this.config.pageSize, this.config.maxPageSize)
    const [rows, total] = await Promise.all([
      this.repo.listJobs(input.state, pageSize, (page - 1) * pageSize),
      this.repo.countJobs(input.state),
    ])
    return <JobsPage rows={rows} total={total} page={page} pageSize={pageSize} query={input} />
  }

  @view({ path: 'messages', title: 'Mensajes · Monitor' })
  async messages(input: ListMessagesQuery) {
    const page = pageOf(input.page)
    const pageSize = limitOf(input.limit, this.config.pageSize, this.config.maxPageSize)
    const [rows, total] = await Promise.all([
      this.repo.listMessages(input.type, pageSize, (page - 1) * pageSize),
      this.repo.countMessages(input.type),
    ])
    return <MessagesPage rows={rows} total={total} page={page} pageSize={pageSize} query={input} />
  }
}
