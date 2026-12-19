# Acceso al MVP del Hack CChC 2026

Cloudflare Access y Cloudflare Tunnel se habilitaron temporalmente para que el equipo pruebe la compilación alojada en el PC de demostración. La aplicación conserva en ese equipo las obras, los permisos, los documentos y el historial de firmas. El despliegue definitivo se decidirá por separado.

## Entrar desde el PC anfitrión

1. Abre [RDI Facil en este equipo](http://127.0.0.1:3241) y elige **Iniciar sesión**.
2. Usa el correo y la contraseña de tu cuenta de RDI Facil. Este acceso directo evita el paso de Cloudflare. Supabase sigue verificando la identidad y necesita conexión a internet.
3. Comprueba el correo y el cargo en **Mi cuenta**. La primera cuenta verificada conserva la administración tras reiniciar. Para recuperar el acceso a una obra existente, utiliza la cuenta original. Crear otra cuenta no transfiere los permisos.

## Entrar a distancia durante el hackathon

1. Usa el enlace HTTPS de la demo facilitado por el administrador. La dirección local solo funciona en el PC anfitrión.
2. Introduce el correo autorizado en Cloudflare Access y confirma el código que recibas.
3. Inicia sesión en RDI Facil con el mismo correo. Si es tu primer acceso, crea la cuenta, confirma el correo de Supabase y vuelve a entrar. El código temporal de Cloudflare y la contraseña de RDI Facil son distintos.
4. Si falta una obra, pide al administrador que compruebe el alta en **Mi cuenta → Equipo**. La lista de acceso remoto y los permisos por obra se administran por separado.

El PC debe permanecer encendido, conectado y con ambos servicios activos. Evita abrir el puerto 3241 al exterior. La aplicación escucha en la interfaz local y el conector establece la conexión saliente.

## Cerrar la demostración

Para detener solo el acceso remoto en el PC de demostración, ejecuta

```bash
systemctl --user stop maqui-rdi-tunnel.service
systemctl --user is-active maqui-rdi-tunnel.service maqui-rdi-local.service
```

El resultado esperado es `inactive` para el túnel y `active` para la aplicación. Comprueba que el acceso local sigue funcionando. Para volver a ofrecer la demo, ejecuta `systemctl --user start maqui-rdi-tunnel.service`.

Al retirar la demo definitivamente, detén el conector, elimina la ruta DNS de la demo y retira el túnel dedicado. Después retira la aplicación y su política exclusiva de Access. Conserva los servicios compartidos, la base de datos local y las cuentas de Supabase. El procedimiento de operación está en [AGENTS.md](../AGENTS.md).

### Vigencia del acceso

La sesión de RDI Facil se renueva al hacer una solicitud. Cloudflare Access conserva su propia vigencia. Si vuelve a pedir un código, verifica el mismo correo para pasar el control de acceso. No hace falta cambiar la política del túnel para renovar la sesión de Supabase.
