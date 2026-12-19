# RDI Facil · Entorno local

Ejecuta los comandos desde la carpeta que contiene `package.json`.

## Requisitos

Usa Node.js 24 y npm. La versión de referencia está en `.nvmrc`. La aplicación usa PostgreSQL embebido con PGlite y guarda los archivos en el equipo. Los ensayos sin conexión funcionan sin Docker y sin cuentas externas. El perfil con cuentas individuales requiere Supabase Auth y la configuración de Luna.

En Arch Linux comprueba qué herramientas tienes instaladas.

```bash
node --version
npm --version
git --version
command -v pdfinfo pdftotext
```

Poppler aporta las utilidades de PDF. Las pruebas de navegador requieren Chromium con el sandbox activo. El ejecutor busca el navegador del sistema y el de Playwright. Si usas otra instalación, define `RDIF_CHROMIUM` con la ruta al ejecutable.

## Primer arranque

Detén el servidor si ya está en ejecución. Instala las versiones de `package-lock.json` y comprueba el equipo.

```bash
npm ci --include=optional
npm run doctor
```

## Servidor con cuentas individuales

Crea un archivo privado `.env` con permisos 600 a partir de `.env.example` si todavía no existe. Define `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` del proyecto de Auth, junto con `OPENAI_MODEL`, `OPENAI_API_KEY` y, para una pasarela compatible, `OPENAI_BASE_URL`. No uses claves de servicio. Configura Supabase Auth con registro por correo, confirmación obligatoria y una URL de retorno de confianza para esta instalación.

