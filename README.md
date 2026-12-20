# RDI Facil

Equipo Maqui · Hack CChC 2026 · Agentes para el desarrollo del proyecto

RDI Facil ayuda a un equipo de construcción a documentar una discrepancia, contrastarla con planos y especificaciones vigentes y emitir un **requerimiento de información (RDI)**. Luna propone la consulta y muestra los respaldos. El equipo revisa las fuentes, firma por etapas y registra la respuesta.

[Instalación](#ejecutar-en-local) · [Obra y equipo](#empezar-con-una-obra) · [Investigación](#de-la-observación-al-borrador) · [Firmas](#firmas-y-vigencia-de-los-respaldos) · [Emisión y seguimiento](#emisión-y-seguimiento)

## Ejecutar en local

Usa **Node.js 24** (versión de referencia en [.nvmrc](.nvmrc)), npm y Poppler. En Arch Linux, el paquete `poppler` incluye `pdfinfo`, `pdftotext` y `pdftoppm`. El índice documental usa los dos últimos para extraer texto y preparar imágenes para OCR. Los recorridos de navegador también requieren Chromium con el sandbox activo.

Desde la raíz del repositorio, con el servidor de esta copia detenido, instala las dependencias y compila.

~~~bash
npm ci --include=optional
npm run doctor
npm run build
~~~

Para probar la interfaz sin claves, ejecuta `npm run local:offline` y abre [RDI Facil](http://127.0.0.1:3241/). Para trabajar con el equipo, [configura las cuentas](#configurar-luna-y-cuentas-individuales) y ejecuta `npm run local:account` en su lugar.

| Comando | Uso | Datos |
| --- | --- | --- |
| `npm run local:offline` | Probar la interfaz sin claves ni llamadas a Luna. Permite crear una obra vacía, cambiar de perfil, cargar PDF y recorrer el flujo manual. | `.rdif-data/local/` |
| `npm run local:luna` | Investigar con Luna y perfiles de prueba, sin cuentas de Supabase. | Comparte `.rdif-data/local/` con el modo sin conexión. |
| `npm run local:account` | Trabajar en equipo con Supabase Auth, permisos por obra y Luna. | `.rdif-data/accounts/` |
| `npm run local:cloud` | Usar una instalación remota de PostgreSQL y Storage con Supabase Auth y Luna. Requiere [preparar Supabase](docs/cloud.md). | Base y archivos remotos. |

Los cuatro perfiles escuchan en `127.0.0.1` y usan el puerto 3241 por defecto. Si está ocupado, puedes ejecutar `PORT=3242 npm run local:offline`. Cada base local admite un solo proceso. El modo sin conexión no verifica automáticamente el contenido de los PDF.

### Configurar Luna y cuentas individuales

Antes de arrancar un perfil conectado, prepara el archivo privado del servidor si todavía no existe.

~~~bash
test -e .env || install -m 600 .env.example .env
~~~

- **Luna** requiere `OPENAI_API_KEY` y `OPENAI_MODEL`. Para una pasarela compatible, configura también `OPENAI_BASE_URL`. Debe admitir Responses, herramientas e imágenes.
- **Cuentas individuales** requiere además `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY`. Activa el acceso por correo y contraseña, la confirmación de correo y una URL de retorno de confianza. Para `local:account`, Supabase autentica a las personas y PGlite guarda la obra y los PDF en este equipo.
- Mantén las claves fuera de Git. No uses credenciales de administración de Supabase en el servidor de la aplicación. El [ejemplo de configuración](.env.example) y la [guía de instalación](AGENTS.md) detallan las opciones.

`npm run doctor` comprueba herramientas y variables sin autenticarte contra los proveedores. Puede indicar que falta `DATABASE_URL`. Entre los cuatro perfiles, solo `local:cloud` la requiere. Al arrancar el servidor, comprueba que [el servicio responda](http://127.0.0.1:3241/api/health) con HTTP 200.

Detén el proceso con Ctrl+C. En Linux también puedes usar `npm run account:stop` para el perfil de cuentas o `npm run local:stop` para los perfiles de ensayo.

## Empezar con una obra

En `local:account`, cada persona necesita su propia cuenta y debe conectarse a la misma instalación.

1. Elige **Crear cuenta**, indica tu nombre, correo y una contraseña de al menos diez caracteres. Confirma el correo e inicia sesión. La primera cuenta que entra con correo verificado queda como propietaria de la instalación. Solo esa cuenta crea obras y queda como administradora de cada obra que crea.
2. Crea la obra. En **Mi cuenta**, abre la sección **Equipo** y asigna a cada correo su cargo y el permiso **Subir documentación**. Si la persona todavía no ha ingresado, la asignación queda pendiente hasta que entre con el correo autorizado. Comunícale el acceso directamente. La aplicación no envía invitaciones.
3. En **Documentación → [Cargar documentos](docs/pdf.md#cargar-documentos)**, selecciona uno o varios PDF. Revisa los títulos, códigos, revisiones, tipos y especialidades sugeridos antes de guardar. Cada archivo admite hasta **16 MiB y 500 páginas**.

| Cargo | Responsabilidades |
| --- | --- |
| Terreno | Investigar, crear y firmar sus borradores. Carga desactivada por defecto. |
| Oficina Técnica | Crear RDI, revisar y editar las que recibe, firmar o devolver. Carga activada por defecto. |
| Administración | Gestionar equipo, permisos, documentos y plantilla. Crear y derivar RDI, revisar, firmar y emitir. |

La sesión se renueva al usar la aplicación, incluso al abrir un PDF. Su duración es de hasta 30 días desde el ingreso o la última renovación. Supabase puede solicitar una nueva identificación antes. En equipos compartidos usa **Mi cuenta → Cerrar sesión**.

Durante el hackathon, [Cloudflare Tunnel y Access](docs/acceso-mvp.md) permiten el acceso remoto al servidor local. El equipo debe usar el mismo correo en Access y en la aplicación. Este acceso es opcional y específico del MVP.

## De la observación al borrador

Ejemplo de una observación de terreno ficticia

> En el baño del departamento 304, entre los ejes B y C, Arquitectura indica un vano de 1,20 m y Estructuras marca 1,00 m. Necesitamos confirmar el ancho antes de ejecutar el muro.

1. En **Nueva investigación**, describe una discrepancia concreta, el elemento y el sector. Si los conoces, agrega el código de la lámina, la página o la partida. Pulsa **Investigar antecedentes**. Para retomar un caso, entra en **Mis tareas → Investigaciones abiertas**.
2. Si Luna pide contexto, completa el dato que falta. Revisa la consulta sugerida y abre los originales. Para verificar una propuesta, Luna realiza una segunda lectura independiente de los respaldos. Si detecta una regla de prelación documental, comprueba su alcance y sus excepciones.
3. Cuando haya un recorte, revisa el encuadre y las marcas. Puedes usar **Recortar zona → Guardar recorte** en una evidencia editable. El recorte manual se guarda sin otra llamada a Luna y las marcas del encuadre anterior se ocultan.
4. Pulsa **Crear RDI** para pasar la propuesta verificada al borrador. Si la ficha está completa y sin alertas, se abre la confirmación de firma o de derivación según el cargo. Puedes volver a la ficha para editarla. Crear el borrador no lo firma ni lo emite.

**Privacidad y consumo.** Cargar documentos, guardar un recorte o crear el borrador a partir de un resultado existente no inicia otra investigación. Al investigar o reintentar con Luna, el proveedor puede recibir la observación, fragmentos e imágenes de los documentos y generar cargos. Usa solo material autorizado.

### Si Luna no termina una investigación

Cada intento admite hasta **10 vistas**, **2 correcciones** y **180 segundos** en total. Una página y un recorte cuentan como dos vistas. La segunda lectura dispone de hasta 75 segundos dentro del tiempo restante.

- **Aportar contexto** permite precisar el sector, la revisión o el detalle que falta.
- **Reintentar verificación**, cuando está disponible, repite solo la segunda lectura. El servidor conserva temporalmente la propuesta y sus respaldos durante un máximo de 15 minutos. Cambiar de usuario, cargo, observación o documentos vigentes puede impedir reutilizarlos.
- **Volver a investigar** inicia otro análisis. Si aparece **Crear RDI igualmente**, puedes redactar manualmente sin atribuir a Luna una conclusión verificada.

Consulta los [límites y opciones de recuperación](docs/agente.md#límites-y-recuperación).

## Firmas y vigencia de los respaldos

La ruta depende de quién creó el borrador. Cada firma registra una aprobación interna por cuenta, cargo y versión.

| Autor | Recorrido hasta la emisión |
| --- | --- |
| Terreno | Firma el autor, revisa y firma Oficina Técnica, luego firma y emite Administración. |
| Oficina Técnica | Firma el autor y pasa directamente a Administración para firma y emisión. |
| Administración | Usa **Derivar a Oficina Técnica** desde la investigación o el borrador. Otra persona activa de Oficina debe firmar la versión que Administración aprueba y emite. |

Oficina puede **Editar** y **Guardar cambios** antes de firmar. La firma de Terreno permanece asociada a la versión que firmó. Consulta **Versiones** para comparar cambios. Si devuelves el borrador, indica el motivo. Quien lo recibe debe guardar la corrección antes de volver a firmar o derivar. En móvil, la ficha separa **Borrador**, **Evidencias** y **Firmas**.

- **Cambio de plano.** Usa **Nueva revisión** para conservar la anterior. Luna busca en las revisiones vigentes. Si cambia un respaldo citado, la alerta bloquea la firma y la emisión. Usa **Comparar revisiones** y actualiza los respaldos o elige **Justificar revisión anterior** con un motivo. Una nueva revisión o versión puede exigir otra decisión.
- **Aprobación final.** Una RDI aprobada ya no permite devolver ni cerrar sin emitir. Editarla genera una versión que necesita nueva firma. Si la creó Administración, debe volver a Oficina.
- **Registros cerrados.** En la instalación local, Administración puede eliminar definitivamente registros cerrados sin emisión desde **RDI**. Las RDI emitidas se conservan. Las citas de otros registros siguen protegiendo las revisiones correspondientes. Consulta [edición y eliminación de documentos](docs/pdf.md#editar-o-eliminar-documentos).

## Emisión y seguimiento

Administración puede configurar una [plantilla de empresa](docs/pdf.md#plantilla-de-empresa) opcional desde **Documentación**. Cada investigación conserva la plantilla vigente al registrarse. Sin plantilla se usa el [formulario estándar A/B/C](docs/pdf.md#formulario-estándar-a--b--c).

- **A · Solicitud.** Tras la firma final, Administración pulsa **Exportar PDF**, completa la prioridad y la fecha requerida de respuesta y confirma la emisión. El sistema asigna el folio e identifica a quien emite en A.2. Las referencias agrupan código, revisión y páginas. La descripción contiene los antecedentes técnicos. Si corresponde, se incluye una nota de prelación separada y los recortes se adjuntan ampliados.
- **B · Respuesta.** Oficina Técnica y Administración pueden usar **Registrar respuesta** para ingresar la contestación, quién respondió y la fecha.
- **C · Análisis y distribución.** Registra la evaluación y la distribución, pulsa **Guardar seguimiento** y descarga el **PDF de seguimiento**. El PDF emitido originalmente permanece intacto.

### Avisos por correo

En el perfil local con cuentas, [configura Resend](AGENTS.md#avisos-de-firma-derivación-devolución-y-envío-del-pdf-final) con `RDIF_SIGNATURE_EMAIL=1`, `RESEND_API_KEY` y `RDIF_RESEND_FROM` para avisar a quien debe actuar tras una firma, derivación o devolución. Con el dominio de acceso configurado, **Abrir borrador** lleva a la ficha tras autenticarte. La apertura nunca firma la RDI.

El envío del PDF final requiere habilitar también `RDIF_ISSUE_EMAIL=1`. Al emitir, se envía al administrador que confirmó la emisión. Si el adjunto supera el límite, el aviso indica dónde descargarlo. Las vistas previas, descargas y actualizaciones de seguimiento no repiten el envío.

## Consulta local de datos

Con `RDIF_LOCAL_INSPECTOR=1` en el [perfil local con cuentas](docs/backend.md#explorador-local-de-datos), solo la cuenta propietaria puede abrir **Mi cuenta → Base de datos** desde `127.0.0.1` en este equipo. Permite consultar documentos, investigaciones, RDI, versiones, evidencias, consumo de Luna, actividad y equipo. Es de solo lectura y queda bloqueado por el túnel.

## Verificación y documentación técnica

Ejecuta `npm run typecheck`, `npm run lint` y `npm test`. La selección de 30 pruebas usa como máximo dos procesos. `npm run test:full` ejecuta la misma selección. Tras compilar, `npm run e2e` y `npm run e2e:revision` comprueban el flujo de RDI y los cambios de revisión en bases temporales. Si hay usuarios conectados, usa una copia aislada para compilar y probar.

- [Instalación, diagnóstico y recorridos de navegador](AGENTS.md#verificación)
- [Contratos de la aplicación](lib/contract.md)
- [Permisos, estados y aprobaciones](docs/backend.md)
- [Investigación de Luna y consumo de tokens](docs/agente.md#razonamiento-y-consumo-por-investigación)
- [Visor, gestión documental y exportación de PDF](docs/pdf.md)
- [Configuración de Supabase remoto](docs/cloud.md)
