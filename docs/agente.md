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
| listar_documentos | Devuelve metadatos de la revisión vigente, claves temporales y hasta ocho fragmentos candidatos de los primeros seis documentos multipágina, priorizando las especificaciones, y hasta seis coincidencias en las primeras 24 láminas individuales. Las ampliaciones automáticas de códigos también consumen una vista. |
| consultar_referencias | Separa la biblioteca general de los planos y EETT. |
| abrir_par | Abre dos páginas en paralelo. Cada página y ampliación conserva su costo en vistas. |
| calcular_geometria | Calcula pendientes, desniveles, conversiones, perfiles y cabida según mediciones de fuentes abiertas. Los resultados dependen del alcance y las unidades transcritas. |
| abrir_pagina | Verifica una clave y página. PDF.js representa la página completa o el recorte elegido. El agente recibe una imagen PNG, su clave y hasta 7000 caracteres de apoyo. Los recortes omiten el texto externo. |
| buscar_en_documentos / buscar_partidas | Busca por contenido o partida en un documento elegido o en las primeras 24 revisiones vigentes. Devuelve hasta ocho candidatos. |
| consultar_indice / leer_texto_pagina | Recupera encabezados o texto auxiliar sin generar una cita. |
| ampliar_detalle | Recorta una zona de una lámina ya abierta y consume una vista. |
| comparar_especificaciones | Contrasta propiedades nominales de dos páginas abiertas. Normaliza grafías. La interpretación del material y el alcance requieren verificación. |
| buscar_rdi | Recupera datos acotados de emisiones de la obra. Una coincidencia no implica resolución. |
| comparar_cotas | Comprueba extremos, referencias y sumas de tramos por modelo y eje. Devuelve una comparación para el borrador y la segunda lectura. |
| comparar_medidas | Valida dos referencias abiertas, verifica atributos y normaliza las unidades en código. |
| preparar_borrador | Comprueba las claves, clasifica las páginas abiertas y devuelve una propuesta. No tiene acceso a firmas, folios ni escrituras SQL. |

