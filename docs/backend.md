# Servidor de RDI Facil

La aplicación trabaja con una obra por sesión y un caso por RDI. La observación puede separar varios casos. El profesional abre el borrador de cada uno en forma independiente. Comparten el motor de reglas de [workflow.ts](../server/workflow.ts) el perfil con PostgreSQL remoto y ambos modos locales con PGlite.

## Cuentas individuales con base local

El perfil `account` exige correo confirmado por Supabase Auth. El servidor obtiene la identidad mediante `getUser`, registra la huella de la sesión y entrega la cookie HTTP-only. El cierre elimina la huella local y solicita revocación al proveedor. No se admiten perfiles de ensayo ni se usa el rol de los metadatos de usuario.

El primer inicio verificado reserva la administración mediante una fila única de `rdif.installation`. La reserva persiste al reiniciar. Si había obras, se toma al primer creador registrado. `newSite` verifica esta asignación en el servidor. El resto de personas sin obra reciben `needsSite` y esperan un alta.

El administrador de cada obra usa `assignMember` con correo, cargo y `canUpload`. Los correos aún desconocidos se registran en `rdif.pending_members` hasta que Supabase confirme la identidad en el primer ingreso. `cancelMember` cancela un alta pendiente. `changeMember` actualiza el cargo o el permiso de carga, o revoca el acceso. Solo se admiten terreno y oficina técnica. El registro de asignaciones y permisos queda en `rdif.membership_log`. Cada carga, incluida una nueva revisión, valida la membresía bajo el bloqueo de la obra. El permiso no cambia las firmas ni los cargos.

La migración `003_local_accounts.sql` se aplica únicamente en la base local de cuentas. El resto de esta guía también cubre el entorno de ensayo y el perfil remoto.

## Aprobaciones del piloto

| Estado | Responsable | Acción y destino |
|---|---|---|
| `draft` | Autor de terreno u oficina | Completar, guardar, cerrar o firmar. Terreno pasa a `office`. Oficina de origen pasa directamente a `admin`. |
| `office` | Oficina técnica | Editar y guardar sin salir de `office`, firmar hacia `admin`, devolver al autor o cerrar con motivo. |
| `admin` | Administración | Editar, firmar hacia `approved`, devolver al autor o cerrar. |
| `returned` | Autor original | El motivo y las firmas de la ronda anterior siguen disponibles. Guardar una corrección y volver a firmar según el origen. |
| `approved` | Administración | Exportar a `issued`. La firma final bloquea la devolución y el cierre sin emisión. Guardar cambios crea una versión que requiere otra firma final y, si el autor es Administración, otra revisión de Oficina. |
| `issued` | Miembros de la obra | Consultar y descargar el archivo inmutable. Es el único estado que alimenta la memoria de consultas. |
| `closed` | Miembros de la obra | Cierre con motivo, sin folio. En PGlite, Administración puede eliminar el registro completo con confirmación. |

**Política C.** El indicador `policy.allowAdminEdit` centraliza la edición administrativa. Cada modificación crea una versión. En una RDI de Terreno, Oficina Técnica puede editar tras la firma del autor de esa ronda. El historial registra quién guardó cada cambio. Solo al confirmar la firma de Oficina se genera el aviso para Administración con el asunto y el enlace de la versión firmada. Las firmas de terreno y oficina siguen vinculadas a las versiones que revisaron. Al editar un documento aprobado, la firma administrativa anterior permanece en los eventos y deja de ser la firma final vigente. Una devolución reinicia la ronda. Son aprobaciones internas con identidad, rol, hora y versión.

**Vigencia.** Las citas incorporadas al documento deben coincidir con fuentes utilizadas por ese caso. Cada una identifica una revisión y página. Los descartes y los documentos sin evidencia se consultan en la investigación. Antes de firmar o emitir, el servicio contrasta cada cita con su revisión actual y repite la comprobación al confirmar bajo bloqueo de obra. Una persona responsable puede comparar, justificar la referencia anterior, corregir el respaldo cuando puede editar y, antes de la firma final, devolver o cerrar según su etapa. La justificación registra las revisiones vistas, la persona y el motivo. Si cambia otra vez la revisión o el contenido, se requiere una nueva decisión.