Ejecuta `npm run build` y luego `npm run local:account`. Para desarrollo usa `RDIF_DEV_PROFILE=account npm run dev`. Abre [RDI Facil](http://127.0.0.1:3241) y sigue el [alta de obra y equipo](README.md#empezar-con-una-obra). Comprueba el servidor con `curl -fsS http://127.0.0.1:3241/api/health`. El endpoint de trabajo devuelve 401 sin sesión. Detén la instancia con Ctrl+C o `npm run account:stop` en Linux antes de recompilar.

La aplicación comparte la base PGlite en `.rdif-data/accounts/` entre usuarios de esta instalación. Crea sus tablas automáticamente. Esta carpeta tiene un bloqueo independiente y está excluida de Git. La migración local 006 habilita la renovación automática al usar la app. Tras la actualización, cada sesión antigua necesita un nuevo ingreso cuando caduque su token. No registres las cookies ni las credenciales de renovación. Los nombres se guardan al primer ingreso y los permisos se consultan por obra en cada operación. Mantén las copias de seguridad y credenciales fuera de Git.

## Pruebas aisladas

`npm run local:offline` y `npm run local:luna` pertenecen al entorno de ensayo con selector de perfiles, sin cuentas individuales. Usan otra base, `.rdif-data/local/`. No cargues documentos reales allí. Usa `npm run local:stop` para detener ese entorno. `npm run demo:reset` solo archiva los datos del ensayo. Para PostgreSQL, Storage y Auth remotos existe un perfil aparte descrito en [cloud.md](docs/cloud.md).

## Verificación

Ejecuta las pruebas en una copia aislada si hay usuarios conectados al servidor. Instala las dependencias antes de compilar. Para los recorridos de navegador, compila primero con `npm run build`. La prueba `npm run e2e:limits` comprueba la recuperación de una consulta en móvil. Consulta la [tabla de límites](docs/agente.md#límites-y-recuperación).

```bash
npm run typecheck
npm run lint
npm test
```

`npm test` y `npm run test:full` ejecutan la misma selección de 30 pruebas con dos procesos como máximo. Ejecuta una sola vez uno de los dos comandos por verificación, también antes de desplegar. Mantén el total en 30 al cambiar la selección, sustituyendo casos en lugar de sumar otros. La selección cubre acceso, agente, contexto, verificación, plantillas PDF y flujo de RDI, incluidas la emisión y el seguimiento. El agente usa respuestas simuladas locales. Los recorridos de navegador, las comprobaciones operativas y las pruebas de OCR y MiniLM son independientes y opcionales.

Después de compilar, `npm run e2e:documents` verifica las carpetas, la comparación de revisiones, las miniaturas y la descarga. El comando `npm run e2e:template` prueba el editor de plantillas, los permisos y la vuelta al formato estándar con un PDF generado en una obra temporal. PGlite aplica las migraciones 004 y 005 al arrancar. En PostgreSQL compartido, aplica en orden la [migración de plantillas](migrations/004_templates.sql) y la [ampliación a 500 páginas](migrations/005_document_pages.sql) antes de actualizar la aplicación.

Usa `npm run e2e:team` para comprobar el primer ingreso y los permisos con un proveedor de prueba local, y `npm run e2e:bulk` para probar la carga de uno o varios PDF y el OCR sin conexión. Después de compilar, `npm run e2e:empty` verifica el alta de la obra, la carga de un PDF y su persistencia tras reiniciar. Las pruebas `npm run e2e` y `npm run e2e:revision` activan ejemplos en bases temporales aisladas. Ninguna de las tres usa la obra local. Las variantes con Luna o Supabase requieren autorización para acceder a servicios externos. Si necesitas el perfil compartido, revisa la [configuración de Supabase](docs/cloud.md).

## Diagnóstico del registro

Si Supabase devuelve HTTP 429 al crear una cuenta, comprueba los registros de Auth. El código `over_email_send_rate_limit` corresponde a la cuota compartida de correos del proyecto. Comprueba si la cuenta se creó y espera a que haya cuota antes de repetir el registro. El acceso pendiente de Equipo se mantiene hasta el primer ingreso verificado. No incluyas en informes públicos direcciones de correo, enlaces de confirmación ni tokens.

## Acceso remoto temporal del MVP

Cloudflare Access y el túnel corresponden únicamente a la demostración del Hack CChC 2026. Para trabajar desde el PC anfitrión basta con el servicio local y la cuenta de Supabase. Consulta [cómo entrar y retirar el acceso remoto](docs/acceso-mvp.md).

La instancia con cuentas escucha en la interfaz local. El servicio de usuario `maqui-rdi-tunnel.service` se conecta a Cloudflare y depende de `maqui-rdi-local.service`. El conector acepta solo el dominio protegido por Access. Ambos servicios y sus credenciales se configuran fuera de Git. Para volver a iniciarlos después de reiniciar el equipo, usa `systemctl --user start maqui-rdi-tunnel.service`. Verifica los dos con `systemctl --user is-active maqui-rdi-local.service maqui-rdi-tunnel.service`.

- Para cerrar de inmediato el acceso remoto y conservar la aplicación local, usa `systemctl --user stop maqui-rdi-tunnel.service`.
- Antes de recompilar detén ambos servicios. Tras compilar comprueba primero la aplicación local y luego el túnel. Nunca conectes este túnel a un perfil de ensayo.
- La configuración remota exige `RDIF_ACCESS_HOST`, `RDIF_ACCESS_TEAM` y `RDIF_ACCESS_AUD` en el proceso del servidor. Mantén el token del conector fuera del repositorio. El servidor valida la firma, el emisor, el destinatario y la vigencia de la identidad y compara el correo con la sesión de Supabase.
- Para dar acceso remoto a otra persona, registra su correo en Equipo y en la lista de correos permitidos de la política de Cloudflare Access. La lista de Cloudflare es independiente. Al retirar a alguien, quita también su correo de Access y revoca sus sesiones. El permiso de carga se sigue gestionando por obra.

## Redacción de RDI con Luna

Mantén [la guía de redacción](skills/rdi-obra/SKILL.md) junto a la aplicación y comprueba su inclusión en la compilación de la ruta `/api/work`. Consulta [el flujo del agente](docs/agente.md) y verifica el contrato de la herramienta de borrador con la misma ejecución de `npm test`. No incorpores los formularios de referencia, sus datos personales ni sus respuestas técnicas a los ejemplos públicos.

## Verificación de antecedentes

Para activar el reordenamiento multilingüe local, consulta [instalación de MiniLM](docs/embeddings.md). Comprueba las pruebas opcionales de OCR y búsqueda con `RDIF_TEST_OCR=1 RDIF_TEST_EMBEDDINGS=1 node_modules/.bin/tsx --test --test-concurrency=1 tests/document-index.test.ts tests/regions.test.ts tests/semantic.test.ts`. Lee [estados y doble lectura](docs/agente.md#verificación-antes-de-presentar-una-conclusión) antes de evaluar las sugerencias. El modelo y los documentos de ensayo reales se mantienen fuera de Git.
