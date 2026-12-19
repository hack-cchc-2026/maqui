# Investigación técnica de RDI Facil

## Cómo pasa una observación a propuesta

1. El servidor delimita la entrada en `server/topics.ts` antes de llamar al proveedor. Extrae ubicación, elemento y especialidades cuando los reconoce. Una cabecera de ubicación explícita puede aplicarse a varias frases. Una ubicación propia de un problema se mantiene en él. Cada caso recibe su identificador persistente en la obra.
2. El profesional puede editar la observación de una tarjeta. Para corregir una separación dudosa, deja un solo problema por tarjeta y abre una nueva investigación si falta alguno. La separación inicial usa reglas lingüísticas locales, incluso con Luna conectado. Puede fallar si faltan puntuación o referencias explícitas. Verifica el alcance antes de redactar.
3. La API obtiene las revisiones vigentes y las RDI emitidas de la obra autenticada. Cada petición de investigación trabaja sobre un caso. El servidor comprueba permisos al recuperar los archivos y valida las referencias antes de guardar el resultado. Una investigación tardía se invalida si el caso se cierra o cambia la observación.
4. La propuesta contiene resultado, interpretación, pregunta, datos pendientes, fuentes y actividad completada. El profesional decide qué incorporar al borrador. Solo las fuentes utilizadas pueden figurar como respaldos. El profesional comprueba que el fragmento visible realmente respalde la afirmación.

## Guía de redacción de RDI

El servidor carga [la skill de redacción](../skills/rdi-obra/SKILL.md) en cada investigación con Luna. La guía recoge patrones de una muestra de formularios de obra. No constituye una norma chilena ni entrena los pesos del modelo. Los originales y el informe de revisión se mantienen fuera del repositorio. Para distribuir la aplicación, conserva el archivo de la guía en la raíz del proyecto bajo `skills/rdi-obra/`. Si falta, el análisis comunica el problema y queda disponible la redacción manual.

La guía distingue materia, antecedentes, consulta, información pendiente y fuentes. Separa solicitudes, respuestas y distribución. Ante un título heredado o dos ubicaciones incompatibles pide verificar la identificación. Una alternativa planteada en terreno requiere evaluación. Si las medidas resultan equivalentes, la persona puede aceptar la aclaración y cerrar sin emitir.

La herramienta de borrador exige una materia de hasta 110 caracteres y una sola pregunta entre signos de interrogación. **Revisar propuesta** conserva un asunto editado por el autor. Si el asunto está vacío o coincide con el inicial, se puede revisar y aceptar el sugerido. Los análisis anteriores sin materia sugerida mantienen el asunto existente.

Las pruebas de `tests/agent.test.ts` usan el SDK con un proveedor simulado local. Comprueban el envío de la guía con y sin plantilla, las correcciones de materia y pregunta, y la conservación del asunto manual. La evaluación con el modelo conectado requiere autorización y casos independientes de la muestra.

## Redacción según la obra