**Consistencia.** El servidor comprueba el estado y la versión esperados. Las escrituras de una misma obra se serializan mediante bloqueo de la fila de obra. Se genera y recupera el PDF antes de confirmar la emisión y se verifica su huella SHA-256. Al fallar la operación, la transacción revierte el contador y los registros. El almacenamiento remoto puede conservar un objeto huérfano, tratado en [la guía de Supabase](cloud.md). Nuevas descargas reutilizan el archivo original.

**Envío al emitir.** En el perfil de cuentas, con Resend y `RDIF_ISSUE_EMAIL=1`, la emisión encola el evento y el identificador del administrador emisor en la misma transacción. El destinatario se obtiene de la membresía y la cuenta verificada. La API no acepta direcciones ni adjuntos del cliente. Tras confirmar la transacción se recuperan los bytes originales por obra y `pdf_id`, se comprueba su SHA-256 y se envían con el folio como nombre. Los reintentos usan la misma clave de idempotencia. La cola no almacena una segunda copia del archivo.

## Contratos HTTP

Con Resend activo en el perfil local de cuentas, tanto `create` con `forward: true` como `forward` notifican a Oficina Técnica. Al ejecutar `return`, el correo sigue la asignación guardada. Si el estado es `returned`, recibe el aviso únicamente el autor original que conserve su rol. Si la ficha vuelve a `office`, se avisa a los revisores de Oficina Técnica. El motivo se consulta en la ficha. El enlace incluye el ordinal del evento para distinguir asignaciones sucesivas de la misma versión. Los enlaces anteriores sin ordinal siguen comprobando obra, rol, etapa y versión.

Las rutas se ejecutan en Node.js y entregan respuestas privadas sin caché. Las solicitudes de trabajo llevan `userId` y `siteId` esperados, excepto el ingreso y la salida. El servidor resuelve identidad, membresía activa y rol por separado. Los campos admitidos se definen en [input.ts](../server/input.ts), y el formato de las respuestas en [types.ts](../lib/types.ts).

- `GET /api/work` entrega la obra, sus documentos, las investigaciones propias o con RDI y el registro de RDI visible. Si la base local está vacía devuelve `needsSite: true`. Si ya hay obra, la sesión local se inicia en oficina técnica. En Supabase requiere sesión individual.
- `POST /api/work` recibe JSON con una acción y sus parámetros. Salvo el cierre de sesión, devuelve el espacio actualizado. Los errores tienen una propiedad `error` preparada para mostrar al profesional.
- `GET /api/file?doc=ID` abre una revisión exacta. `?preview=ID` prepara la vista actual de una RDI y `?rdi=ID` accede al archivo emitido. El servidor comprueba el acceso a la obra en cada lectura.

