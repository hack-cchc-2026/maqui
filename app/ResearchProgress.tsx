import { Check, CircleAlert, FileText, ScanSearch, Search, ShieldCheck } from 'lucide-react'
import css from './ResearchProgress.module.css'

function EventRow({ line }: { line: string }) {
  const [title, ...detail] = line.split(' · ')
  const count = detail.length === 1 && /^\d+$/.test(detail[0])
  const warning = /^(Conexión interrumpida|Discrepancia|No se pudo|Validación|Falta |Se conservan)/.test(
    title,
  )
  const Icon = warning
    ? CircleAlert
    : /pág\. \d+/.test(line)
      ? FileText
      : /^(Búsqueda|Consulta)/.test(title)
        ? Search
        : /^(Segunda lectura|Referencias validadas)/.test(title)
          ? ShieldCheck
          : /verificados|consultad[oa]s|contrastadas|revisado|confirmada/.test(title)
            ? Check
            : ScanSearch
  return (
    <li className={warning ? css.warning : undefined}>
      <span className={css.mark}>
        <Icon aria-hidden />
      </span>
      <div>
        {title}
        {count ? (
          <span className={css.count}>{detail[0]}</span>
        ) : (
          detail.length > 0 && <small>{detail.join(' · ')}</small>
        )}
      </div>
    </li>
  )
}

export default function ResearchProgress({ activity }: { activity: string[] }) {
  const earlier = activity.slice(0, -4).reverse()
  return (
    <div className={css.panel}>
      <h2>
        <ScanSearch aria-hidden />
        Investigando
      </h2>
      <progress className={css.track} aria-label="Investigación en curso" />
      <span className="sr-only" role="status">
        {activity.at(-1) || 'Consultando antecedentes de la obra'}
      </span>
      {activity.length === 0 ? (
        <p>Consultando antecedentes de la obra…</p>
      ) : (
        <>
          <ol className={css.events} aria-label="Actividad reciente">
            {activity
              .slice(-4)
              .reverse()
              .map((line, i) => (
                <EventRow key={activity.length - 1 - i} line={line} />
              ))}
          </ol>
          {earlier.length > 0 && (
            <details>
              <summary>Actividad anterior ({earlier.length})</summary>
              <ol className={css.events}>
                {earlier.map((line, i) => (
                  <EventRow key={earlier.length - 1 - i} line={line} />
                ))}
              </ol>
            </details>
          )}
        </>
      )}
    </div>
  )
}