La [plantilla de empresa](pdf.md#plantilla-de-empresa) es opcional. El servidor añade a las instrucciones base una pauta de estilo, los nombres de los campos elegidos de un catálogo fijo y una indicación de brevedad si el espacio de la consulta es reducido. El PDF, su nombre y sus textos quedan fuera de la petición a Luna. La plantilla no entra en el catálogo de evidencia y no consume vistas documentales. La simulación local permite verificar el formato del PDF, pero no evalúa el estilo del modelo.

La aplicación completa los nombres, fechas, folio y firmas desde el flujo autorizado. Las pautas de formato mantienen los requisitos de evidencia y revisión. Cada empresa debe revisar la adecuación del texto a su práctica antes de emitir.

## Luna conectado

`RDIF_AI=openai` habilita un agente especializado del [Agents SDK de TypeScript](https://developers.openai.com/api/docs/guides/agents/sdk). Usa `OpenAIResponsesModel` con el modelo indicado en `OPENAI_MODEL`, cuyo valor por defecto es [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna). Requiere `OPENAI_API_KEY` privada del servidor. Configura `OPENAI_BASE_URL` únicamente para un destino autorizado compatible con Responses, herramientas estrictas e imágenes. Una caída no activa la simulación.

Las [herramientas del SDK](https://openai.github.io/openai-agents-js/guides/tools/) se limitan a las siguientes operaciones.

| Herramienta | Alcance |
| --- | --- |
| listar_documentos | Devuelve metadatos de la revisión vigente y claves aleatorias por ejecución. |
| consultar_referencias | Separa la biblioteca general de los planos y EETT. |
| abrir_pagina | Verifica una clave y página. PDF.js representa la página completa o el recorte elegido. El agente recibe una imagen PNG y su clave de página. |
| buscar_rdi | Recupera datos acotados de emisiones de la obra. Una coincidencia no implica resolución. |
| comparar_medidas | Valida dos referencias abiertas, verifica atributos y normaliza las unidades en código. |
| preparar_borrador | Comprueba las claves, clasifica las páginas abiertas y devuelve una propuesta. No tiene acceso a firmas, folios ni escrituras SQL. |

Para reducir lo enviado al proveedor se transmite la [imagen de cada página pertinente](https://developers.openai.com/api/docs/guides/file-inputs) como parte visual de la salida de una herramienta. El PDF íntegro se mantiene en el servidor. Los textos de observación, metadatos y consultas previas seleccionadas sí pueden salir al proveedor. Usa solamente datos ficticios o autorizados. El SDK trabaja con trazas desactivadas, `store: false` y sin registro del cliente HTTP. Las políticas de retención del proveedor se verifican por separado.

## Límites y recuperación

Cada investigación aborda una observación. El agente selecciona antecedentes para responderla. Puede omitir documentos relevantes y no realiza una auditoría exhaustiva de la obra. Una referencia válida identifica una página consultada. El profesional debe comprobar que la página respalde la lectura.

Si el agente no consigue terminar dentro de los límites, la interfaz muestra **Investigación incompleta**, el motivo y una acción sugerida. Se conserva la observación. El intento incompleto no genera una propuesta ni modifica los campos del borrador. Si todavía hay un resultado anterior, aparece identificado como tal. Al editar el contexto se invalida el resultado anterior porque cambia la consulta.

| Límite por intento | Qué cuenta | Cómo continuar |
| --- | --- | --- |
| 10 vistas | Cada apertura válida por el agente, incluida una página repetida o un recorte. La vista 11 se detiene antes de leer el archivo. | Indica el código, la revisión, la página y el sector. Puedes abrir el PDF manualmente para localizar el detalle. |
| 22 operaciones | Llamadas a herramientas, incluidas consultas a catálogos, verificaciones y llamadas que requieran corrección. | Separa los problemas y compara un elemento cada vez. |
| 17 turnos | Interacciones del agente con el modelo. | Reduce la consulta a una pregunta concreta. |
| 18.000.000 de caracteres | Suma de las imágenes codificadas para enviarlas al modelo. No equivale al tamaño de los PDF. | Señala el detalle mediante un recorte o limita las láminas de interés. |
| 110 segundos | Duración total de la investigación. | Precisa una página o sector y vuelve a investigar. |
| 18 segundos | Tiempo de una operación de herramienta. | Abre la lámina en el visor para comprobar que se pueda leer. |
| 40 segundos | Tiempo por solicitud al proveedor. El cliente admite un reintento dentro del plazo total. | Espera un momento y reintenta. |
| 2 correcciones | Solicitudes al agente para corregir argumentos o referencias. | Verifica el documento y aclara la observación. |
| 120 fichas por catálogo | Documentos vigentes de obra y referencias generales se cuentan por separado al consultar cada catálogo. | Continúa en Documentación y redacta manualmente. Cambiar la pregunta no reduce el catálogo. |
| 80 RDI emitidas | Total de emisiones al consultar el historial de la obra. | Busca antecedentes en el registro y continúa manualmente. |

El visor manual y el OCR de la carga de uno o varios PDF no consumen vistas de Luna. Los límites de carga se detallan en la [guía de documentos](pdf.md#cargar-documentos). El proveedor puede restringir temporalmente las solicitudes con HTTP 429. La interfaz distingue esa situación de los límites locales y de los problemas de registro en Supabase.

### Ejemplo de recuperación

Si se agotan las diez vistas, abre **Actividad antes de la interrupción** para consultar los pasos completados. En **Aportar contexto**, conserva la observación y añade una precisión como «Compara el ancho libre de V-01 entre los ejes B y C en la página 1 de A-103 rev. 04 y E-203 rev. 02». Pulsa **Actualizar y volver a investigar**. El agente comienza un intento nuevo y vuelve a comprobar los antecedentes. **Reintentar** conserva la consulta sin editar. Si no hay suficiente evidencia, revisa los originales antes de firmar.

### Contrato y validación

Los umbrales y mensajes se mantienen en `server/limits.ts`. Ante un límite, la respuesta JSON conserva el campo `error` y agrega `limit`. Si la transmisión NDJSON ya comenzó, se debe inspeccionar el último evento incluso cuando HTTP devuelve 200. Los eventos `activity` informan de pasos realizados y no son conclusiones técnicas. El error devuelve una explicación controlada sin incluir credenciales ni textos internos del proveedor.

Las pruebas de `tests/limits.test.ts` cubren los umbrales, incluidas diez vistas válidas, la lectura 11 bloqueada, el agotamiento de turnos y el límite del proveedor simulado. `npm run e2e:limits` simula el evento final de una investigación interrumpida y verifica en Chromium la edición del contexto y el reintento. Los ensayos con planos sintéticos no certifican la precisión con documentos reales.

## Qué puede verificarse

Para una diferencia numérica se comparan elemento, sector, magnitud, dirección, caras y etapa. Atributos ausentes o distintos bloquean la resta. Las medidas en mm, cm y m se convierten a micrómetros enteros. Una lectura de 1,20 m coincide con 1.200 mm. Los separadores ambiguos requieren confirmación. El cálculo no asigna tolerancias. El modelo sigue siendo responsable de interpretar las flechas y referencias visuales. Una clave válida acredita la página consultada, sin garantizar que el modelo leyó bien su contenido.

Un recorte aportado por el profesional es una selección humana. Luna recibe el recorte para inspección y puede solicitar el original. Cuando faltan coordenadas fiables, se abre la página completa. Una medida escrita por el usuario queda como declaración y no genera por sí sola respaldo gráfico.

## Trabajo sin red

Al arrancar con `npm run local:offline`, la obra conserva los PDF cargados y la búsqueda de RDI previas. Se puede consultar el visor y redactar manualmente. La aplicación informa si hay que revisar los documentos a mano. No atribuye lecturas automáticas a los archivos de la obra.

## Escenarios de prueba aislados

En las pruebas con ejemplos, el ejecutor activa la IA simulada. La lectura depende de la huella SHA-256 del PDF sintético completo, su código y su revisión. Una copia distinta con el mismo nombre no obtiene las lecturas del ensayo. Las coordenadas provienen de las muestras generadas. El recorte manual puede abrirse y registrarse, pero este modo no interpreta nuevas imágenes. La búsqueda usa conceptos, sinónimos y compatibilidad de ubicación sobre el historial de la obra.

En un ensayo limpio, la muestra de arquitectura y la de estructuras difieren en 200 mm. La copia de detalle está borrosa y el marco tiene otro criterio. Cargar `fixtures/A-103-05.pdf` con código A-103 y revisión 05 actualiza la comparación. Los dos anchos del vano pasan a ser equivalentes. Revisa siempre el historial de la obra antes de repetir la escena, porque una emisión previa podría devolver una coincidencia.

## Actividad del agente

La interfaz pide al servidor una respuesta progresiva NDJSON. Cada evento muestra una operación que el servidor ya realizó. La última línea contiene la propuesta validada o un error recuperable. Los datos del catálogo de demostración no se entregan como respuesta al modelo. La huella del PDF solo permite ubicar el rectángulo conocido en el visor una vez que Luna ha abierto la página. Un recorte manual se identifica en la actividad. La vista de fuentes expone de manera destacada los avisos de ilegibilidad, incluso cuando el modelo clasificó la hoja como consultada. Los respaldos admitidos siguen limitados a las lecturas utilizadas.

## Comprobaciones

Las pruebas locales simulan el transporte del proveedor. Comprueban el envío de imágenes, la validación de referencias y el manejo de errores de acceso.

```bash
node --import tsx --test tests/analysis.test.ts tests/agent.test.ts
```

Para probar la lectura visual con el proveedor, configura el [entorno local](../AGENTS.md) y ejecuta `RDIF_AI=openai node --env-file=.env --import tsx tests/probe-luna.ts`. La prueba usa documentos ficticios y consume inferencia real. Con el proyecto compilado, `npm run e2e:luna` incluye la edición, las firmas y la exportación en el navegador.
