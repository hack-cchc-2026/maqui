# Investigación técnica de RDI Facil

## Cómo pasa una observación a propuesta

1. El servidor delimita la entrada en `server/topics.ts` antes de llamar al proveedor. Extrae ubicación, elemento y especialidades cuando los reconoce. Una cabecera de ubicación explícita puede aplicarse a varias frases. Una ubicación propia de un problema se mantiene en él. Cada caso recibe su identificador persistente en la obra.
2. El profesional puede editar la observación de una tarjeta. Para corregir una separación dudosa, deja un solo problema por tarjeta y abre una nueva investigación si falta alguno. La separación inicial usa reglas lingüísticas locales, incluso con Luna conectado. Puede fallar si faltan puntuación o referencias explícitas. Verifica el alcance antes de redactar.
3. La API obtiene las revisiones vigentes y las RDI emitidas de la obra autenticada. Cada petición de investigación trabaja sobre un caso. El servidor comprueba permisos al recuperar los archivos y valida las referencias antes de guardar el resultado. Una investigación tardía se invalida si el caso se cierra o cambia la observación.
4. La propuesta contiene resultado, interpretación, pregunta, datos pendientes, fuentes y actividad completada. El profesional revisa el borrador al crearlo y puede editarlo antes de firmar. Solo las fuentes utilizadas pueden figurar como respaldos. El profesional comprueba que el fragmento visible realmente respalde la afirmación.
5. **Crear RDI** guarda el borrador a partir del intento verificado. Si se acaba de crear, tiene los campos de firma completos y conserva respaldos vigentes, se abre **Confirmar firma**. Terreno puede enviarlo a Oficina Técnica y Oficina Técnica a Administración. **Revisar borrador** o cerrar el diálogo conserva el borrador sin firmar. Administración puede derivar su propio borrador a Oficina Técnica para la primera revisión. Reabrir un borrador existente o crearlo manualmente no inicia una firma.

## Guía de redacción de RDI

El servidor carga [la skill de redacción](../skills/rdi-obra/SKILL.md) en cada investigación con Luna. La guía recoge patrones de una muestra de formularios de obra. No constituye una norma chilena ni entrena los pesos del modelo. Los originales y el informe de revisión se mantienen fuera del repositorio. Para distribuir la aplicación, conserva el archivo de la guía en la raíz del proyecto bajo `skills/rdi-obra/`. Si falta, el análisis comunica el problema y queda disponible la redacción manual.

A.4 se redacta en tercera persona. «Se observó» introduce un contraste verificable y «Se informó» atribuye una consecuencia de terreno. El texto de entrada y los pendientes se conservan en la investigación. El borrador y las plantillas de empresa usan la descripción técnica. La segunda lectura sigue recibiendo las fuentes originales, sus notas y los criterios de medición.

La guía distingue materia, antecedentes, consulta, información pendiente y fuentes. Separa solicitudes, respuestas y distribución. Ante un título heredado o dos ubicaciones incompatibles pide verificar la identificación. Una alternativa planteada en terreno requiere evaluación. Si las medidas resultan equivalentes, la persona puede aceptar la aclaración y cerrar sin emitir.

La herramienta de borrador exige una materia de hasta 110 caracteres y una sola pregunta entre signos de interrogación. Al pulsar **Crear RDI**, el servidor incorpora el resultado verificado del intento seleccionado. Volver a investigar actualiza los resultados y mantiene intactos los campos y respaldos del borrador existente.

Las pruebas de `tests/agent.test.ts` usan el SDK con un proveedor simulado local. Comprueban el envío de la guía con y sin plantilla, las correcciones de materia y pregunta, y la conservación del asunto manual. La evaluación con el modelo conectado requiere autorización y casos independientes de la muestra.

## Redacción según la obra

