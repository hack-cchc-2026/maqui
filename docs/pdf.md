# Documentación y exportación en RDI Facil

## Documentos de la obra

La biblioteca se inicia vacía. Administración y quienes tengan permiso de carga pueden [cargar los PDF de la obra](../README.md#empezar-con-una-obra). La carga guarda el archivo original y comprueba que pueda abrirse. El análisis en línea empieza al investigar, crear un borrador con análisis o volver a consultar una fuente.

## Gestor de documentos

Las carpetas agrupan los PDF por la especialidad registrada en la obra. En móvil, usa el selector de especialidad. La carpeta puede diferir de la ubicación del original en el PC. La barra inferior suma los archivos y las páginas visibles. El total de vigentes corresponde a toda la obra. Pulsa **Archivos** para volver al inicio del explorador.

- Busca por código, título, especialidad, tipo o revisión. Pulsa una cabecera de columna para ordenar por código, nombre, revisión o páginas. Pulsa otra vez para invertir el orden. En móvil y en la vista de miniaturas, abre **Filtros** para elegir el orden.
- Alterna entre lista y miniaturas. Las miniaturas se generan en el navegador al acercarte a cada archivo. Pulsa el título o la portada para abrir el documento. El icono de descarga guarda el PDF original.
- Para comparar, selecciona dos archivos y pulsa **Comparar**. La selección se mantiene al cambiar de carpeta o de estado. Para ver dos versiones del mismo plano, busca su código y elige **Filtros → Todas las revisiones**. Quita una selección con la cruz junto al código.
- La consulta, la descarga y la comparación manual no envían contenido a Luna. **Nueva revisión** y **Cargar documentos** requieren permiso de carga.

### Editar o eliminar documentos

En la instalación local, también a través de Cloudflare, Administración puede pulsar el lápiz de cualquier revisión en la lista o en las miniaturas. El permiso de carga por sí solo permite añadir archivos y revisiones.

- **Guardar cambios** modifica el título, el tipo, la especialidad y la revisión seleccionada. El código se comparte entre las revisiones del documento. Cambiarlo renombra la serie completa.
- **Reemplazar PDF** sustituye el original tras confirmación. Para conservarlo, usa **Nueva revisión**.
- **Eliminar** pide confirmación y borra solo esa revisión y su PDF. Si hay anteriores y eliminas la vigente, debes elegir cuál reactivar.
- Si una investigación o una versión de RDI cita el PDF, se protegen el archivo, el código y la revisión. Se puede corregir el título, el tipo o la especialidad. Los PDF emitidos se conservan.
- Si alguien modifica la serie mientras la estás editando, vuelve a abrir el editor para ver los datos actualizados.

## Formulario estándar A / B / C

La portada de RDI Facil sigue la familia de formularios de obra revisada para la aplicación. Es una referencia de trabajo, sin carácter de norma nacional. El PDF es de impresión y lectura. Los campos se editan en la app.

- **A · Solicitud.** En la ficha, abre **Datos de emisión**. Completa empresa, ID del proyecto, destinatario y referencias adicionales. La prioridad y la fecha del borrador son propuestas. En **Exportar PDF**, Administración debe seleccionar una prioridad y completar la fecha requerida de respuesta antes de confirmar. A.2 identifica al administrador que emite, aunque el borrador lo haya creado otra persona. La autoría y las firmas se conservan en el historial. La fecha de emisión se asigna al emitir. En **Adjuntos e incidencia** describe los anexos externos y su número de páginas, marca el efecto declarado en costo, plazo u otros y explica su alcance. Los anexos externos se registran como referencia y se entregan por separado. A.4 contiene la descripción técnica impersonal y una sola consulta. El primer recorte confirmado aparece en la portada y todos se incluyen ampliados hasta la lectura del detalle. Las páginas internas de anexo se cuentan automáticamente. La solicitud se guarda y firma con el flujo habitual.
- **B · Respuesta.** Después de la emisión, abre la ficha desde **RDI**. Oficina Técnica o Administración pueden pulsar **Registrar respuesta** e ingresar la contestación recibida, el nombre de quien responde, fecha, cargo, referencia de firma y adjuntos. Los espacios permanecen vacíos en la emisión original. Una referencia de firma identifica una constancia externa y no firma por otra persona.
- **C · Evaluación y distribución.** En el mismo diálogo se puede indicar el resultado de la revisión, responsable, fecha, observaciones, necesidad de otra RDI o modificación de obra y hasta 24 destinatarios con fechas y constancias de firma. La portada reserva cuatro filas con nombre, fecha y firma. Los destinatarios adicionales pasan a la continuación. Las marcas son informativas. No crean otra solicitud ni envían mensajes. Usa **Actualizar seguimiento** para sumar un registro posterior y **Versiones** para revisar los registros anteriores.

**Descargar PDF** conserva el archivo emitido. **PDF de seguimiento** genera una copia identificada con la última respuesta y evaluación sin modificar el original, su folio ni sus firmas. Si hay cambios simultáneos, la app exige revisar la actualización previa antes de aceptar otro registro. Solo los datos que desbordan su espacio pasan a una continuación para conservarlos íntegros. Cuando no se conocen datos administrativos, quedan disponibles para completar sin inventarlos.

Las nuevas solicitudes toman la especialidad de los planos vigentes utilizados y verificados. Si falta en el plano, se puede reconocer mediante una referencia explícita en la partida citada. La aplicación busca un identificador de proyecto único y rotulado en las bases técnicas o EETT con texto legible. El rol y el ID de licitación quedan excluidos. Si faltan datos o hay conflicto, revisa los originales y completa los campos manualmente.

## Plantilla de empresa

Cada obra empieza con el formato de RDI Facil. Solo Administración puede cambiarlo, incluso si Oficina o Terreno tienen permiso para cargar documentos.

1. Abre **Documentación → Plantilla de RDI → Subir plantilla**. En móvil, toca el icono de documento junto a Actualizar. Usa un formulario en blanco de una página en PDF, sin contraseña ni rotación, de hasta 16 MiB. Cada lado debe medir de 216 a 3600 puntos. Conserva el logotipo y los rótulos. Quita respuestas, firmas y datos de otras obras, porque quedarán visibles en cada portada.
2. Nombra el formato y elige cómo debe redactar Luna. Puedes elegir **Formal**, **Breve y directo** o **Técnico detallado**.
3. Elige **Asunto** y arrastra sobre su espacio en blanco. Repite con **Consulta formal**. Ambos son obligatorios. Puedes agregar obra, folio, fechas, antecedentes, respaldos y firmas, entre otros campos. Cada campo ocupa una sola zona. Para ajustar una zona, vuelve a dibujarla o introduce porcentajes desde el borde superior izquierdo. Evita superposiciones.
4. Pulsa **Guardar plantilla**. Inicia una nueva investigación y comprueba el resultado en la vista previa del borrador antes de firmar.

![Editor con dos áreas de ejemplo](pdf/plantilla-rdi.png)

La portada usa una imagen del formulario con los valores superpuestos. Las acciones y los controles interactivos del archivo original se descartan. Si el texto no cabe aparece un asterisco. Las plantillas antiguas que solo tenían una casilla de observación reciben la descripción técnica. Las etiquetas impresas en el PDF base pertenecen a la empresa. El anexo incluye siempre la ficha completa con las fuentes y firmas que correspondan. El flujo de revisión, los permisos y la numeración siguen siendo los de la obra.

**Reemplazar plantilla** y **Usar formato estándar** afectan a las investigaciones nuevas. Cada investigación mantiene el formato vigente cuando se registró su observación, incluso si el borrador se crea después. Los archivos anteriores permanecen en el almacenamiento de la obra para poder reproducir esas vistas. Los PDF emitidos se conservan sin cambios.

## Cargar documentos

Selecciona o arrastra uno o varios PDF en **Documentación → Cargar documentos**. El navegador examina el nombre, el título interno y el texto de las dos primeras páginas mediante [PDF.js](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFDocumentProxy.html). Si encuentra menos de 20 caracteres en la primera, intenta leerla con [Tesseract.js](https://github.com/naptha/tesseract.js/blob/master/docs/api.md) en español. El motor y el diccionario se sirven desde esta instalación. La clasificación no requiere enviar archivos a un proveedor externo.

Cada fila permite editar el título, el código y la revisión. En escritorio puedes editar los cinco campos directamente. En pantallas estrechas pulsa la flecha del título para editar el tipo y la especialidad. También muestra el motivo de la clasificación. Los conflictos y errores se mantienen visibles. **Editar en conjunto** permite aplicar cambios a los archivos pendientes antes de guardar.

El catálogo reconoce convenciones como A-103-05, EETT, NCh y OGUC. El tipo y la especialidad se pueden corregir. Si falta el código, complétalo. Si no se identifica una revisión se propone `0` como convención del catálogo. Las antiguas referencias `SR` se muestran como `0` y se consideran equivalentes al validar duplicados. Se preservan los archivos, los registros originales y las revisiones explícitas, incluida `01`. Puedes cambiarla antes de guardar. Los archivos solo se envían al servidor al pulsar **Guardar**. La lectura óptica de un plano puede confundir números o letras, especialmente si su rótulo es pequeño. La revisión humana sigue el criterio de [revisión de láminas de Autodesk](https://help.autodesk.com/cloudhelp/ENU/Build-Sheets/files/sheets-upload-publish/Review_Edit_Sheet_Numbers_Autodesk_Build.html). Estas sugerencias no acreditan medidas ni reemplazan el documento original.

Para planos nuevos se sugiere `ESPECIALIDAD-LÁMINA`. Por ejemplo, `ARQ_A1` se convierte en `ARQ-A1`, `ARQ_C1` en `ARQ-C1`, `ARQ_AU` en `ARQ-AU` y `EST_… Plano - B3` en `EST-B3`. Se conservan los ceros y guiones del cajetín. En Sanitaria se distingue la red, por ejemplo `SAN-AP-01` y `SAN-AS-01`. Los prefijos disponibles son ARQ (Arquitectura), EST (Estructuras), SAN (Sanitaria), ELEC (Electricidad), HVAC (Ventilación), TER (Terminaciones), CARP (Carpintería), GAS (Gas), PCI (Protección contra incendios), TOPO (Topografía) y OC (Obras civiles). Corregir la especialidad actualiza la sugerencia, salvo si se editó el código manualmente. Los documentos existentes conservan su identificador al subir una nueva revisión.

La numeración de la lámina es independiente de su revisión. Se contrasta el nombre con la casilla «Lámina» del cajetín, incluso si está girado. Cuando se contradicen, confirma el código manualmente. El tamaño del papel en «Formato» no identifica la lámina.

La revisión se busca en el nombre, los metadatos y los rótulos de las dos primeras páginas. Por ejemplo, se reconoce `A-103-05.pdf` como código `ARQ-A-103` y revisión `05`. En un plano con capa de texto se comprueba también la casilla situada a la derecha de «Revisión». Una abreviatura como RH o el texto de la línea siguiente no bastan para asignar una revisión. Si hay candidatos contradictorios, revisa el original y completa esa fila a mano. La edición en conjunto omite esos conflictos.

Un archivo de 107 páginas se puede subir completo con un único código. La página citada coincide con la posición en el PDF. El límite de 500 páginas por archivo es independiente de las 10 vistas por investigación. En documentos largos, indica a Luna la sección o página que te interesa.

**Editar en conjunto** aplica tipo y especialidad a los documentos pendientes y permite sustituir el valor automático 0 y completar revisiones vacías. Conserva las revisiones detectadas o escritas a mano. Se bloquean las parejas de código y revisión repetidas. Cada PDF genera un documento con una revisión. Se guarda en orden de lista y la última revisión de cada código queda vigente. Un error no revierte los archivos guardados. Corrige o quita las filas con problemas y reintenta las pendientes.

Para actualizar una lámina desde **Nueva revisión**, selecciona un PDF. Se conserva el código y se proponen el título, el tipo y la especialidad vigentes. Si el archivo apunta a otro código, comprueba que corresponde a ese documento antes de confirmar. La aplicación impide que un 0 automático sustituya una revisión vigente sin intervención del usuario.

## Caso de prueba automatizado

El escenario siguiente se ejecuta en bases temporales mediante `npm run e2e` y `npm run e2e:revision`. Los PDF de prueba se mantienen separados de la obra local.

En Edificio Los Robles, investiga el vano V-01 del baño del departamento 304, torre B, piso 3, entre los ejes B y C. Abre **Comparar láminas**. Contrasta el código, revisión, ubicación y las puntas de ambas flechas. La medida corresponde al ancho libre horizontal entre las caras interiores de obra gruesa.

| Archivo ficticio | Página | Lectura en el gráfico | Recorte renderizado en el servidor |
| --- | --- | --- | --- |
| A-103, revisión 04 | 1 | 1.200 mm | [Arquitectura](pdf/a-103-04-recorte.png) |
| E-203, revisión 02 | 1 | 1.000 mm | [Estructuras](pdf/e-203-02-recorte.png) |
| A-107, revisión 01 | 2 | Medida ilegible. Se conserva para revisar el descarte. | [Copia de detalle](pdf/a-107-01-recorte.png) |
| EETT, revisión 02 | 2 | Porcelanato gris para el piso del baño. Es otra problemática. | [Tabla de recintos](pdf/eett-02-recorte.png) |

La revisión 03 de A-103 es histórica. El detalle D-108 mide el ancho exterior del marco, por lo que no acredita el ancho libre. REF-01 es una guía ficticia del ejercicio y S-402 muestra otra instalación.

Para ensayar el cambio de revisión durante las firmas, usa oficina técnica o administración y carga [la revisión 05](../fixtures/A-103-05.pdf) como nueva revisión de A-103. Escribe **05** con el cero inicial. La medida en el dibujo pasa a 1.000 mm. La discrepancia desaparece al investigar de nuevo en una obra sin emisión anterior del vano. Cada emisión previa conserva sus citas y PDF originales. La prueba de huella exige el archivo original del ensayo, sin reimprimirlo ni convertirlo.

## Controles del visor

- Usa **Acercar**, **Alejar** o el porcentaje para volver al ancho disponible. **Ampliar zona** centra la región citada. **Ocultar marcas** y **Abrir PDF original** permiten comprobar la lámina sin resaltados.
- La comparación mantiene dos vistas independientes. En pantallas angostas usa los botones superiores para alternar conservando página, ampliación y desplazamiento.
- En una evidencia utilizada, pulsa **Recortar zona** y arrastra o toca dos esquinas opuestas en la página citada. Con teclado, después de activar la herramienta usa las flechas para mover la selección y Mayús junto con las flechas para cambiar el tamaño. Pulsa **Ampliar** si quieres revisar el encuadre. **Guardar recorte** conserva la selección en la investigación o en una versión del borrador si tienes permiso de edición. No se consulta a Luna.
- La miniatura y el PDF usan el **Recorte manual**. El sistema conserva la lectura original y oculta las marcas que correspondían al encuadre anterior. Verifica que la zona guardada muestre la evidencia citada. Para cambiarla, abre el detalle y repite la selección.
- La numeración de página empieza en 1. Las regiones `[x, y, ancho, alto]` usan proporciones de la página visible desde la esquina superior izquierda, entre 0 y 1. El lado mínimo de una selección es 0,5 % del eje correspondiente. El servidor comprueba acceso, vigencia, página y límites antes de usarla.

## Generación y límites

El visor y su worker se preparan desde el mismo paquete `pdfjs-dist` al iniciar el desarrollo o compilar. Los mapas de caracteres, perfiles ICC, fuentes estándar y módulos WASM se sirven localmente. Los documentos privados pasan por `/api/file` con sesión y comprobación de obra. Ningún documento de una obra se publica como recurso estático.

El servidor usa PDF.js y `@napi-rs/canvas` para renderizar un PNG de hasta 1.800 píxeles por lado. Un recorte se rasteriza directamente en la región elegida y no incluye texto extraído de otras zonas. Los planos del vano usan glifos convertidos en contornos vectoriales, sin capa textual. Los archivos admiten hasta 16 MiB y 500 páginas. Se rechazan archivos protegidos por contraseña o inválidos. La carga comprueba la primera página, por lo que una página posterior dañada aún puede fallar al abrirse. Los mapas de bits internos mayores de 25 megapíxeles exceden el límite del visor. Ante una duda de legibilidad, abre el original o pide una copia autorizada de menor tamaño.

`pdf-lib` permite generar tanto los dibujos vectoriales como el PDF A4 final sin navegador en el servidor. `@pdf-lib/fontkit` incrusta los subconjuntos de Liberation Sans incluidos en PDF.js. Los caracteres ausentes en esa tipografía se identifican mediante su código Unicode entre corchetes. Las licencias de las fuentes se conservan en `pdfjs-dist/standard_fonts` y se copian junto con los archivos del visor.

En A.4, la nota de prelación documental acompaña las referencias, con los códigos, revisiones y páginas de origen. Si se usa una plantilla corporativa, la portada indica dónde leer la nota en la ficha adjunta. La prelación requiere revisar el alcance y las excepciones de cada cláusula.

La vista previa identifica que aún no hay emisión. El PDF emitido conserva la versión final, las aprobaciones internas de la ronda vigente con la versión que cada persona firmó, fecha y hora de Santiago. La observación original queda en la investigación. En **Referencias y respaldos** y en el campo **Respaldos** de las plantillas de empresa solo se imprimen código, revisión y páginas de los documentos utilizados. Las páginas de una misma revisión se agrupan en orden numérico y sin duplicados. Las medidas y explicaciones quedan en la descripción técnica y la lectura de cada recorte se mantiene en su anexo. El criterio y las notas de revisión permanecen en la app. Las lecturas descartadas y las consultas sin aporte quedan en la ficha. Con el envío por Resend habilitado, **Exportar PDF → Confirmar emisión** envía una copia al correo verificado del administrador que emite. La aplicación muestra la dirección antes de confirmar. La descarga posterior del PDF y el seguimiento no repiten el envío.

El adjunto lleva el nombre del folio, por ejemplo `RDI-001.pdf`. Si el tamaño codificado supera el margen para el [límite de Resend](https://resend.com/docs/dashboard/emails/attachments), el correo indica cómo descargarlo desde el registro de RDI. Si el correo falla, la emisión sigue disponible en el registro.

## Comprobar los PDF

Ejecuta `node --import tsx --test tests/pdf.test.ts` con las dependencias instaladas. Después de compilar, usa `npm run e2e:revision` para comprobar el cambio de plano y las aprobaciones en el navegador.