| Acción | Parámetros adicionales |
|---|---|
| `createSite` | Solo al iniciar una base local vacía, desde el mismo origen. Nombre de obra en `name` y nombres opcionales en `names` con `field`, `office` y `admin`. Crea la obra y los tres perfiles en una transacción y abre la sesión de oficina técnica. |
| `login`, `logout` | Correo en `email` y contraseña en `password` al ingresar a Supabase. |
| `site`, `profile` | `id` de obra o de perfil local. El selector de perfil está deshabilitado en la nube. |
| `split` | `text` y `requestId` UUID. Un reintento idéntico devuelve los mismos `ids`. |
| `context` | `id` de caso y observación completa en `text`. Se invalida su hallazgo anterior y se conserva el borrador aparte. |
| `cropFinding` | Guarda el encuadre manual de una evidencia utilizada antes del borrador. Comprueba autor, intento, selección anterior, índice, revisión y página. |
| `cropDraft` | Versiona solo el encuadre manual en una ficha editable. Conserva la cita y la lectura original. Ambas operaciones son locales y no invocan al modelo. |
| `analyze` | `id` de caso y `crop` opcional con revisión, página desde 1 y región normalizada. La inferencia ocurre fuera de la transacción. Una respuesta tardía se descarta si el caso cambió, se cerró o se inició otro análisis. |
| `create`, `dismiss` | Un solo `id` de caso. Crear devuelve el identificador del borrador en `focus`. Un caso con documento se cierra desde su ficha. |
| `save` | `id` de RDI, `state`, `version` y `content`. No se aceptan fuentes inventadas o descartadas. |
| `issue` | Solo Administración en estado `approved`. Requiere `id`, `state`, `version` y `emission` con `priority` (Alta, Media o Baja) y `required` (fecha válida AAAA-MM-DD). El servidor toma el emisor de la sesión y registra los valores finales en el evento de emisión sin reescribir la versión firmada. |
| `sign`, `return`, `close`, `justify` | `id` de RDI, `state`, `version`. Devolver, cerrar y justificar requieren `reason`. Justificar requiere además `currentIds`. |
| `upload` | Formulario multipart con `file`, `code`, `rev`, `title`, `type` y `discipline`. Máximo 16 MiB y 500 páginas. Administración y los miembros con permiso de carga pueden agregar revisiones, con conservación de las anteriores. |

## Verificación y límites

```bash
node --import tsx --test tests/workflow.test.ts tests/rls.test.ts tests/session.test.ts
```

Este conjunto usa una base efímera, los archivos ficticios y el motor simulado. Las pruebas incluyen fallo de almacenamiento, sustitución de una fuente dentro de la transacción de emisión, doble clic, recuperación tras reapertura, cambio de identidad, dos ubicaciones con PDF separados y políticas SQL en un esquema simulado de Storage. La prueba de sesión intercepta el transporte de Auth. La prueba conectada requiere un proyecto autorizado y credenciales separadas.

El servidor impone una clave singular por problemática, rechaza mezclas explícitas y verifica procedencia de fuentes. La detección de temas en texto libre es heurística. El profesional debe revisar la delimitación antes de firmar. El piloto devuelve el conjunto de trabajo completo de la obra y serializa escrituras por obra. Para una carga mayor conviene paginar y medir la contención antes de ampliar el despliegue.

## Explorador local de datos

En el perfil `local:account`, `RDIF_LOCAL_INSPECTOR=1` habilita **Mi cuenta → Base de datos** en la dirección `http://127.0.0.1:3241` del equipo anfitrión (o su puerto local configurado). La función está desactivada por defecto. El lanzador vincula el puerto del panel al servidor de bucle local. No se crea un segundo servidor ni se abre directamente el directorio de PGlite.

El panel requiere una sesión verificada de Supabase, la cuenta propietaria en `rdif.installation` y una membresía administrativa activa en la obra seleccionada. Quien sea administrador en otra instalación no recibe acceso por su cargo. La ruta rechaza el dominio público, las cabeceras de Cloudflare, los orígenes ajenos y la apertura directa por URL. La sesión y la autorización se vuelven a comprobar en cada consulta.

`POST /api/inspector` recibe el identificador de la obra actual y una vista predefinida. La búsqueda se envía en el cuerpo, fuera de la URL, con orden, filtro y página opcionales. Las consultas de datos son de solo lectura y devuelven 25 filas por página, con recuentos de la obra completa. Se excluyen sesiones, claves de renovación, consultas SQL libres y contenido binario. **Abrir PDF** usa el visor protegido habitual de la obra. **Archivos de la obra** suma los archivos almacenados, incluidos originales, emisiones y plantillas. No mide el tamaño de los índices ni de la base en disco.

La vista **Consumo de Luna** suma los tokens informados en el último resultado guardado de cada investigación. Se identifican las mediciones parciales y los casos sin datos. La caché y el razonamiento son subconjuntos del consumo, no se suman por separado. El total no reconstruye llamadas de intentos reemplazados ni equivale a una factura del proveedor. **Actividad** muestra los eventos de las RDI y **Evidencias** muestra los respaldos del último resultado de cada investigación.