La [plantilla de empresa](pdf.md#plantilla-de-empresa) es opcional. El servidor añade a las instrucciones base una pauta de estilo, los nombres de los campos elegidos de un catálogo fijo y una indicación de brevedad si el espacio de la consulta es reducido. El PDF, su nombre y sus textos quedan fuera de la petición a Luna. La plantilla no entra en el catálogo de evidencia y no consume vistas documentales. La simulación local permite verificar el formato del PDF, pero no evalúa el estilo del modelo.

La aplicación completa los nombres, fechas, folio y firmas desde el flujo autorizado. Las pautas de formato mantienen los requisitos de evidencia y revisión. Cada empresa debe revisar la adecuación del texto a su práctica antes de emitir.

## Razonamiento y consumo por investigación

Luna solicita `reasoning.effort = high` en cada turno de investigación y en la aclaración opcional de contexto. El servidor elige el esfuerzo de la segunda lectura tras validar la propuesta y las fuentes utilizadas. Para dejar margen al razonamiento, los topes de salida son 2.048 tokens en contexto, 4.600 por turno del agente y 4.096 en verificación. Se mantienen los límites de tiempo y de vistas documentales.

### Esfuerzo de la verificación

- **Medio** (`medium`) para el contraste de una propiedad nominal explícita en dos documentos vigentes. Por ejemplo, un código, un grado, un material, un diámetro o un espesor. La lectura debe tener respaldo local en el texto de la página o en los rótulos del detalle. Una altura simple entre plano y especificación requiere además una única cota vertical identificable sobre el nivel de referencia.
- **Alto** (`high`) por defecto, incluidas normas, exigencias condicionadas, título frente al cuerpo de una partida, varias propiedades, cadenas de cotas, recortes manuales, comparaciones corregidas y fuentes de lectura incierta. Si el agente cita dos valores sin crear una comparación estructurada o falta algún otro requisito para el nivel medio, se conserva el alto.
- Ambos niveles reciben los mismos originales y aplican los mismos controles. Una lectura independiente que discrepa o falla deja el caso pendiente. La aplicación no repite la solicitud con otro esfuerzo para buscar una aprobación. El límite de dos correcciones y el de diez vistas se mantienen.

La actividad indica el esfuerzo solicitado para la segunda lectura. El registro técnico `finding.usage.calls[].effort` distingue el nivel de cada llamada, incluidos los reintentos. El valor general `mixed` indica que se combinaron los dos niveles. En registros antiguos puede faltar el detalle por llamada.

En **Actividad de la investigación** se muestran las llamadas y el consumo del intento actual. La app guarda `finding.usage` junto al resultado, con entrada, salida, total y el detalle de cada envío. Incluye las correcciones del borrador y los reintentos HTTP. En los intentos nuevos, `calls[].durationMs` mide cada envío hasta leer el cuerpo de la respuesta o el fallo de transporte. Ese tiempo ya está incluido en la etapa correspondiente. Las operaciones locales de búsqueda, OCR y medición no suman tokens por sí mismas. Los datos que Luna recibe en turnos posteriores sí cuentan según el proveedor.

- La entrada incluye la parte en caché y la salida incluye el razonamiento. No vuelvas a sumar esos valores. Cuando falta el detalle se registra como desconocido.
- Si una solicitud no devuelve uso verificable, la cifra visible es parcial. Si ninguna devuelve datos se indica que no hay información de consumo. Una aclaración enteramente local tiene cero llamadas.
- Cada nueva investigación o reintento manual tiene su propio conteo. El resultado más reciente sustituye al anterior. En producción también queda una línea `RDIF Luna` con evento `usage` por intento, incluidos fallos, mientras se conserven los registros del servicio. Solo incluye una referencia aleatoria y métricas técnicas. No registra prompts, documentos ni claves.
- Las investigaciones anteriores a esta medición no contienen totales recuperables en la app. Para estimar un costo, usa las tarifas de la pasarela y su política de caché. Si se factura por millón, multiplica la entrada sin caché, la entrada en caché y la salida por sus respectivas tarifas, suma los tres importes y divide por un millón.

## Luna conectado

`RDIF_AI=openai` habilita un agente especializado del [Agents SDK de TypeScript](https://developers.openai.com/api/docs/guides/agents/sdk). Usa `OpenAIResponsesModel` con el modelo indicado en `OPENAI_MODEL`, cuyo valor por defecto es [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna). Requiere `OPENAI_API_KEY` privada del servidor. Configura `OPENAI_BASE_URL` únicamente para un destino autorizado compatible con Responses, herramientas estrictas e imágenes. Una caída no activa la simulación.

Las [herramientas del SDK](https://openai.github.io/openai-agents-js/guides/tools/) se limitan a las siguientes operaciones.

| Herramienta | Alcance |
| --- | --- |
| listar_documentos | Devuelve metadatos de la revisión vigente, claves temporales y hasta ocho fragmentos candidatos de los primeros seis documentos multipágina, priorizando las especificaciones, y hasta seis coincidencias en las primeras 24 láminas individuales. Las ampliaciones automáticas de códigos también consumen una vista. |
| consultar_referencias | Separa la biblioteca general de los planos y EETT. |
| abrir_par | Abre dos páginas en paralelo. Cada página y ampliación conserva su costo en vistas. |
| anotar_evidencia | Propone hasta seis marcas numeradas en una ampliación ya abierta. Vincula cada marca a un rótulo situado en el plano o a una zona relativa del recorte. Los rótulos repetidos se distinguen por posición. |
| calcular_geometria | Calcula pendientes, desniveles, conversiones, perfiles y cabida según mediciones de fuentes abiertas. Los resultados dependen del alcance y las unidades transcritas. |
| abrir_pagina | Verifica una clave y página. PDF.js representa la página completa o el recorte elegido. El agente recibe una imagen PNG, su clave y hasta 7000 caracteres de apoyo. Los recortes omiten el texto externo. |
| buscar_en_documentos / buscar_partidas | Busca texto y numerales en una revisión o en hasta 24 fichas ordenadas por pertinencia. Devuelve hasta ocho páginas candidatas. |
| buscar_elementos | Prioriza planos, modelos y códigos de elementos, respetando los límites del cajetín. |
| buscar_propiedades | Pondera coincidencias de material, grado, código, medida y unidad. |
| buscar_aclaraciones | Localiza posibles respuestas de licitación para que Luna lea la página original. |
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

Al cargar un PDF y bajo demanda para revisiones existentes, el servidor usa Poppler y una caché en memoria por contenido. Necesita pdftotext y pdftoppm en PATH. El OCR local en español intenta las dos primeras páginas sin texto por archivo. Puede faltar contenido por escaneo, extracción parcial o límites de tiempo. La búsqueda pondera términos, códigos, encabezados y vectores dispersos de familias de conceptos técnicos. La lista orienta la apertura visual y carece de valor probatorio por sí sola. Los resultados de texto consumen operaciones, las imágenes consumen también vistas. La caché en memoria se reconstruye a demanda.

### Índice de revisiones y respuestas de licitación

Al subir o sustituir un PDF en la instalación local, el servidor conserva el texto extraído por página, la marca de OCR y listas de términos normalizados de partidas, elementos y propiedades. La migración 007 guarda este índice comprimido en PGlite, en la misma transacción del documento. Las consultas comprueban membresía, obra, vigencia, revisión, versión del formato y huella SHA-256 del archivo. Las etiquetas se leen del catálogo actual. Borrar el PDF elimina el índice asociado. La instalación con PostgreSQL remoto mantiene la búsqueda en memoria. Una revisión sin índice utilizable se busca a partir del PDF autorizado.

La selección inicial busca en paralelo la partida, el detalle y posibles respuestas de licitación. Las respuestas se localizan por título o tipo y mediante señales de foro en otros antecedentes administrativos. Una coincidencia de elemento, modelo, partida o material distintivo permite proponer la página para lectura visual. Las fechas y las unidades por sí solas son insuficientes. Un PDF sin texto, una respuesta en otra página, abreviaturas o una clasificación imprecisa pueden impedir que se encuentre. Verifica los originales cuando la cobertura sea parcial.

Se abren hasta dos páginas de posibles aclaraciones dentro del límite común de diez vistas. El agente indica si la respuesta afecta al caso y justifica cualquier descarte. El revisor recibe también las vistas descartadas como contexto y puede bloquear la propuesta. Si quedan más candidatas o falta abrir alguna, el resultado queda pendiente de comprobación. Encontrar una pregunta de un oferente no acredita la respuesta del mandante.

Para casos simples con las dos fuentes ya abiertas, Luna recibe instrucciones más cortas y el catálogo sin repetir los fragmentos aportados en las vistas. En geometría conserva la guía completa. En cuadros de ventanas identificadas con cadenas verticales visibles se usa una fila por modelo y página. Se comprueban los mismos ejes, bordes, etapas, parciales y suma total antes de la revisión independiente. En recepción de materiales una coincidencia de espesores se limita al alcance documental y conserva la revisión pendiente de la partida.

Para medir recuperación sin llamar a Luna ejecuta `npx tsx scripts/evaluate-retrieval.ts documento.pdf relatos.txt paginas.json`. Usa una línea por caso con número y espacio, y un arreglo JSON de listas de páginas físicas desde 1, por ejemplo `[[2],[7,8],[]]`. Una lista vacía excluye el caso del denominador. Comprueba separación y cobertura entre diez candidatos. Evalúa la interpretación y las citas aparte con el flujo real de investigación.

## Verificación antes de presentar una conclusión

El catálogo se ordena según códigos, términos del relato y familia de especialidad. Cuando hay archivos multipágina, el primer mensaje ya incluye el catálogo de obra, los resultados de búsqueda y el historial de emisiones. Las búsquedas en planos y documentos extensos se ejecutan en paralelo. Cuando la ventaja léxica es insuficiente, [MiniLM local](embeddings.md) puede reordenar los candidatos con vectores multilingües. El índice espacial agrupa texto y rótulos cercanos y propone hasta cuatro regiones por página. La posición sirve para ampliar, nunca para medir a escala. Si hay recorte se intenta OCR en español sin conexión. Las páginas rasterizadas pueden carecer de etiquetas nativas. El OCR por sí solo no acredita una lectura.

Las páginas comparten estadísticas de frecuencia dentro de cada grupo de búsqueda. Los términos poco frecuentes, los códigos próximos al nombre del elemento, las unidades y los encabezados de partidas ayudan a distinguir una lámina de detalle de una referencia secundaria. Se pondera el título y la especialidad sin excluir las coincidencias de los otros documentos. La posición en el grupo se traduce siempre a la página física de cada PDF antes de mostrarla o solicitarla.

Cuando el relato delimita el elemento y pide un contraste técnico, se pueden abrir en paralelo el plano y la página de especificaciones antes del primer turno. Se exige que ambos primeros candidatos tengan al menos dos términos literales y aventajen en un 20 % o más a cada competidor de su grupo. Se excluyen selecciones humanas, copias vinculadas y consultas de historial. Si hay duda, Luna conserva las herramientas para buscar y elegir páginas. La apertura anticipada consume una operación, las vistas y ampliaciones habituales, y queda registrada en Actividad. Un candidato puede descartarse. Su posición en la búsqueda no acredita una lectura.

Las imágenes representadas se reutilizan en memoria hasta 40 entradas o 24 millones de unidades de caché. El PDF debe volver a obtenerse con permiso de obra antes de consultar la caché. El contenido, página y recorte determinan la entrada. El resultado de OCR se guarda temporalmente por hash de imagen. Las imágenes temporales se descartan al reiniciar. El índice local por revisión se conserva.

Luna formula la propuesta y el servidor valida claves, unidades, recintos y referencias. La segunda lectura recibe las vistas originales resueltas por las claves exactas de las citas utilizadas, en el mismo orden, incluidas sus ampliaciones. Si falta respaldo para una lectura, la propuesta queda en revisión. Los cálculos solo sirven de apoyo si sus vistas se citan. Para una aclaración o una RDI nueva, otra solicitud al mismo modelo recibe el relato, las afirmaciones y las imágenes ya consultadas de las fuentes utilizadas. No recibe la etiqueta de decisión original ni herramientas. Confirma cada lectura, el alcance, los cálculos y el estado. Esta solicitud consume tiempo y puede generar cargos adicionales, pero reutiliza las vistas y no abre archivos nuevos. El límite total es de 180 segundos. Una segunda lectura del mismo modelo puede compartir errores con la primera y no sustituye la revisión profesional.

Para la segunda lectura se mantiene el detalle alto y se conservan el texto nativo y el OCR. Mientras Luna analiza las vistas iniciales, el servidor prepara copias en memoria solo para ese intento. La verificación espera la propuesta validada y usa únicamente las vistas citadas. En las imágenes PNG grandes, el servidor comprueba el contorno píxel a píxel. Puede retirar márgenes completamente blancos y opacos si ahorra al menos un 12 % de superficie, dejando hasta 16 píxeles de margen alrededor de las marcas. No reescala, recolorea ni aplica umbrales de gris. Si la imagen tiene transparencia, el encuadre resultaría demasiado estrecho o falla la operación, usa la original. El visor, el PDF final, las coordenadas y la primera lectura conservan las imágenes originales.

Cuando dos afirmaciones citan exactamente la misma página escrita en un intento, el revisor puede recibir una sola copia de la imagen, el texto y el OCR, con una referencia explícita para la segunda cita. Cada afirmación necesita su propio dictamen. Los planos, los recortes y las revisiones distintas se mantienen separados. Un resultado incompleto queda pendiente de revisión. No se reutilizan decisiones de otros intentos.

- **Consulta resuelta** requiere una aclaración respaldada sin decisión pendiente.
- **Nueva RDI sugerida** requiere una discrepancia o definición pendiente respaldada. El profesional comprueba la propuesta.
- **Información insuficiente** identifica el contexto faltante. **RDI similar existente** permite revisar un antecedente. Estos dos estados no afirman una resolución ni pasan por una segunda inferencia.
- **Revisión necesaria** conserva las páginas como consultadas, sin convertirlas en respaldos del borrador. Aparece si la segunda lectura falla o discrepa, o se agotan las correcciones después de haber abierto fuentes. Se puede aportar contexto o volver a investigar. **Investigación incompleta** avisa de una interrupción sin propuesta.

### Alturas y ampliaciones

Para contrastar una altura en corte o elevación, Luna conserva el nivel de origen, la cota vertical y el borde superior de la misma vista. Se normalizan coma y punto decimales, unidades métricas y notaciones como `2 (m)`. Una cifra sin unidad puede completarse con la lectura ya comparada de esa misma fuente si concuerda. Una conversión como `200 cm` para un rótulo `2.00` necesita respaldo de la unidad en esa vista. No se deduce la escala a partir de lo que escribió el profesional ni de la otra fuente.

Si una ampliación automática posterior corta el nivel o pierde el elemento, se conserva el detalle completo de la misma página cuando contiene la misma cota en la misma posición y una referencia inequívoca. Los recortes parciales quedan como consultas. No se sustituye una selección humana, una fuente descartada ni una dimensión de otra zona. El segundo lector recibe la página y el detalle completo, sin las pistas del primer lector. Debe confirmar la vista, los extremos, la cifra y la legibilidad antes de respaldar la propuesta.

Cada rechazo genera un evento técnico `validation` en el registro del servidor, asociado a la referencia del intento y a la etapa. Por ejemplo, `height_comparison_mismatch` indica que la lectura citada difiere de la comparada, `height_unit` que falta una unidad válida y `review_axis` que la lectura independiente no confirmó el eje vertical. Los registros técnicos omiten textos, identificadores de documentos, medidas y datos de usuario. El contador `rejection` identifica el rechazo que consume el presupuesto. El primero y el segundo permiten corregir. El tercero detiene el intento y conserva las vistas consultadas con el último aviso si hay evidencia abierta. El reintento inicia una investigación independiente.

### Anotaciones verificadas

Si varios textos ocupan casi la misma posición, el servidor agrupa la zona y avisa a ambos lectores. Una edición del plano puede dejar un rótulo oculto en la capa de texto. En ese caso se contrasta lo visible en cada posición con el relato y se desactivan los resaltados automáticos por coincidencia de texto. Si las lecturas discrepan, la propuesta queda pendiente de revisión.

Luna puede encuadrar discrepancias en rojo, dudas en ámbar e indicar referencias con flechas azules. Cada número tiene una leyenda. La segunda lectura contrasta los originales limpios y luego coteja la copia numerada con la ampliación de la misma revisión. La copia cuenta para el presupuesto de imágenes codificadas. No abre otra página ni sustituye el respaldo.

Para adjuntar el conjunto se exige una lectura concordante, un recorte legible y un voto favorable inequívoco por cada número. Si la anotación falla, puede conservarse el recorte limpio confirmado. El visor y el anexo reproducen las mismas coordenadas. Guardar un recorte manual oculta las marcas automáticas sin alterar el PDF original ni iniciar otra investigación.

## Límites y recuperación

Cada investigación aborda una observación. El agente selecciona antecedentes para responderla. Puede omitir documentos relevantes y no realiza una auditoría exhaustiva de la obra. Una referencia válida identifica una página consultada. El profesional debe comprobar que la página respalde la lectura.

Si el agente no consigue terminar dentro de los límites y no hay un resultado parcial recuperable, la interfaz muestra **Investigación incompleta**, el motivo y una acción sugerida. Se conserva la observación. El intento incompleto no genera una propuesta ni modifica los campos del borrador. Si todavía hay un resultado anterior, aparece identificado como tal. Al editar el contexto se invalida el resultado anterior porque cambia la consulta.

| Límite por intento | Qué cuenta | Cómo continuar |
| --- | --- | --- |
| 10 vistas | Cada apertura válida por el agente, incluida una página repetida o un recorte. La vista 11 se detiene antes de leer el archivo. | Indica el código, la revisión, la página y el sector. Puedes abrir el PDF manualmente para localizar el detalle. |
| 22 operaciones | Llamadas a herramientas, incluidas consultas a catálogos, verificaciones y llamadas que requieran corrección. | Separa los problemas y compara un elemento cada vez. |
| 17 turnos | Interacciones del agente con el modelo. | Reduce la consulta a una pregunta concreta. |
| 18.000.000 de caracteres | Suma de las imágenes codificadas para enviarlas al modelo. No equivale al tamaño de los PDF. | Señala el detalle mediante un recorte o limita las láminas de interés. |
| 180 segundos | Duración total de la investigación, incluida la segunda lectura. | Si ya había propuesta, comprueba si está disponible el reintento de verificación. |
| 18 segundos | Tiempo de una operación de herramienta. | Abre la lámina en el visor para comprobar que se pueda leer. |
| 60 segundos | Tiempo por solicitud de investigación al proveedor. La consulta breve de contexto conserva 15 segundos. | Espera un momento y reintenta. |
| 75 segundos | Segunda lectura independiente, limitada también por el tiempo restante de la investigación. | Usa **Reintentar verificación** si aparece. |
| 210 segundos | Espera del navegador durante el análisis. | Si se interrumpe la conexión se comprueba el resultado del mismo intento. |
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

El recorte guardado desde el visor es una selección humana para el documento. Se conserva separado del encuadre de Luna y no inicia una investigación. La API de análisis admite una región solo cuando se solicita explícitamente una investigación con ese dato. Cuando faltan coordenadas fiables, se abre la página completa. Una medida escrita por el usuario queda como declaración y no genera por sí sola respaldo gráfico.

## Trabajo sin red

Al arrancar con `npm run local:offline`, la obra conserva los PDF cargados y la búsqueda de RDI previas. Se puede consultar el visor y redactar manualmente. La aplicación informa si hay que revisar los documentos a mano. No atribuye lecturas automáticas a los archivos de la obra.

## Escenarios de prueba aislados

En las pruebas con ejemplos, el ejecutor activa la IA simulada. La lectura depende de la huella SHA-256 del PDF sintético completo, su código y su revisión. Una copia distinta con el mismo nombre no obtiene las lecturas del ensayo. Las coordenadas provienen de las muestras generadas. El recorte manual puede abrirse y registrarse, pero este modo no interpreta nuevas imágenes. La búsqueda usa conceptos, sinónimos y compatibilidad de ubicación sobre el historial de la obra.

En un ensayo limpio, la muestra de arquitectura y la de estructuras difieren en 200 mm. La copia de detalle está borrosa y el marco tiene otro criterio. Cargar `fixtures/A-103-05.pdf` con código A-103 y revisión 05 actualiza la comparación. Los dos anchos del vano pasan a ser equivalentes. Revisa siempre el historial de la obra antes de repetir la escena, porque una emisión previa podría devolver una coincidencia.

## Actividad del agente

La interfaz pide al servidor una respuesta progresiva NDJSON. Cada evento muestra una operación que el servidor ya realizó. La última línea contiene la propuesta validada o un error recuperable. Los datos del catálogo de demostración no se entregan como respuesta al modelo. La huella del PDF solo permite ubicar el rectángulo conocido en el visor una vez que Luna ha abierto la página. El visor identifica el recorte manual en la miniatura y el borrador registra los cambios de encuadre en su historial. La vista de fuentes expone de manera destacada los avisos de ilegibilidad, incluso cuando el modelo clasificó la hoja como consultada. Los respaldos admitidos siguen limitados a las lecturas utilizadas.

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

Al crear la RDI con un resultado verificado, el borrador guarda el identificador de la revisión, la página, las coordenadas normalizadas desde la esquina superior izquierda y la marca de adjunto. El servidor comprueba que el respaldo coincida con la investigación o la versión anterior. El botón «Ampliar» centra el visor en la zona citada. El enlace del documento permite revisar la lámina completa.

La vista previa y el PDF emitido reproducen la zona desde el archivo de la revisión citada. Los recortes forman un anexo que se conserva al usar una portada de empresa. Si no se puede recuperar un recorte adjunto, la emisión se detiene. Los documentos ya emitidos permanecen intactos. La aplicación no agrega recortes retroactivamente a investigaciones anteriores.

## Coherencia y reconexión

Identificar un conflicto documentado requiere una definición y no equivale a resolverlo. Si el estado de cierre contradice el resumen o las lecturas nominales, se pide una corrección. Las cotas parciales deben comprobarse contra sus líneas de referencia. La posición de un rótulo orienta la lectura y no acredita dimensiones.

La transmisión incluye señales de actividad cada diez segundos. Si se pierde la respuesta final, el navegador vuelve a consultar la ficha durante unos segundos y solo recupera el resultado con el identificador de ese intento, usuario y obra. Esta comprobación no genera otra inferencia. Si no lo encuentra, actualiza la ficha antes de repetir la investigación.

## Contexto, decisión y tiempos

Si la segunda lectura se interrumpe por tiempo, conexión o indisponibilidad temporal, la propuesta queda sin validar. **Reintentar verificación** repite solo la lectura independiente, con las mismas fuentes, imágenes originales, recortes, anotaciones propuestas, cálculos, aclaraciones descartadas y nivel de esfuerzo. Se mantienen el veto del verificador y la consulta de prelación antes de entregar una nueva RDI. El reintento genera consumo adicional. El resultado acumula el tiempo de trabajo y las llamadas de los intentos vinculados, sin contar la espera del usuario. Si falta el consumo de una llamada, el total queda marcado como parcial.

La propuesta temporal permanece hasta 15 minutos en memoria del proceso, con un máximo compartido de 12 entradas y 64 MiB. Se comprueban cuenta, cargo, obra, observación, intento y catálogo vigente antes de reutilizarla. Cada intento solo puede retomarse una vez. Si falla otra vez por una causa temporal, conserva la caducidad inicial. Cambiar el relato o las revisiones, agotar la memoria reservada o reiniciar el servidor puede requerir **Volver a investigar**. El servidor nunca inicia una investigación completa como sustitución automática. Los intentos anteriores a esta versión y los desacuerdos técnicos requieren una investigación nueva.

El verificador registra una observación breve por cada fuente citada y comprueba los hechos atribuidos a esa página. Una diferencia entre dos documentos legibles puede justificar una consulta. Una lectura sin respaldo la bloquea. El aviso identifica el documento, la página, la afirmación cuestionada y el dato que falta o la contradice. Las comprobaciones ausentes, duplicadas, contradictorias o sin lectura explícita también impiden aceptar la propuesta.

El segundo lector recibe los originales y las afirmaciones, sin conocer la decisión del primero. En rótulos repetidos comprueba cada posición y su flecha. Evalúa el recorte aparte, con una única confirmación por imagen. Si la hoja respalda la lectura pero el recorte no basta para ilustrarla, se omite el adjunto y se explica el motivo en Actividad. Las alturas siguen exigiendo un recorte legible con ambos extremos. Las observaciones del verificador no se añaden al PDF ni al registro técnico del servidor.

Una petición de confirmación sobre el mismo elemento puede continuar después de un punto, una coma o un salto de línea. Una pregunta puede incluir abreviaturas como «lám. IS-03», «p. 14», «sec. 3.2» y «W.C.» o reunir varias referencias entre paréntesis. Se conservan los puntos dentro de rótulos breves entre comillas, por ejemplo «Desc. WC». El separador es heurístico. Comprueba siempre los casos de ubicaciones distintas o incidencias independientes.

Una lámina identificada junto a un elemento reconocido y una medida explícita permite omitir la llamada preliminar de alcance. La lectura de los originales sigue siendo obligatoria para proponer una RDI. Si la duda consiste en identificar el artefacto, la etiqueta del plano se trata como un rótulo y su posible identidad alternativa como una hipótesis.

Al consultar un diámetro, el buscador conserva siglas sanitarias como «WC» y reconoce «Desc.» como abreviatura de descarga. Si varios rótulos coincidentes están próximos, la ampliación automática procura mostrarlos juntos, incluidos los de medidas distintas. La proximidad no asigna medidas a artefactos. Las dos lecturas deben comprobar las flechas y cada rótulo antes de concluir.

El servidor valida la observación, la pregunta y el asunto antes de enviar la propuesta a la segunda lectura. La misma validación se repite al crear o editar el borrador. Una corrección de alcance consume una de las dos correcciones disponibles. La lectura independiente dispone de hasta 75 segundos, limitada por el tiempo restante de los 180 segundos totales. Si vence el plazo o las lecturas discrepan, se conserva el motivo y las páginas quedan como consultadas. Solo una falta de contexto identificada requiere que el profesional precise la observación.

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

La propuesta conserva la consecuencia operativa informada en terreno. Si la observación describe una partida pendiente y la propuesta inventa un pedido pendiente, se pide corregir dentro del límite del intento antes de la segunda lectura. Los valores coincidentes permanecen en los respaldos y se priorizan las diferencias en la pregunta. El segundo lector recibe los originales, los atributos completos y la redacción resultante. Puede detener tanto una sugerencia de RDI como una aclaración. El folio y las firmas pertenecen al flujo de revisión de la aplicación.

## Verificación de alturas y partidas

Para una altura simple entre un plano y las especificaciones, `preparar_borrador` puede ejecutar la comparación local en el mismo turno. Exige dos fuentes abiertas de documentos distintos y una medida positiva con unidad explícita por fuente. Los valores proceden de las lecturas documentales. La comparación consume una operación del presupuesto y se mantienen las validaciones de referencias, el límite de dos correcciones y la segunda lectura independiente. Si se distinguen ambos extremos en el recorte inicial, se aprovecha esa vista. Luna conserva la opción de ampliar cuando falta detalle. Las cadenas de cotas y las comparaciones de varias propiedades mantienen sus herramientas específicas.

Para alturas de cierres, barandas, muros y postes, Luna busca cortes o elevaciones y contrasta el origen de la medida, su extremo superior y la dirección de la línea de cota. Un número repetido en planta puede corresponder a una separación horizontal. Las posiciones de los rótulos sirven para localizar el recorte. El valor se lee de la cota impresa. La segunda lectura debe reconocer el recorte y confirmar la vista, el eje, los extremos y la cifra. Si falta respaldo se conserva el caso para revisión. Las investigaciones abiertas de altura con una lectura anterior de plano y sin borrador requieren repetir la comprobación. El servidor conserva los registros previos.

Cuando la observación contrasta la altura de un plano con una exigencia escrita, el agente usa la comparación nominal de altura. Los extremos se comprueban sobre la imagen del plano. La especificación se comprueba como texto, sin atribuirle flechas ni un origen de medición que no indique. La comparación admite metros abreviados y conserva la unidad original. Las cotas simples entre dos dibujos siguen exigiendo referencias homólogas.

En discrepancias entre encabezado y cuerpo de especificaciones, el índice busca la misma propiedad en los dos fragmentos de una partida numerada. Se comprueban las unidades y los calificadores, incluidos mínimos y máximos. Cuando la condición se refiere a un sector, la consulta debe precisar su alcance. Una única página puede acreditar ambas indicaciones. La imagen original sigue siendo obligatoria para la verificación. Si varias partidas comparten el mismo párrafo condicionado y el mismo espesor de título, el servidor puede reunir sus referencias en una sola pregunta antes de la segunda lectura. El mínimo y los sectores se conservan sin calcular una resta entre el título y el texto. Las páginas escaneadas o con estructura ambigua requieren lectura visual y pueden quedar en revisión.

El editor reconoce las abreviaturas de nivel y especificación dentro de una pregunta, por ejemplo «N.T.N.» y «EE.TT.». Las preguntas independientes siguen separándose para evitar mezclar decisiones en una RDI.

Si el relato enumera elementos en conjunto, el agente evita volver a pedir que se escoja uno de esos mismos elementos. Cuando quedan alternativas de ubicación o uso, puede solicitar una aclaración. Las decisiones de ejecución corresponden al profesional responsable.

## Diagnóstico de investigaciones interrumpidas

La referencia de la forma `LUNA-XXXXXXXXXX` identifica un intento. Para investigar un aviso en la instalación local, busca el código en el registro del servicio con `journalctl --user -u maqui-rdi-local.service --since '1 hour ago' --grep 'LUNA-XXXXXXXXXX'`. Sustituye el ejemplo por la referencia que aparece en la ficha. Los eventos de diagnóstico registran etapa, categoría, estado HTTP cuando existe, duración, número de solicitudes y reintento. Excluyen credenciales, respuestas crudas, textos de usuario y documentos.

La investigación comparte un único reintento de transporte entre el análisis y la verificación, con el mismo plazo. Se limita a fallos transitorios de red y HTTP 408, 500, 502, 503 o 504. Respeta la indicación de no reintentar y las esperas del proveedor, hasta 1,5 segundos. Las esperas mayores, la cuota y los problemas de autenticación requieren intervención. La comprobación opcional del contexto no consume ese reintento. La aplicación no repite escrituras, firmas ni emisiones. Si la segunda lectura falla, el resultado queda en revisión y las fuentes quedan como consultadas.

## Selección inicial y prelación documental

La investigación inicial conserva el esfuerzo alto. Si el relato identifica el elemento y pide contrastar un plano con una especificación, se evalúa la ventaja de la partida frente a las demás especificaciones. Un presupuesto con un título parecido sigue disponible en el catálogo. Cuando tanto el plano como la partida destacan, se abren juntos antes de la primera llamada. Se respetan los límites de vistas, el recorte humano, las copias vinculadas y las aclaraciones de alcance. El catálogo conserva las claves y evita repetir los fragmentos ya enviados con la vista.

Para un código, espesor o diámetro simple, preparar el borrador y comparar las dos lecturas literales puede hacerse en una sola operación. Un diámetro requiere una medida positiva con unidad por fuente, en un plano y una especificación. Si hay varias medidas aplicables o condiciones se solicita el contraste explícito. Los rótulos sanitarios y las flechas se verifican con esfuerzo alto. La coincidencia numérica por sí sola no identifica el artefacto. Las cotas encadenadas conservan su cálculo por elemento y extremos. La segunda lectura sigue siendo obligatoria para proponer una RDI o aclarar el caso.

### Qué revisa la herramienta de prelación

Una propuesta de RDI aceptada por la segunda lectura activa una búsqueda local en las revisiones vigentes de especificaciones técnicas, bases administrativas generales y especiales y contratos. La herramienta reutiliza el índice de texto autorizado. No requiere otra llamada al modelo ni añade vistas de PDF al análisis visual. Reconoce expresiones de prioridad, listas con continuación en la página siguiente y algunas restricciones por especialidad. Omite coincidencias de evaluación de ofertas y desempates.

La advertencia **Revisar prelación documental** permite desplegar extractos y abrir la página original desde el resultado y el borrador. Antes de firmar, revisa el ámbito, las excepciones y las aclaraciones. Una diferencia entre el título y el cuerpo de una misma partida requiere revisar su alcance específico. La jerarquía entre documentos, por sí sola, no permite elegir el valor.

Las referencias de prelación quedan asociadas con la revisión, la página y la versión del borrador. Al quitar todos los respaldos también se retira la nota. Si cambia una revisión citada se aplican los controles de vigencia habituales. El formulario de la RDI incluye una nota breve junto a los respaldos, también cuando acompaña una portada corporativa. Si un borrador anterior carece de la nota, la aplicación puede recuperar las cláusulas de la investigación verificada del mismo caso cuando coincide el conjunto de revisiones y páginas técnicas. Mover el recorte dentro de la página conserva esa correspondencia. Se verifica la vigencia de las referencias recuperadas y se guardan en el evento de emisión. Los PDF ya emitidos se conservan íntegros.

La detección depende de la clasificación, el título o el código del documento y del texto extraíble. Se conserva el primer pasaje pertinente de cada página. Hay un máximo de doce páginas citadas y un presupuesto de 2,5 segundos para la búsqueda local. Las páginas sin texto nativo o con solo OCR, los documentos inaccesibles y los límites alcanzados generan un aviso de búsqueda parcial en Actividad. La ausencia de aviso de prelación no acredita que no haya una regla. Comprueba los originales, incluidos los contratos y anexos que no estén cargados.
