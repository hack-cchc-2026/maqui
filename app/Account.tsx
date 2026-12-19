import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, LoaderCircle, LogOut, Plus, RefreshCw, UsersRound } from 'lucide-react'
import { roles, type Workspace } from '@/lib/types'
import { Avatar } from './common'
import Building from './Building'
import styles from './SiteSetup.module.css'

type Fields = Record<string, FormDataEntryValue>

export function Access({
  children,
  resume,
  email,
  canCreate,
  enter,
  register,
  create,
  refresh,
  logout,
}: {
  children: ReactNode
  resume?: string
  email?: string
  canCreate?: boolean
  enter: (data: Fields) => Promise<void>
  register: (data: Fields) => Promise<void>
  create: (data: Fields) => Promise<void>
  refresh: () => Promise<boolean>
  logout: () => Promise<void>
}) {
  const [signup, setSignup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const waiting = !!email && !canCreate
  const title = email ? 'Crear obra' : signup ? 'Crear cuenta' : 'Iniciar sesión'

  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await task()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (waiting) return
    const data = Object.fromEntries(new FormData(e.currentTarget))
    void run(async () => {
      if (email) return create(data)
      if (!signup) return enter(data)
      await register(data)
      setSignup(false)
      setMessage(
        'Revisa tu correo y confirma tu dirección antes de iniciar sesión. Si ya tienes una cuenta, inicia sesión con tu contraseña.',
      )
    })
  }

  return (
    <main className={styles.screen}>
      <div className={styles.panel}>
        <div className={styles.cover}>
          {children}
          <Building />
        </div>
        <form className={styles.form} onSubmit={submit} aria-busy={busy}>
          {email ? (
            <div>
              <h1>{waiting ? 'Acceso pendiente' : 'Crear una obra nueva'}</h1>
              {waiting ? (
                <p>
                  Pide al administrador de la obra que autorice el acceso de <strong>{email}</strong>. Cuando
                  te confirme el alta, pulsa Actualizar.
                </p>
              ) : (
                <p>
                  Has iniciado sesión como <strong>{email}</strong>. Crea tu primera obra para agregar al
                  equipo.
                </p>
              )}
              <div className="actions">
                <button
                  type="button"
                  disabled={busy}
                  className="secondary"
                  onClick={() =>
                    run(async () => {
                      if (!(await refresh())) setMessage('Todavía no tienes obras asignadas.')
                    })
                  }
                >
                  <RefreshCw /> Actualizar
                </button>
                <button type="button" disabled={busy} className="link" onClick={() => run(logout)}>
                  <LogOut /> Cerrar sesión
                </button>
              </div>
            </div>
          ) : resume !== undefined ? (
            <div>
              <h1>Tu sesión venció</h1>
              <p>
                Vuelve a iniciar sesión con la misma cuenta para retomar tu trabajo. Repite la última acción
                al volver.
              </p>
            </div>
          ) : (
            <div className={styles.tabs}>
              {[false, true].map((value) => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={signup === value}
                  disabled={busy}
                  onClick={() => {
                    setSignup(value)
                    setError('')
                    setMessage('')
                  }}
                >
                  {value ? 'Crear cuenta' : 'Iniciar sesión'}
                </button>
              ))}
            </div>
          )}
          {message && (
            <div role="status" className="notice">
              {message}
            </div>
          )}
          {email ? (
            canCreate && <SiteName />
          ) : (
            <>
              {signup && (
                <>
                  <p>
                    La primera persona que inicie sesión con su correo verificado será administradora. Para
                    unirte a su equipo, regístrate con el correo que haya autorizado.
                  </p>
                  <label className="field">
                    Nombre y apellido
                    <input required name="name" autoComplete="name" maxLength={80} />
                  </label>
                </>
              )}
              <label className="field">
                Correo electrónico
                <input
                  name="email"
                  type="email"
                  autoComplete="username"
                  defaultValue={resume}
                  readOnly={!!resume}
                  required
                />
              </label>
              <label className="field">
                Contraseña
                <input
                  key={title}
                  type="password"
                  name="password"
                  minLength={signup ? 10 : undefined}
                  autoComplete={signup ? 'new-password' : 'current-password'}
                  required
                />
                {signup && <small>Usa al menos 10 caracteres.</small>}
              </label>
            </>
          )}
          {error && (
            <div role="alert" className="notice warning">
              {error}
            </div>
          )}
          {!waiting && (
            <button disabled={busy} className="primary">
              {title} {busy ? <LoaderCircle className="spin" /> : <ArrowRight />}
            </button>
          )}
        </form>
      </div>
    </main>
  )
}