Para reducir lo enviado al proveedor se transmite la [imagen de cada página pertinente](https://developers.openai.com/api/docs/guides/file-inputs) en la entrada inicial o en la salida de una herramienta. El PDF íntegro se mantiene en el servidor. Los textos de observación, metadatos, consultas previas seleccionadas y fragmentos recuperados, incluso de páginas candidatas, pueden salir al proveedor. Usa solamente datos ficticios o autorizados. El SDK trabaja con trazas desactivadas, `store: false` y sin registro del cliente HTTP. Las políticas de retención del proveedor se verifican por separado.

## Relato de terreno y búsqueda local

El profesional puede relatar un hallazgo, su ubicación y la decisión pendiente. Ejemplo «Al presentar el marco en el baño del segundo piso, el vano medido difiere del detalle de arquitectura. Quedó pendiente el pedido». El asistente conserva los códigos relacionados. Si falta una referencia decisiva debe pedirla en Información insuficiente. Una coincidencia respaldada se puede cerrar sin emisión. Verificar siempre las fuentes antes de aceptar la sugerencia.

Al cargar un PDF y bajo demanda para revisiones existentes, el servidor usa Poppler y una caché en memoria por contenido. Necesita pdftotext y pdftoppm en PATH. El OCR local en español intenta las dos primeras páginas sin texto por archivo. Puede faltar contenido por escaneo, extracción parcial o límites de tiempo. La búsqueda pondera términos, códigos, encabezados y vectores dispersos de familias de conceptos técnicos. La lista orienta la apertura visual y carece de valor probatorio por sí sola. Los resultados de texto consumen operaciones, las imágenes consumen también vistas. Al reiniciar se reconstruye la caché a demanda.

Para medir recuperación sin llamar a Luna ejecuta `npx tsx scripts/evaluate-retrieval.ts documento.pdf relatos.txt paginas.json`. Usa una línea por caso con número y espacio, y un arreglo JSON de listas de páginas físicas desde 1, por ejemplo `[[2],[7,8],[]]`. Una lista vacía excluye el caso del denominador. Comprueba separación y cobertura entre diez candidatos. Evalúa la interpretación y las citas aparte con el flujo real de investigación.

## Verificación antes de presentar una conclusión

El catálogo se ordena según códigos, términos del relato y familia de especialidad. Cuando hay archivos multipágina, el primer mensaje ya incluye el catálogo de obra, los resultados de búsqueda y el historial de emisiones. Las búsquedas en planos y documentos extensos se ejecutan en paralelo. Cuando la ventaja léxica es insuficiente, [MiniLM local](embeddings.md) puede reordenar los candidatos con vectores multilingües. El índice espacial agrupa texto y rótulos cercanos y propone hasta cuatro regiones por página. La posición sirve para ampliar, nunca para medir a escala. Si hay recorte se intenta OCR en español sin conexión. Las páginas rasterizadas pueden carecer de etiquetas nativas. El OCR por sí solo no acredita una lectura.

Las páginas comparten estadísticas de frecuencia dentro de cada grupo de búsqueda. Los términos poco frecuentes, los códigos próximos al nombre del elemento, las unidades y los encabezados de partidas ayudan a distinguir una lámina de detalle de una referencia secundaria. Se pondera el título y la especialidad sin excluir las coincidencias de los otros documentos. La posición en el grupo se traduce siempre a la página física de cada PDF antes de mostrarla o solicitarla.

Cuando el relato delimita el elemento y pide un contraste técnico, se pueden abrir en paralelo el plano y la página de especificaciones antes del primer turno. Se exige que ambos primeros candidatos tengan al menos dos términos literales y aventajen en un 20 % o más a cada competidor de su grupo. Se excluyen selecciones humanas, copias vinculadas y consultas de historial. Si hay duda, Luna conserva las herramientas para buscar y elegir páginas. La apertura anticipada consume una operación, las vistas y ampliaciones habituales, y queda registrada en Actividad. Un candidato puede descartarse. Su posición en la búsqueda no acredita una lectura.

Las imágenes representadas se reutilizan en memoria hasta 40 entradas o 24 millones de unidades de caché. El PDF debe volver a obtenerse con permiso de obra antes de consultar la caché. El contenido, página y recorte determinan la entrada. El resultado de OCR se guarda temporalmente por hash de imagen. Las lecturas locales se descartan al reiniciar.

Luna formula la propuesta y el servidor valida claves, unidades, recintos y referencias. La segunda lectura recibe las vistas originales resueltas por las claves exactas de las citas utilizadas, en el mismo orden, incluidas sus ampliaciones. Si falta respaldo para una lectura, la propuesta queda en revisión. Los cálculos solo sirven de apoyo si sus vistas se citan. Para una aclaración o una RDI nueva, otra solicitud al mismo modelo recibe el relato, las afirmaciones y las imágenes ya consultadas de las fuentes utilizadas. No recibe la etiqueta de decisión original ni herramientas. Confirma cada lectura, el alcance, los cálculos y el estado. Esta solicitud consume tiempo y puede generar cargos adicionales, pero reutiliza las vistas y no abre archivos nuevos. El límite total sigue siendo de 110 segundos. Una segunda lectura del mismo modelo puede compartir errores con la primera y no sustituye la revisión profesional.

- **Consulta resuelta** requiere una aclaración respaldada sin decisión pendiente.
- **Nueva RDI sugerida** requiere una discrepancia o definición pendiente respaldada. El profesional comprueba la propuesta.
- **Información insuficiente** identifica el contexto faltante. **RDI similar existente** permite revisar un antecedente. Estos dos estados no afirman una resolución ni pasan por una segunda inferencia.
- **Revisión necesaria** conserva las páginas como consultadas, sin convertirlas en respaldos del borrador. Aparece si la segunda lectura falla o discrepa, o se agotan las correcciones después de haber abierto fuentes. Se puede aportar contexto o volver a investigar. **Investigación incompleta** avisa de una interrupción sin propuesta.

## Límites y recuperación

Cada investigación aborda una observación. El agente selecciona antecedentes para responderla. Puede omitir documentos relevantes y no realiza una auditoría exhaustiva de la obra. Una referencia válida identifica una página consultada. El profesional debe comprobar que la página respalde la lectura.

Si el agente no consigue terminar dentro de los límites y no hay un resultado parcial recuperable, la interfaz muestra **Investigación incompleta**, el motivo y una acción sugerida. Se conserva la observación. El intento incompleto no genera una propuesta ni modifica los campos del borrador. Si todavía hay un resultado anterior, aparece identificado como tal. Al editar el contexto se invalida el resultado anterior porque cambia la consulta.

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

## Interpretación de cotas

Para ventanas y puertas, medidas interiores o exteriores y cadenas de cotas, Luna registra por fuente el elemento, sector, etapa, eje, magnitud, caras, extremos y valor con unidad. Solo se contrastan lecturas homólogas. Un recorte y su original cuentan como una sola página. Si se consultan las medidas generales de varios modelos de ventana, se requieren ambos ejes de cada modelo.

El antepecho llega del piso al borde inferior del elemento. La altura del elemento se mide entre sus bordes. La altura total desde piso alcanza el borde superior. Una dimensión del elemento solo se identifica como medida de fabricación cuando la fuente lo indica. La luz interior excluye los espesores de borde.

En una cadena, cada tramo debe comenzar donde termina el anterior. El servidor convierte las longitudes a nanómetros enteros, comprueba cada acumulada impresa desde el origen y contrasta la suma completa con el total. También verifica que la medida elegida coincida con la suma entre sus dos extremos. Ante un salto, una unidad ambigua, un total ausente o una suma incompatible pide releer el detalle. Si persiste la incertidumbre, corresponde pedir el dato faltante o dejar la investigación en revisión. No se ajustan valores ni se deducen tolerancias.

En algunos cuadros de ventanas con texto vectorial, la posición y orientación de los rótulos permiten localizar dos parciales y un total junto a un código único. Estos indicios permiten rechazar una transcripción incompatible. La geometría de los píxeles nunca determina la medida ni la unidad. Las láminas escaneadas, las disposiciones distintas y los rótulos ambiguos dependen de la lectura visual. La detección de cadenas en estos casos no está garantizada.

El servidor incorpora las medidas comprobadas al resumen y a la tabla de fuentes. Un segundo lector recibe las imágenes originales, referencias, composición y diferencias, y debe confirmar las lecturas y el cálculo antes de aceptar la conclusión. Las pruebas de regresión se ejecutan con `node_modules/.bin/tsx --test tests/dimensions.test.ts` y usan archivos sintéticos y un proveedor simulado.

## Recortes adjuntos al borrador

Al investigar un plano, Luna puede aprovechar la ampliación automática o abrir un detalle específico. El segundo lector indica por separado si la última imagen de cada fuente permite ver el elemento y las cotas que respaldan la conclusión. Solo se adjuntan los recortes de fuentes utilizadas con una conclusión validada y una confirmación visual positiva. Una referencia de página puede seguir siendo válida aunque el recorte sea insuficiente.

Para las consultas técnicas, el buscador separa el cajetín cuando identifica su encabezado y campos alineados. Si la consulta es sobre el propio cajetín, lo conserva. La pertinencia se comprueba de nuevo al abrir la vista. Una mención solo en el índice del plano no respalda un detalle constructivo. En láminas sin texto legible, los dos lectores siguen siendo necesarios.

El encuadre se adapta a filas de leyenda, llamadas de detalle y elevaciones contiguas. Cuando un valor confirmado coincide con un rótulo horizontal o vertical completo dentro del recorte, la aplicación puede señalarlo en naranja en la tarjeta, el visor y el anexo. El marco rodea el rótulo y no mide distancias. Se omite si la lectura no se localiza de forma fiable. Ninguna marca altera el original o las imágenes de verificación.

Al aceptar la propuesta, el borrador guarda el identificador de la revisión, la página, las coordenadas normalizadas desde la esquina superior izquierda y la marca de adjunto. El servidor comprueba que el respaldo coincida con la investigación o la versión anterior. El botón «Ampliar» centra el visor en la zona citada. El enlace del documento permite revisar la lámina completa.

La vista previa y el PDF emitido reproducen la zona desde el archivo de la revisión citada. Los recortes forman un anexo que se conserva al usar una portada de empresa. Si no se puede recuperar un recorte adjunto, la emisión se detiene. Los documentos ya emitidos permanecen intactos. La aplicación no agrega recortes retroactivamente a investigaciones anteriores.

## Coherencia y reconexión

Identificar un conflicto documentado requiere una definición y no equivale a resolverlo. Si el estado de cierre contradice el resumen o las lecturas nominales, se pide una corrección. Las cotas parciales deben comprobarse contra sus líneas de referencia. La posición de un rótulo orienta la lectura y no acredita dimensiones.

La transmisión incluye señales de actividad cada diez segundos. Si se pierde la respuesta final, el navegador vuelve a consultar la ficha durante unos segundos y solo recupera el resultado con el identificador de ese intento, usuario y obra. Esta comprobación no genera otra inferencia. Si no lo encuentra, actualiza la ficha antes de repetir la investigación.

## Contexto, decisión y tiempos

En **Aportar contexto** conserva la observación y agrega la aclaración. El separador reconoce consecuencias como un pedido detenido y precisiones breves del mismo asunto. Los incidentes de otros recintos y las fallas independientes deben permanecer separados.

Con varios documentos o un PDF de varias páginas, Luna precarga el catálogo y el historial. Los códigos de elemento, un recorte o una descripción suficientemente localizada permiten pasar al contraste de originales. Ante varios modelos de ventana o elementos de hormigón, una comprobación local puede pedir el dato que los distingue. En otros casos la evaluación inicial del alcance consume una operación y consulta hasta 14 extractos durante un máximo de 15 segundos. Las alternativas deben corresponder a elementos comparables. Si solo hay valores, rótulos o alternativas sin respaldo textual, continúa investigando. Los extractos orientan la búsqueda y carecen de valor probatorio.

Al agregar una respuesta al final del relato, la ficha conserva la última pregunta, la observación previa y el dato añadido. Si se sustituye la observación se descarta esa memoria. Luna recibe la aclaración y debe consultar las páginas antes de volver a pedir información. La búsqueda conserva en memoria hasta 256 listas de resultados léxicos por huella del texto del grupo de páginas, consulta y límite. Cada intento vuelve a leer los documentos autorizados y vigentes. Tras una aclaración se combinan las coincidencias previas con las del nuevo dato, dando prioridad a este último sin repetir el reordenamiento semántico inicial. Las vistas y verificaciones siguen sujetas a los mismos límites.

La segunda lectura de una conclusión o propuesta exige fidelidad al relato y alcance definido. Si identifica varios candidatos pendientes, vuelve a solicitar contexto. Si detecta hechos atribuidos al profesional sin respaldo, retiene la propuesta para revisión. La creación manual sigue disponible. Las evaluaciones semánticas son probabilísticas y requieren revisión humana.

El verificador separa la evidencia, la existencia de una solución respaldada y la necesidad de solicitar definición. Una diferencia legible con decisión pendiente puede originar una RDI sin conocer la solución. Una lectura dudosa o un desacuerdo con el análisis inicial deja la ficha en revisión. Para discrepancias simples se piden en la consulta las dos alternativas y el origen de cada una. El servidor comprueba explícitamente los dos grados de hormigón o códigos de interruptor cuando las lecturas empleadas muestran exactamente dos valores. La propuesta requiere revisión humana.

Abre **Actividad de la investigación** para ver los tiempos en el servidor de ese intento. Se miden la búsqueda, la recuperación y representación de páginas, el OCR, las solicitudes a Luna y la segunda lectura. La clasificación de los turnos de Luna se basa en la disponibilidad de imágenes y en la herramienta solicitada. La etapa de propuesta incluye el turno completo que devuelve el borrador. No hay acceso al tiempo interno de razonamiento separado del transporte. El total va desde la entrada al investigador hasta el resultado y excluye la carga inicial de la obra, la persistencia posterior y el viaje al navegador. Las etapas pueden solaparse. Apertura anticipada incluye recuperación, renderizado y OCR, por lo que no se suma de nuevo a estas etapas. Los tiempos se guardan con el resultado, sin contenido de los mensajes ni secretos en las métricas. Los resultados antiguos no tienen desglose. Al precargar catálogo e historial, ambas herramientas se retiran de los turnos posteriores.

Las solicitudes idénticas de documento, página y recorte en un mismo turno de Luna comparten una única vista y una única clave. En el siguiente turno, una nueva apertura explícita cuenta de nuevo y mantiene su clave. Solo se vinculan la página y un detalle inequívoco de la misma revisión y página. Dos zonas distintas, descartadas o bloqueadas no se sustituyen entre sí. El visor distingue los recortes del profesional de las ampliaciones del agente.

## Precisión de la consulta y lectura del visor

Antes de la segunda lectura, el servidor contrasta calificadores como «máximo», «mínimo» y tolerancias con la cifra impresa por cada fuente. Una cifra nominal en un plano y un límite en las EETT no se pueden presentar como dos límites idénticos. El control local cubre magnitudes literales con texto reconocible. Los escaneos y variantes de redacción requieren comprobación visual. Se incorporan las referencias faltantes de las fuentes utilizadas en la pregunta y se contrasta la versión resultante con los originales. Para informar que dos ventanas intercambian dimensiones, deben coincidir de forma cruzada las dos parejas completas, convertidas a unidades comunes.

El visor y las miniaturas pueden aprovechar las imágenes de la investigación. Cada solicitud se autoriza en la obra y se comprueba la huella del PDF, la página y el recorte. El servidor nunca genera nuevas vistas por esta vía. Si falta una imagen o el visor necesita navegar por varias páginas, recibe el PDF normal. El modo rápido de ampliación combina la hoja con el detalle de mayor resolución. En móvil solo se monta la comparación activa. Los rótulos verticales casi ortogonales se encuadran según su dirección real y la rotación de la página. Los marcos no se usan para inferir medidas.

## Comparación de propiedades y alcance de la pregunta

La herramienta distingue la misma notación, una equivalencia comprobada, una diferencia, una lectura incompleta y un dato por revisar. Las longitudes se convierten a nanómetros enteros cuando hay una sola medida por lado y la referencia es compatible. Los códigos conservan sus dígitos. Un valor sin unidades, una tolerancia o un cambio de material requieren revisión específica. La posición de una capa puede aportar contexto al evaluar un espesor. No se descarta si también se pide contrastar su posición o si se observa una inversión sobre el mismo soporte.

La propuesta conserva la consecuencia operativa informada en terreno. Los valores coincidentes permanecen en los respaldos y se priorizan las diferencias en la pregunta. El segundo lector recibe los originales, los atributos completos y la redacción resultante. Puede detener tanto una sugerencia de RDI como una aclaración. El folio y las firmas pertenecen al flujo de revisión de la aplicación.
