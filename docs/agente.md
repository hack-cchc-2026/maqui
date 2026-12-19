# Investigación técnica de RDI Facil

## Cómo pasa una observación a propuesta

1. El servidor delimita la entrada en `server/topics.ts` antes de llamar al proveedor. Extrae ubicación, elemento y especialidades cuando los reconoce. Una cabecera de ubicación explícita puede aplicarse a varias frases. Una ubicación propia de un problema se mantiene en él. Cada caso recibe su identificador persistente en la obra.
2. El profesional puede editar la observación de una tarjeta. Para corregir una separación dudosa, deja un solo problema por tarjeta y abre una nueva investigación si falta alguno. La separación inicial usa reglas lingüísticas locales, incluso con Luna conectado. Puede fallar si faltan puntuación o referencias explícitas. Verifica el alcance antes de redactar.
3. La API obtiene las revisiones vigentes y las RDI emitidas de la obra autenticada. Cada petición de investigación trabaja sobre un caso. El servidor comprueba permisos al recuperar los archivos y valida las referencias antes de guardar el resultado. Una investigación tardía se invalida si el caso se cierra o cambia la observación.
4. La propuesta contiene resultado, interpretación, pregunta, datos pendientes, fuentes y actividad completada. El profesional decide qué incorporar al borrador. Solo las fuentes utilizadas pueden figurar como respaldos. El profesional comprueba que el fragmento visible realmente respalde la afirmación.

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

Por investigación se permiten hasta 17 turnos, 22 llamadas de herramienta, diez vistas, 18 millones de caracteres de imagen y 110 segundos. La biblioteca admite hasta 120 fichas por catálogo y 80 emisiones para este piloto. Cada archivo admite hasta 16 MiB. Se devuelven como máximo dos peticiones de corrección de argumentos al agente. Una falla de acceso, representación o inferencia detiene la propuesta con un mensaje recuperable. Las referencias a documentos o emisiones se resuelven contra mapas efímeros de la ejecución.

## Qué puede verificarse

Para una diferencia numérica se comparan elemento, sector, magnitud, dirección, caras y etapa. Atributos ausentes o distintos bloquean la resta. Las medidas en mm, cm y m se convierten a micrómetros enteros. Una lectura de 1,20 m coincide con 1.200 mm. Los separadores ambiguos requieren confirmación. El cálculo no asigna tolerancias. El modelo sigue siendo responsable de interpretar las flechas y referencias visuales. Una clave válida acredita la página consultada, sin garantizar que el modelo leyó bien su contenido.

Un recorte aportado por el profesional es una selección humana. Luna recibe el recorte para inspección y puede solicitar el original. Cuando faltan coordenadas fiables, se abre la página completa. Una medida escrita por el usuario queda como declaración y no genera por sí sola respaldo gráfico.

## Respaldo sin red

`RDIF_AI=demo` aplica reglas locales y muestra IA simulada. La lectura depende de la huella SHA-256 del PDF sintético completo, su código y su revisión. Una copia distinta con el mismo nombre no obtiene las lecturas del ensayo. Las coordenadas provienen de las muestras generadas. El recorte manual puede abrirse y registrarse, pero este modo no interpreta nuevas imágenes. La búsqueda usa conceptos, sinónimos y compatibilidad de ubicación sobre el historial de la obra.

En un ensayo limpio, la muestra de arquitectura y la de estructuras difieren en 200 mm. La copia de detalle está borrosa y el marco tiene otro criterio. Cargar `fixtures/A-103-05.pdf` con código A-103 y revisión 05 actualiza la comparación. Los dos anchos del vano pasan a ser equivalentes. Revisa siempre el historial de la obra antes de repetir la escena, porque una emisión previa podría devolver una coincidencia.

## Actividad del agente

La interfaz pide al servidor una respuesta progresiva NDJSON. Cada evento muestra una operación que el servidor ya realizó. La última línea contiene la propuesta validada o un error recuperable. Los datos del catálogo de demostración no se entregan como respuesta al modelo. La huella del PDF solo permite ubicar el rectángulo conocido en el visor una vez que Luna ha abierto la página. Un recorte manual se identifica en la actividad. La vista de fuentes expone de manera destacada los avisos de ilegibilidad, incluso cuando el modelo clasificó la hoja como consultada. Los respaldos admitidos siguen limitados a las lecturas utilizadas.

## Comprobaciones

Las pruebas locales simulan el transporte del proveedor. Comprueban el envío de imágenes, la validación de referencias y el manejo de errores de acceso.

```bash
node --import tsx --test tests/analysis.test.ts tests/agent.test.ts
```

Para probar la lectura visual con el proveedor, configura el [entorno local](../AGENTS.md) y ejecuta `RDIF_AI=openai node --env-file=.env --import tsx tests/probe-luna.ts`. La prueba usa documentos ficticios y consume inferencia real. Con el proyecto compilado, `npm run e2e:luna` incluye la edición, las firmas y la exportación en el navegador.
