import { Pool } from 'pg'
import { Logger, singleton } from '@wabot-dev/framework'
import { EXPECTED_SHAPES, type IFieldExpectation, type JsonKind } from './expectedShapes'

export type FindingKind = 'table-missing' | 'field-drift'

export interface IValidationFinding {
  kind: FindingKind
  table: string
  field?: string
  expected?: string
  observed?: string
  message: string
}

/**
 * Boot-time contract validator. Reads up to one row per framework table and
 * asserts the JSONB shapes the monitor's SQL depends on. Drift is surfaced as
 * loud, specific warnings; validation is non-fatal (a drifted field degrades
 * one metric, not the whole product).
 */
@singleton()
export class ContractValidator {
  private logger = new Logger('wabot:monitor:contract')

  constructor(private pool: Pool) {}

  async validate(): Promise<IValidationFinding[]> {
    const findings: IValidationFinding[] = []
    for (const expectation of EXPECTED_SHAPES) {
      const row = await this.sampleRow(expectation.table)
      if (row === 'missing') {
        findings.push(this.tableMissing(expectation.table))
        continue
      }
      if (row === null) continue // empty table: nothing to check
      for (const field of expectation.fields) {
        const f = this.checkField(expectation.table, row, field)
        if (f) findings.push(f)
      }
    }
    for (const f of findings) this.logger.warn(f.message)
    return findings
  }

  private async sampleRow(table: string): Promise<any | null | 'missing'> {
    try {
      const { rows } = await this.pool.query(`SELECT data FROM ${table} LIMIT 1`)
      return rows[0]?.data ?? null
    } catch {
      return 'missing'
    }
  }

  private checkField(table: string, data: any, field: IFieldExpectation): IValidationFinding | null {
    if (field.requires && readPath(data, field.requires) === undefined) return null
    const observed = readPath(data, field.path)
    if (observed === undefined) {
      if (field.optional) return null
      return this.drift(table, field, 'absent')
    }
    if (!matchesKind(observed, field.kind)) {
      return this.drift(table, field, describeKind(observed))
    }
    if (field.allowedValues && !field.allowedValues.includes(observed)) {
      return this.drift(table, field, JSON.stringify(observed), `one of ${field.allowedValues.join(', ')}`)
    }
    return null
  }

  private drift(
    table: string,
    field: IFieldExpectation,
    observed: string,
    expected?: string,
  ): IValidationFinding {
    const exp = expected ?? `${field.kind}${field.allowedValues ? ` (${field.allowedValues.join('|')})` : ''}`
    return {
      kind: 'field-drift',
      table,
      field: field.path,
      expected: exp,
      observed,
      message: `contract drift: ${table} data.${field.path} expected ${exp} but got ${observed}`,
    }
  }

  private tableMissing(table: string): IValidationFinding {
    return {
      kind: 'table-missing',
      table,
      message: `table missing: ${table}`,
    }
  }
}

function readPath(data: any, path: string): any {
  if (data == null) return undefined
  if (path === '') return data
  return path.split('.').reduce<any>((acc, key) => (acc == null ? undefined : acc[key]), data)
}

function matchesKind(value: any, kind: JsonKind): boolean {
  if (kind === 'array') return Array.isArray(value)
  if (kind === 'object') return typeof value === 'object' && !Array.isArray(value)
  return typeof value === kind
}

function describeKind(value: any): string {
  if (Array.isArray(value)) return 'array'
  if (value === null) return 'null'
  return typeof value
}
