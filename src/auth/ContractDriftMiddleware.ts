import type { DependencyContainer } from '@wabot-dev/framework'
import { injectable } from '@wabot-dev/framework'
import type { IMiddleware } from '@wabot-dev/framework'
import type { Request, Response } from 'express'
import { ContractValidator } from '../repos/ContractValidator'

/**
 * Runs the JSONB contract-drift check once, lazily, on the first authenticated
 * request — in BOTH dev and the prod bundle. There is no post-run lifecycle
 * hook in the framework's runner, and the generated prod entry calls run()
 * itself, so a boot-time call in _run_.ts never fires in production. Tying the
 * check to the first request guarantees the Pool is up and works uniformly.
 *
 * The validator logs its own loud warnings; failures here are non-fatal (a
 * drifted field degrades one metric, not the whole product). Wired AFTER
 * MonitorAuthMiddleware so the validation cost only happens for authorised
 * callers, never for unauthenticated probes. The module-level flag makes the
 * "once" guarantee independent of how the middleware is resolved by DI.
 */
@injectable()
export class ContractDriftMiddleware implements IMiddleware {
  async handle(_req: Request, _res: Response, container: DependencyContainer): Promise<void> {
    if (driftChecked) return
    driftChecked = true
    try {
      await container.resolve(ContractValidator).validate()
    } catch {
      // non-fatal by design
    }
  }
}

let driftChecked = false
