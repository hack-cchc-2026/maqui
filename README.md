# RDI Facil

Equipo Maqui · Hack CChC 2026 · Agentes para la obra

RDI Facil permite registrar una observación de obra, contrastar planos y especificaciones, preparar un requerimiento de información y exportar el PDF aprobado. Cada consulta conserva sus fuentes, versiones y firmas.

## Ejecutar en local

Usa Node.js 24 y configura las variables del servidor según [AGENTS.md](AGENTS.md). Para iniciar con cuentas individuales y Supabase Auth, ejecuta desde la raíz del proyecto

~~~bash
npm ci --include=optional
npm run build
npm run local:account
~~~

En el PC que ejecuta el servidor, abre [RDI Facil](http://127.0.0.1:3241) e inicia sesión con tu cuenta de Supabase. Si ya administras la instalación, usa la cuenta original. La propiedad del equipo no otorga permisos en la aplicación.

La sesión se renueva al usar la app, también al abrir un PDF después de una pausa. Si vienes de una versión anterior, vuelve a ingresar una vez cuando venza el acceso antiguo. La sesión de la app dura hasta 30 días desde el ingreso o la última renovación. Supabase puede exigir identificación antes. Usa **Mi cuenta → Cerrar sesión** si compartes el equipo.

### Acceso remoto temporal del Hack CChC 2026

Durante el MVP, el equipo puede acceder a esta misma instalación mediante Cloudflare Tunnel y Cloudflare Access. El acceso local funciona sin el túnel. Consulta la [guía de acceso y cierre de la demo](docs/acceso-mvp.md).

## Empezar con una obra

1. Elige **Crear cuenta**, indica tu nombre, correo y una contraseña de al menos diez caracteres. Confirma el correo y vuelve a la aplicación para iniciar sesión.
2. La primera cuenta que inicia sesión con correo verificado queda como administradora de la instalación. Solo esa cuenta crea obras. Regístrala antes de dar acceso al equipo.
3. En **Mi cuenta → Equipo**, asigna por correo el cargo de oficina técnica o terreno y marca **Subir documentación** según corresponda. Si la persona aún no ha entrado, quedará pendiente hasta su primer ingreso con ese correo confirmado. Comunícale el acceso directamente. La aplicación no envía invitaciones ni comparte contraseñas.
4. Para cambiar permisos o quitar el acceso, abre **Mi cuenta → Equipo** en la obra correspondiente. Si la otra persona ya tenía abierta la aplicación, puede pulsar **Actualizar** para ver sus nuevas opciones. El servidor comprueba el permiso al guardar cada archivo.
5. En **Documentación**, elige [Cargar documentos](docs/pdf.md#cargar-documentos) para uno o varios archivos. Verifica el tipo, la especialidad, el título, el código y la revisión antes de guardar. Cada PDF admite hasta 16 MiB y 500 páginas. Al investigar o crear borradores, Luna puede recibir texto e imágenes. Usa material autorizado.

| Cargo | Responsabilidades |
| --- | --- |
| Terreno | Crear RDI y firmar sus propios borradores. Carga desactivada por defecto. |
| Oficina técnica | Crear sus propias RDI, revisar y editar las de Terreno y preparar las derivadas por Administración. Firmar o devolver. Carga activada por defecto. |
| Administración | Gestionar el equipo y los documentos, crear y derivar RDI, hacer la revisión final, devolver, firmar y emitir. |

Supabase Auth comprueba la identidad. Las obras, los permisos, el historial y los PDF se guardan en este servidor. Las cuentas deben conectarse a la misma instalación. El servidor local escucha en la interfaz de bucle local. Para probar varias personas en un equipo, usa perfiles de navegador separados. Las firmas registran aprobaciones internas por cuenta, cargo y versión.

## De una investigación a la RDI

1. En **Mis tareas → Investigaciones abiertas**, abre la observación. Si la ficha solicita comprobar una altura con el nuevo control de cotas, pulsa **Volver a investigar**.
2. Pulsa **Crear RDI** junto a la consulta. Si Luna verificó una propuesta nueva, el borrador incluye la consulta, los antecedentes y los respaldos del intento revisado. Revisa el contenido y completa los datos del formulario. Si falta una propuesta verificada puedes preparar la consulta manualmente.
3. Si eres administrador, pulsa **Derivar a Oficina Técnica** desde la investigación o desde tu borrador. Confirma la derivación. La ficha aparecerá en **Mis tareas** de Oficina Técnica. Hace falta al menos una persona activa de Oficina distinta del autor. Con Resend habilitado, Oficina recibe un correo con **Abrir borrador**. Al devolver una RDI se avisa a quien debe corregirla. El motivo se muestra en la ficha.
4. Si Terreno firmó el borrador, Oficina Técnica puede abrirlo desde el correo o **Mis tareas** y pulsar **Editar**. **Guardar cambios** crea una versión y mantiene la firma de Terreno en la versión original. En **Versiones** se pueden comparar los cambios. Al pulsar **Firmar RDI** y confirmar la firma, el borrador pasa a Administración. También se puede devolver al autor con un motivo.
5. Para las RDI de origen administrativo, Administración solo puede aprobar y emitir la versión que firmó Oficina. Si Administración cambia el contenido, debe volver a derivarlo. El historial conserva las aprobaciones previas.
6. Tras la firma final, pulsa **Exportar PDF**. El administrador de obra debe indicar la prioridad y la fecha requerida de respuesta. Su nombre y cargo figurarán en A.2. Al confirmar, la aplicación asigna el folio y conserva el original en el registro. Si está habilitado el [envío con Resend](AGENTS.md#avisos-de-firma-derivación-devolución-y-envío-del-pdf-final), el administrador que emite recibe el PDF adjunto. Las descargas posteriores no generan nuevos envíos.

## Si Luna no termina una investigación

El agente estudia una observación concreta. Puede abrir hasta diez vistas por intento. Una página completa y un recorte de la misma página cuentan como dos vistas. Si aparece **Investigación incompleta**, consulta la actividad y usa **Aportar contexto** para indicar el código, la página y el sector. La observación se conserva. Antes de firmar, contrasta las referencias con las láminas originales.

Consulta los [límites y las opciones de recuperación](docs/agente.md#límites-y-recuperación).

## Formato de la RDI

Administración puede configurar una [plantilla de empresa](docs/pdf.md#plantilla-de-empresa) en **Documentación** para adaptar la portada y la redacción de cada obra. Si omites este paso, se usa el formato de RDI Facil.

## Documentación técnica

- [Contratos de la aplicación](lib/contract.md)
- [Permisos, estados y aprobaciones](docs/backend.md)
- [Análisis de documentos](docs/agente.md)
- [Visor y exportación de PDF](docs/pdf.md)
- [Configuración de Supabase](docs/cloud.md)

## Base de datos local

El propietario de la instalación puede consultar la obra seleccionada desde **Mi cuenta → Base de datos** en [este equipo](http://127.0.0.1:3241/), si está [habilitado el explorador](docs/backend.md#explorador-local-de-datos). Permite buscar y filtrar documentos, investigaciones, RDI, versiones, evidencias, consumo de Luna, actividad y equipo. Las filas se abren en modo de solo lectura. El panel no está disponible desde Cloudflare.
