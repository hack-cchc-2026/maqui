import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, ChevronDown, HardDrive, LoaderCircle, UsersRound } from 'lucide-react'
import { roles, type Role } from '@/lib/types'
import Building from './Building'
import styles from './SiteSetup.module.css'

export type Setup = { needsSite: true; mode: 'demo'; ai: 'demo' | 'openai'; model: string }
type SiteForm = { name: string; names: Record<Role, string> }

export function SiteSetup({
  children,
  setup,
  create,
}: {
  children: ReactNode
  setup: Setup
  create: (data: SiteForm) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    const form = new FormData(e.currentTarget)
    const read = (key: string) => String(form.get(key) ?? '').trim()
    if (!read('name')) {
      setError('Escribe el nombre de la obra.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await create({
        name: read('name'),
        names: { field: read('field'), office: read('office'), admin: read('admin') },
      })
    } catch (e) {
      setError((e as Error).message)
      setConflict((e as { status?: number }).status === 409)
      setSaving(false)
    }
  }
  return (
    <main className={styles.screen}>
      <div className={styles.panel}>
        <div className={styles.cover}>
          {children}
          <Building />
        </div>
        <form onSubmit={submit} className={styles.form} aria-busy={saving}>
          <div>
            <h1>Crea tu primera obra</h1>
            <p>
              Después podrás cargar planos, especificaciones y otros documentos para investigar tus consultas.
            </p>
          </div>
          <label className="field">
            Nombre de la obra
            <input
              name="name"
              autoComplete="off"
              placeholder="Escribe el nombre del proyecto"
              maxLength={120}
              required
            />
          </label>
          <details className={styles.team}>
            <summary>
              <UsersRound />
              Nombres del equipo
              <small>Opcional</small>
              <ChevronDown />
            </summary>
            <small>Los nombres aparecerán en las firmas. Si los dejas en blanco, se usará el cargo.</small>
            {(['office', 'field', 'admin'] as const).map((role) => (
              <label className="field" key={role}>
                {roles[role]}
                <input name={role} autoComplete="off" maxLength={80} placeholder="Nombre y apellido" />
              </label>
            ))}
          </details>
          {error && (
            <div className="notice warning" role="alert">
              {error}
              {conflict && (
                <button type="button" className="link" onClick={() => location.reload()}>
                  Abrir obra
                </button>
              )}
            </div>
          )}
          <button className="primary" disabled={saving || conflict}>
            {saving ? (
              <>
                Creando obra… <LoaderCircle className="spin" />
              </>
            ) : (
              <>
                Crear obra <ArrowRight />
              </>
            )}
          </button>
          <div className={styles.info}>
            <HardDrive />
            <small>
              Los archivos se guardan en este equipo.{' '}
              {setup.ai === 'openai'
                ? 'Al investigar, Luna recibe el texto y las páginas que consulta. Usa solo documentos autorizados.'
                : 'Sin conexión a IA. Puedes consultar los PDF y redactar RDI manualmente.'}
            </small>
          </div>
        </form>
      </div>
    </main>
  )
}