export function SiteName() {
  return (
    <label className="field">
      Nombre de la obra
      <input
        name="name"
        autoComplete="off"
        required
        maxLength={120}
        placeholder="Escribe el nombre del proyecto"
      />
    </label>
  )
}

const options = (['field', 'office'] as const).map((value) => (
  <option key={value} value={value}>
    {roles[value]}
  </option>
))

export function Team({
  w,
  busy,
  assign,
  change,
  cancel,
}: {
  w: Workspace
  busy: boolean
  assign: (form: HTMLFormElement) => void
  change: (id: string, role: string, canUpload: boolean) => void
  cancel: (email: string) => void
}) {
  const [allowUpload, setAllowUpload] = useState(false)
  return (
    <section>
      <h3>
        <UsersRound /> Equipo de {w.site.name}
      </h3>
      <p>
        Puedes agregar a alguien antes de que se registre. El acceso se activará cuando inicie sesión con ese
        correo verificado. Avísale directamente, ya que el sistema no envía invitaciones por correo.
      </p>
      <form
        className={styles.assign}
        onReset={() => setAllowUpload(false)}
        onSubmit={(e) => {
          e.preventDefault()
          assign(e.currentTarget)
        }}
      >
        <label className="field">
          Correo electrónico
          <input name="email" type="email" required autoComplete="off" disabled={busy} />
        </label>
        <label className="field">
          Cargo
          <select name="role" disabled={busy} onChange={(e) => setAllowUpload(e.target.value === 'office')}>
            {options}
          </select>
        </label>
        <label className={styles.upload}>
          <input
            type="checkbox"
            name="canUpload"
            disabled={busy}
            checked={allowUpload}
            onChange={(e) => setAllowUpload(e.target.checked)}
          />
          Subir documentación
        </label>
        <button className="primary" disabled={busy}>
          <Plus /> Agregar miembro
        </button>
      </form>
      {!!w.pending?.length && (
        <>
          <h3>Invitaciones pendientes ({w.pending.length})</h3>
          {w.pending.map(({ email, role, canUpload }) => (
            <div key={email} className={styles.pending}>
              <div>
                <b>{email}</b>
                <small>
                  {roles[role]} · {canUpload ? 'Puede subir documentación' : 'Sin permiso de subida'}
                </small>
              </div>
              <button
                type="button"
                className="link"
                disabled={busy}
                aria-label={'Cancelar invitación de ' + email}
                onClick={() => {
                  if (window.confirm('¿Cancelar la invitación de ' + email + '?')) cancel(email)
                }}
              >
                Cancelar
              </button>
            </div>
          ))}
        </>
      )}
      <h3>Miembros ({w.members.length})</h3>
      {w.members.map((member) => {
        const canUpload = member.canUpload ?? member.role !== 'field'
        return (
          <div className={styles.member} key={member.id}>
            <Avatar user={member} />
            <div>
              <b>{member.name}</b>
              <small>{member.email}</small>
            </div>
            {member.role === 'admin' || member.id === w.user.id ? (
              <small>
                {roles[member.role]}
                {member.id === w.user.id && ' · Tú'}
              </small>
            ) : (
              <div>
                <select
                  aria-label={'Cargo de ' + member.name}
                  disabled={busy}
                  value={member.role}
                  onChange={(e) => {
                    const role = e.target.value
                    if (
                      role !== 'inactive' ||
                      window.confirm('¿Quitar el acceso de ' + member.name + ' a esta obra?')
                    )
                      change(member.id, role, canUpload)
                  }}
                >
                  {options}
                  <option value="inactive">Quitar acceso</option>
                </select>
                <label className={styles.upload}>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={canUpload}
                    aria-label={'Subir documentación · ' + member.name}
                    onChange={(e) => change(member.id, member.role, e.target.checked)}
                  />
                  Subir documentación
                </label>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}
