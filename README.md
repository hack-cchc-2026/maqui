# RDI Facil

Equipo Maqui · Hack CChC 2026 · Agentes para la obra

RDI Facil permite registrar una observación de obra, contrastar planos y especificaciones, preparar un requerimiento de información y exportar el PDF aprobado. Cada consulta conserva sus fuentes, versiones y firmas.

## Ejecutar en local

Con Node.js 24 y npm, ejecuta desde la raíz del proyecto.

```bash
npm ci --include=optional
npm run dev
```

Abre [http://127.0.0.1:3241](http://127.0.0.1:3241). El entorno local incluye datos ficticios y análisis simulado.

Consulta [AGENTS.md](AGENTS.md) para configurar la aplicación, elegir el modo de análisis, ejecutar pruebas y detener el servidor.

## Probar la demostración

Abre el ejemplo del vano V-01 y compara los planos de arquitectura y estructuras. En la obra inicial, A-103 indica 1.200 mm y E-203 indica 1.000 mm. Revisa las fuentes, prepara el borrador y cambia de perfil desde el menú de usuario para completar las firmas y descargar el PDF.

Para probar un cambio de plano, sigue la [guía del visor](docs/pdf.md) y carga la [revisión 05 de A-103](fixtures/A-103-05.pdf). Esta revisión corrige la diferencia de 200 mm.

## Documentación técnica

- [Contratos de la aplicación](lib/contract.md)
- [Permisos, estados y aprobaciones](docs/backend.md)
- [Análisis de documentos](docs/agente.md)
- [Visor y exportación de PDF](docs/pdf.md)
- [Configuración de Supabase](docs/cloud.md)
