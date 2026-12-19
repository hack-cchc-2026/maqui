# Contratos entre interfaz, servidor y herramientas

El esquema compartido está en [types.ts](types.ts). El navegador recibe una obra autorizada y las identidades y datos visibles para esa sesión. En [input.ts](../server/input.ts) se validan los argumentos de cada operación. Los permisos efectivos se resuelven en servidor.

| Módulo | Contrato |
| --- | --- |
| [Análisis](../server/analysis.ts) | `split(text)` delimita los casos antes de abrir un borrador. `analyze(input)` toma un caso, documentos vigentes, emisiones de la obra, una función de lectura privada y opcionalmente un recorte y un notificador de actividad. Devuelve un hallazgo o un error recuperable. |
| [Documentos](../server/pdf.ts) | `samples()` ofrece las revisiones de inicio. `inspectPdf(bytes, page, rect?)` valida el documento y entrega el total de páginas, texto y una imagen. `renderRdi(rdi, site)` genera los bytes de un único documento. |
| [Visor](../app/Viewer.tsx) | Una o dos referencias autorizadas. La primera página es 1. Los rectángulos usan x, y, ancho y alto normalizados desde la esquina superior izquierda. Guardar la selección manual cambia el encuadre de una evidencia utilizada sin solicitar inferencia. |
| [API](../docs/backend.md) | `/api/work` devuelve un espacio actualizado, con `ids` al separar o `focus` al crear. La acción de análisis también admite `Accept: application/x-ndjson` con eventos de actividad seguidos del resultado o error. Las transiciones requieren versión y estado esperados. `/api/file` sirve documentos privados. |
| [Salud](../app/api/health/route.ts) | Consulta HTTP sin datos de sesión ni de obra. |

Una RDI admite una sola clave de problemática. Las referencias se resuelven en el servidor. El agente carece de herramientas para firmar, asignar folios, emitir, cambiar permisos o consultar SQL.
