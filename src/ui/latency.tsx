import type { ILatencyReport } from '../services/LatencyService'
import type { ListLatencyQuery } from '../controllers/QueryDto'
import { BarList, MonitorShell, Section } from './components'
import { fmt, queryRecord } from './format'
import { hrefWith } from './components'

function fmtMs(ms: number | null): string {
  if (ms == null) return '—'
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`
  return `${Math.round(ms)}ms`
}

export function LatencyPage(props: { report: ILatencyReport; query: ListLatencyQuery }) {
  const { report, query } = props
  const q = queryRecord(query as unknown as Record<string, unknown>)
  const insufficient = report.answeredTurns < 2
  const windows = [1, 7, 14, 30]
  return (
    <MonitorShell active="latency">
      <div class="topbar">
        <h2>Latencia de respuesta</h2>
        <span class="meta">últimos {report.windowDays} días · {fmt(report.totalTurns)} turnos</span>
      </div>
      <form class="filters" method="get" action="/monitor/latency">
        <label>
          Ventana
          <select name="days">
            {windows.map((d) => (
              <option value={d} selected={String(report.windowDays) === String(d)}>
                {d} días
              </option>
            ))}
          </select>
        </label>
        <button class="btn">Aplicar</button>
      </form>
      {insufficient ? (
        <p class="empty">Datos insuficientes (menos de 2 turnos respondidos en la ventana).</p>
      ) : (
        <>
          <div class="kpis">
            <div class="card kpi">
              <div class="kpi-value">{fmtMs(report.p50Ms)}</div>
              <div class="card-label">p50</div>
            </div>
            <div class="card kpi">
              <div class="kpi-value">{fmtMs(report.p95Ms)}</div>
              <div class="card-label">p95</div>
            </div>
            <div class="card kpi">
              <div class="kpi-value">{fmt(report.answeredTurns)}</div>
              <div class="card-label">turnos respondidos</div>
            </div>
            <div class="card kpi">
              <div class="kpi-value">{fmt(report.unansweredTurns)}</div>
              <div class="card-label">turnos sin respuesta</div>
            </div>
          </div>
          <Section title="Distribución de latencia">
            <BarList items={report.histogram.map((h) => ({ name: h.label, count: h.count }))} />
          </Section>
        </>
      )}
      <p class="empty">
        <a href={hrefWith('/monitor/latency', q, {})}>refresh</a>
      </p>
    </MonitorShell>
  )
}
