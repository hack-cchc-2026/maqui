import type { User } from '@supabase/supabase-js'
import type { Account } from '../lib/types'
import { accounts, hash, localTransaction, scoped, type Query, type Session } from './db'
import { allowed, ensure, type Command } from './input'

export async function identify(
  user: User,
  token: string,
  login?: { sealed: string; expires: number },
): Promise<Session> {
  allowed(accounts())
  ensure(user.email_confirmed_at && user.email && !user.is_anonymous, 'Confirma tu correo para entrar.', 401)
  const email = user.email.toLowerCase()
  const raw = user.user_metadata?.full_name
  const name = (typeof raw === 'string' && raw.replace(/\p{C}/gu, '').trim().slice(0, 80)) || email
  return localTransaction(async (q) => {
    if (login) {
      await q('delete from rdif.sessions where expires_at <= now()')
      await q(
        `insert into rdif.accounts(id,email,name) values($1,$2,$3)
        on conflict(id) do update set email=excluded.email`,
        [user.id, email, name],
      )
      await q(
        `insert into rdif.sessions(digest,account_id,expires_at,sealed) values($1,$2,to_timestamp($3),$4)`,
        [hash(token), user.id, login.expires, login.sealed],
      )
    }
    const [account] = await q<Account>(
      `select a.* from rdif.accounts a join rdif.sessions s on s.account_id=a.id
      where a.id=$1 and a.email=$2 and s.digest=$3 and s.expires_at>now()`,
      [user.id, email, hash(token)],
    )
    ensure(account, 'Vuelve a iniciar sesión.', 401)
    if (login) {
      await q('insert into rdif.installation(owner_id) values($1) on conflict do nothing', [account.id])
      // Solo un ingreso verificado puede consumir las altas pendientes por correo.
      const invitations = await q<{ site_id: string; role: string; can_upload: boolean; invited_by: string }>(
        'delete from rdif.pending_members where email=$1 returning *',
        [email],
      )
      for (const invite of invitations) {
        const admins = await q(
          "select 1 from rdif.members where site_id=$1 and id=$2 and active and role='admin'",
          [invite.site_id, invite.invited_by],
        )
        if (admins.length)
          await assign(q, invite.site_id, invite.invited_by, account, invite.role, invite.can_upload)
      }
    }
    account.canCreate =
      (await q('select 1 from rdif.installation where owner_id=$1', [account.id])).length > 0
    return { userId: user.id, account }
  })
}

export async function selectSite(actor: Session) {
  allowed(accounts() && actor.account)
  const sites = await localTransaction((q) =>
    q<{ id: string }>('select site_id as id from rdif.members where id=$1 and active order by site_id', [
      actor.userId,
    ]),
  )
  return sites.find((s) => s.id === actor.siteId)?.id ?? sites[0]?.id
}

async function assign(
  q: Query,
  site: string,
  actor: string,
  member: Account,
  role: string,
  canUpload: boolean,
) {
  if (role === 'inactive') {
    await q('update rdif.members set active=false,can_upload=false where site_id=$1 and id=$2', [
      site,
      member.id,
    ])
  } else {
    await q(
      `insert into rdif.members(site_id,id,name,role,can_upload) values($1,$2,$3,$4,$5)
      on conflict(site_id,id) do update set role=excluded.role,can_upload=excluded.can_upload,active=true`,
      [site, member.id, member.name, role, canUpload],
    )
  }
  await q(
    'insert into rdif.membership_log(site_id,actor_id,member_id,assignment,can_upload) values($1,$2,$3,$4,$5)',
    [site, actor, member.id, role, role !== 'inactive' && canUpload],
  )
}

export async function newSite(actor: Session, name: string) {
  const creator = actor.account
  allowed(accounts() && creator)
  const id = crypto.randomUUID()
  await localTransaction(async (q) => {
    allowed((await q('select 1 from rdif.installation where owner_id=$1', [creator.id])).length)
    await q('insert into rdif.sites(id,name) values($1,$2)', [id, name])
    await assign(q, id, creator.id, creator, 'admin', true)
  })
  actor.siteId = id
}

export async function manage(
  actor: Session,
  input: Extract<Command, { action: 'assignMember' | 'changeMember' | 'cancelMember' }>,
) {
  allowed(accounts() && actor.account && actor.userId === input.userId && actor.siteId === input.siteId)
  await scoped(actor, true, async ({ q, user, site, members }) => {
    allowed(user.role === 'admin')
    if (input.action === 'cancelMember') {
      await q('delete from rdif.pending_members where site_id=$1 and email=$2', [
        site.id,
        input.email.toLowerCase(),
      ])
      return
    }
    const byEmail = input.action === 'assignMember'
    const [member] = await q<Account>(
      byEmail ? 'select * from rdif.accounts where email=$1' : 'select * from rdif.accounts where id=$1',
      [byEmail ? input.email.toLowerCase() : input.id],
    )
    if (!member && byEmail) {
      const added = await q(
        'insert into rdif.pending_members(site_id,email,role,can_upload,invited_by) values($1,$2,$3,$4,$5) on conflict do nothing returning email',
        [site.id, input.email.toLowerCase(), input.role, input.canUpload ?? input.role === 'office', user.id],
      )
      ensure(added.length, 'Ese correo ya tiene un acceso pendiente en la obra.')
      return
    }
    allowed(member && user.id !== member.id)
    const current = members.find((m) => m.id === member.id)
    if (byEmail) ensure(!current, 'La persona ya pertenece a la obra. Cambia su cargo en el listado.')
    else allowed(current && current.role !== 'admin')
    await assign(
      q,
      site.id,
      user.id,
      member,
      input.role,
      input.canUpload ?? current?.canUpload ?? input.role === 'office',
    )
  })
}
