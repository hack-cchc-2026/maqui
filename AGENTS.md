# RDI Facil · Entorno local

Ejecuta los comandos desde la carpeta que contiene `package.json`.

## Requisitos

Usa Node.js 24 y npm. La versión de referencia está en `.nvmrc`. La aplicación usa PostgreSQL embebido con PGlite y guarda los archivos en el equipo. Puedes trabajar sin Docker y sin una cuenta de nube.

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

Para trabajar con recarga automática, ejecuta `npm run dev`. El modo predeterminado usa análisis simulado y no requiere claves.

Para probar una compilación local sin conexión, ejecuta estos dos comandos en orden.

```bash
npm run build
npm run local:offline
```

Abre [RDI Facil](http://127.0.0.1:3241). La primera visita inicializa la obra de ejemplo. El menú de usuario permite cambiar entre los tres perfiles locales. Desde otra terminal comprueba el servicio con `curl -fsS http://127.0.0.1:3241/api/health`. Una respuesta HTTP 200 confirma que el servidor atiende solicitudes.

Si el puerto está ocupado, usa por ejemplo `PORT=3242 npm run local:offline`. Cada carpeta de datos admite una sola instancia aunque cambies de puerto.

## Análisis en línea opcional

Crea la configuración privada solo si aún no existe.

```bash
test -e .env || install -m 600 .env.example .env
```

Configura `OPENAI_API_KEY` y `OPENAI_MODEL` en el servidor. Para un proveedor compatible con Responses, herramientas e imágenes, configura también `OPENAI_BASE_URL`. Mantén los secretos fuera de Git, de la consola y del cliente.

Una vez compilado el proyecto, ejecuta `npm run local:luna`. Para desarrollo con recarga, usa `RDIF_DEV_PROFILE=luna npm run dev`. La investigación puede generar cargos y transmitir texto e imágenes al proveedor. Usa únicamente documentos autorizados.

## Detener, cambiar de perfil y recuperar datos

- Guarda los cambios y pulsa Ctrl+C en la terminal del servidor. En Linux puedes ejecutar `npm run local:stop` desde la raíz para detener el proceso local de este proyecto.
- Detén el servidor antes de reinstalar dependencias, compilar o cambiar de modo. Espera a que se libere el bloqueo. No borres un bloqueo activo ni detengas procesos ajenos.
- Los dos perfiles locales comparten `.rdif-data/demo/`. Para pasar al análisis simulado, ejecuta `npm run local:offline` y recarga el navegador. Los datos compartidos de Supabase permanecen separados.
- Solo si se necesita una obra limpia, ejecuta `npm run demo:reset` con el servidor detenido. El comando archiva el directorio local marcado. Los datos iniciales se regeneran en el siguiente acceso.

## Verificación

```bash
npm run typecheck
npm run lint
npm test
```

Con el proyecto compilado, ejecuta `npm run e2e` y `npm run e2e:revision`. Ambos usan bases temporales y navegadores aislados. Las variantes con Luna o Supabase requieren autorización para acceder a servicios externos. Si necesitas el perfil compartido, revisa la [configuración de Supabase](docs/cloud.md).
