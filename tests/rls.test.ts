import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

// Esto comprueba las reglas SQL, no la infraestructura real de Auth o Storage.
test('RLS de Supabase en PostgreSQL embebido con esquema simulado de Storage', async () => {
  const [db, core, security, templates, sessions] = await Promise.all([
    PGlite.create(),
    readFile('migrations/001_core.sql', 'utf8'),
    readFile('migrations/002_supabase.sql', 'utf8'),
    readFile('migrations/004_templates.sql', 'utf8'),
    readFile('migrations/006_renewable_sessions.sql', 'utf8'),
  ])
  try {
    await db.exec(`
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select current_setting('request.jwt.sub')::uuid
      $$;
      create schema storage;
      create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant select,insert on storage.objects to authenticated;`)
    await db.exec(core)
    await db.exec(security)
    await db.exec(templates)
    await db.exec(sessions)
    await db.exec(`
      insert into rdif.sites(id,name) values('robles','Los Robles'),('sur','Parque Sur');
      insert into rdif.members(site_id,id,name,role)
       values ('robles','00000000-0000-0000-0000-000000000001','A','field'),
              ('sur','00000000-0000-0000-0000-000000000002','B','office');
      insert into storage.objects values ('rdif-private','robles/documents/a.pdf'), ('rdif-private','sur/documents/b.pdf');
      set role rdif_app;`)
    assert.equal((await db.query('select * from rdif.sites')).rows.length, 0)
    await db.exec(
      "set rdif.session_digest='a'; insert into rdif.sessions values ('a','u',now(),'x'); set rdif.session_digest='b'",
    )
    assert.equal((await db.query('select * from rdif.sessions')).rows.length, 0)
    assert.equal((await db.query('delete from rdif.sessions returning digest')).rows.length, 0)
    await assert.rejects(() => db.exec("insert into rdif.sessions values ('c','u',now(),'x')"), /security/)
    await db.exec("set rdif.session_digest='a'")
    assert.equal((await db.query('select sealed from rdif.sessions for update')).rows.length, 1)
    await db.exec("update rdif.sessions set sealed='y',expires_at=now()")
    assert.equal(
      (await db.query<{ sealed: string }>('delete from rdif.sessions returning sealed')).rows[0].sealed,
      'y',
    )
    await db.exec("set rdif.user_id='00000000-0000-0000-0000-000000000001'")
    assert.deepEqual((await db.query('select id from rdif.sites for update')).rows, [{ id: 'robles' }])
    await assert.rejects(() => db.exec("insert into rdif.documents values ('sur','S-101')"), /security/)
    await assert.rejects(
      () =>
        db.exec(
          "insert into rdif.templates(site_id,updated_by) values('robles',current_setting('rdif.user_id'))",
        ),
      /security/,
    )
    await assert.rejects(() => db.exec("update rdif.members set role='admin'"), /permission/)
    await db.exec(
      "reset role;set role authenticated;set request.jwt.sub='00000000-0000-0000-0000-000000000001'",
    )
    assert.deepEqual((await db.query('select name from storage.objects')).rows, [
      { name: 'robles/documents/a.pdf' },
    ])
    await assert.rejects(
      () => db.exec("insert into storage.objects values('rdif-private','robles/documents/x.pdf')"),
      /security/,
    )
    await assert.rejects(() => db.exec('select * from rdif.sites'), /permission/)
    await db.exec("set request.jwt.sub='00000000-0000-0000-0000-000000000002'")
    await db.exec("insert into storage.objects values('rdif-private','sur/documents/new.pdf')")
    await assert.rejects(
      () => db.exec("insert into storage.objects values('rdif-private','sur/emissions/x.pdf')"),
      /security/,
    )
    await assert.rejects(
      () => db.exec("insert into storage.objects values('rdif-private','robles/documents/x.pdf')"),
      /security/,
    )
  } finally {
    await db.close()
  }
})
