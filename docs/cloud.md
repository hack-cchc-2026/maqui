# Supabase Cloud · piloto aislado

El servidor usa el mismo circuito de aprobación para ambos motores de PostgreSQL. La sesión real usa [Supabase Auth](https://supabase.com/docs/reference/javascript/auth-getuser) y archivos de [Storage privado](https://supabase.com/docs/guides/storage/security/access-control). La prueba local de las [políticas RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) emula el esquema de Storage en PGlite. Falta comprobar la integración remota con un proyecto y tres cuentas de ensayo autorizados.

## Alta reproducible

1. Usar un proyecto de prueba nuevo y exclusivo con URL estándar de Supabase. Confirmar que no hay políticas de Storage permisivas que abarquen todos los buckets. Dejar el esquema `rdif` fuera de los esquemas expuestos por la Data API. Activar el proveedor de correo con contraseña y restringir las inscripciones públicas.
2. Como propietario del proyecto, aplicar una sola vez y en orden [001_core.sql](../migrations/001_core.sql), [002_supabase.sql](../migrations/002_supabase.sql), [004_templates.sql](../migrations/004_templates.sql), [005_document_pages.sql](../migrations/005_document_pages.sql) y [006_renewable_sessions.sql](../migrations/006_renewable_sessions.sql), por ejemplo con el editor SQL de Supabase. La primera migración crea las tablas. La segunda limita el rol de aplicación y crea el bucket `rdif-private`. Usar un cliente privado como psql con `\password rdif_app` para definir la contraseña interactiva del rol de aplicación. Evitar credenciales en la línea de comandos y en el historial del editor.
3. En un proceso aparte, cargar desde el gestor de secretos las variables de la tabla. En la raíz ejecutar `node --import tsx scripts/provision.ts` tras instalar las dependencias de desarrollo. El script comprueba que la URL y host o usuario del pooler coincidan con el proyecto permitido. Rechaza un esquema con obras existentes y emplea un cliente de administración independiente del piloto.
4. Retirar del entorno de la aplicación todas las credenciales de alta. Configurar las variables de ejecución y arrancar con `npm run local:cloud` tras compilar. Si el proyecto remoto ya existe, aplicar 006 antes de actualizar la aplicación. En el perfil local con cuentas la migración se ejecuta automáticamente.

| Variable de alta | Finalidad |
|---|---|
| `RDIF_PROVISION_PROJECT` | Referencia exacta del proyecto autorizado, sin dominio. |
| `SUPABASE_URL` | URL base HTTPS del mismo proyecto, sin barra final. |
| `DATABASE_ADMIN_URL` | Conexión PostgreSQL de propietario directa o vía pooler de sesión. Solo durante el alta. |
| `SUPABASE_SERVICE_ROLE_KEY` | Credencial de administración exclusiva para el alta de Auth y la carga de muestras privadas. |
| `RDIF_E2E_FIELD_EMAIL`, `RDIF_E2E_FIELD_PASSWORD` | Cuenta de terreno. |
| `RDIF_E2E_OFFICE_EMAIL`, `RDIF_E2E_OFFICE_PASSWORD` | Cuenta de oficina técnica. |
| `RDIF_E2E_ADMIN_EMAIL`, `RDIF_E2E_ADMIN_PASSWORD` | Cuenta de administración de obra. |

Usar correos de ensayo distintos bajo control del equipo y contraseñas únicas de al menos 16 caracteres. El script crea cuentas confirmadas sin enviar invitaciones. Si el alta se interrumpe antes del commit, puede volver a usarse con las mismas credenciales. Comprueba la marca administrativa de las cuentas creadas previamente y nunca reasigna cuentas ajenas. Auth y Storage no participan en la transacción de PostgreSQL. Un alta fallida puede dejar usuarios de prueba y objetos sin vínculo.

## Ejecución

- Configurar `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `DATABASE_URL` exclusivamente en servidor, además de las variables de Luna. Para Railway usar `RDIF_MODE=supabase` y `RDIF_AI=openai`.
- La URL PostgreSQL de ejecución requiere el rol **rdif_app**. El servidor rechaza otro usuario. Usar conexión directa o la cadena de Supavisor del proyecto con el rol de aplicación y contraseña codificada para URI. Para un certificado privado instalar la raíz de confianza del proyecto mediante `NODE_EXTRA_CA_CERTS`. La conexión usa TLS. El cliente PostgreSQL desactiva declaraciones preparadas para el pooler.
- La conexión SQL permite bloquear la obra y grabar el folio, contenido, versiones, firmas y referencias en una sola transacción. Todas las consultas usan parámetros vinculados. La identidad validada por Auth se configura con alcance local a la transacción. Las políticas aíslan las obras por membresía activa. El rol de aplicación carece de privilegios sobre las cuentas y de permisos para alterar versiones históricas.
- La sesión usa cookies HttpOnly de acceso restringido a la API. La aplicación comprueba el token individual en Auth y filtra por pertenencia en cada operación. El selector ficticio solo funciona en el ensayo local. El servidor recibe un identificador y un estado esperados para detectar cambios de pestaña. El rol procede de la base de datos.
- Las carpetas privadas usan el identificador de obra y un nombre aleatorio por archivo. Oficina y administración pueden cargar planos, solo administración puede crear archivos de emisión. La aplicación coteja la huella SHA-256 al leer. No hay rutas de edición o eliminación de archivos para usuarios normales.

## Renovación de sesiones

El inicio de sesión genera una clave aleatoria de 256 bits guardada en una cookie HttpOnly, SameSite Strict y Secure en HTTPS, limitada a /api. El servidor almacena su huella y cifra las credenciales de Supabase con esa clave mediante JWE A256GCM. La tabla queda fuera de la API pública. El rol de ejecución en PostgreSQL solo ve la fila correspondiente a la huella de la sesión. Las filas antiguas sin credenciales de renovación se aceptan hasta que expira su acceso original.

En cada petición autenticada, el servidor revisa la caducidad. Cuando queda un minuto o menos, o un cuarto de la vigencia si es menor, intercambia la credencial mediante [refreshSession](https://supabase.com/docs/reference/javascript/auth-refreshsession). La misma comprobación se ejecuta después de un período de inactividad. La renovación actualiza las dos credenciales y amplía el plazo local de 30 días. No hay un temporizador que prolongue una sesión sin uso. Se respetan los [límites del proyecto Supabase](https://supabase.com/docs/guides/auth/sessions) y la validación independiente de Cloudflare.

Las solicitudes simultáneas comparten la renovación por sesión. En el perfil remoto se bloquea únicamente la fila correspondiente durante el intercambio. El servidor confirma el usuario con Auth y relee los permisos de obra. El cierre elimina la fila antes de solicitar la revocación del dispositivo en Supabase. Una renovación pendiente no puede recrearla. Un error temporal permite reintentar sin repetir automáticamente una firma o una emisión.

## Comprobaciones remotas pendientes

1. Abrir tres contextos independientes. Iniciar sesión como terreno, oficina y administración en **Edificio Los Robles**. Verificar que el selector de perfiles esté ausente. Comprobar que terreno no pueda elegir **Conjunto Parque Sur** ni subir archivos y que la API deniegue cambios de identidad.
2. Crear un borrador en terreno, revisar sus fuentes, firmar y abrir Mis tareas en otra sesión. Devolver, corregir y aprobar. Emitir como administrador y revisar el PDF desde la primera cuenta. Cambiar oficina a Parque Sur y verificar que no pueda abrir el PDF ni recuperar esa emisión.
3. Verificar el circuito de origen oficina y el cambio de A-103 a revisión 05 en un ensayo nuevo. Ejecutar `npm run e2e:cloud` únicamente en un proyecto desechable preparado para pruebas conectadas. Hay consumo de IA y escrituras persistentes.
4. Revisar objetos huérfanos después de errores de red o de una transacción interrumpida. Como propietario y con el ensayo detenido, listar los candidatos de la consulta siguiente, contrastar con las cargas en curso y retirar solamente los confirmados desde Storage. Nunca borrar filas de `storage.objects` directamente.

```sql
select o.name,o.created_at
from storage.objects o
where o.bucket_id='rdif-private'
  and o.created_at < now()-interval '24 hours'
  and not exists (select 1 from rdif.files f where f.object_key=o.name)
order by o.created_at;
```

El respaldo PGlite es independiente. No hay replicación ni importación automática. El reinicio de la demo local nunca actúa en Supabase.

## Preparación para Railway

1. Raíz del repositorio, Node 24.x, npm y las dependencias opcionales de plataforma. Instalación con `npm ci --include=optional`, compilación con `npm run build` y arranque con `npm start`. El build no consulta una obra ni invoca el modelo.
2. Proporcionar por el gestor de secretos `RDIF_MODE=supabase`, `RDIF_AI=openai`, `OPENAI_MODEL`, `OPENAI_API_KEY`, opcionalmente `OPENAI_BASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `DATABASE_URL` de ejecución. La aplicación no necesita el rol de propietario ni el secreto de aprovisionamiento.
3. Configurar el [control de salud de Railway](https://docs.railway.com/deployments/healthchecks) en `/api/health`. El proceso atiende el `PORT` del proveedor en `0.0.0.0`. La ruta devuelve HTTP 200 y un estado genérico. Es una prueba de disponibilidad HTTP. Las dependencias externas deben validarse en una sesión de ensayo.
4. Las tablas y PDF están fuera del disco efímero del servicio. Exponer solo mediante HTTPS, con sesiones individuales. Antes de habilitar una obra, verificar el acceso con tres cuentas, la denegación de documentos ajenos y el acceso al PDF después de reiniciar. El selector de demostración está inhabilitado en este perfil.

La comprobación local usó servicios sustituidos. No se creó ni se desplegó un servicio remoto.
