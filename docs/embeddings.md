# Reordenamiento semántico local

Si el primer resultado tiene al menos dos coincidencias literales y su puntuación supera o iguala 1,2 veces la de cualquier competidor, se mantiene el orden léxico. Una aclaración también conserva el orden refinado sin repetir la inferencia semántica. En los demás casos, el servidor toma hasta 16 candidatos de la búsqueda léxica de la obra y ordena por una combinación de relevancia léxica normalizada (78 %) y similitud coseno (22 %). El segundo componente usa [MiniLM multilingüe cuantizado en ONNX](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) con media enmascarada y normalización L2. Conserva los códigos y páginas del buscador. Un sinónimo sin ningún candidato inicial todavía puede quedar fuera. Las sugerencias requieren comprobación visual.

## Instalación opcional

Instala con el mismo usuario que ejecuta la aplicación. Necesita Python 3.12 con venv y pip, curl, sha256sum y conexión para descargar dependencias de PyPI y los dos archivos de Hugging Face. El script fija la revisión y comprueba sus SHA-256. Puedes indicar el intérprete mediante la variable PYTHON.

```bash
bash scripts/install-semantic.sh
RDIF_TEST_EMBEDDINGS=1 node_modules/.bin/tsx --test tests/semantic.test.ts
```

La instalación queda en ~/.cache/rdif/minilm-v1 fuera del repositorio. Mantén scripts/semantic.py en el directorio de ejecución de la aplicación. Si el intérprete base cambia o eliminas la caché del sistema tendrás que reinstalar. Puedes desactivar este paso iniciando el servidor con RDIF_EMBEDDINGS=off.

## Datos y límites

El proceso Python recibe por entrada estándar una consulta y fragmentos ya autorizados, hasta 640 caracteres y 128 tokens por texto. La inferencia local funciona sin red ni credenciales. La entrega posterior de evidencias al agente se rige por la [configuración de Luna](agente.md). Se almacenan en memoria hasta 1024 vectores de 384 componentes asociados al hash del texto. Al detener el servidor se descartan.

Con dos procesos ya ocupados, modelo ausente, fallo de ejecución, cancelación o demora superior a 3,2 segundos, se conserva el orden léxico. La prueba opcional comprueba con una consulta en castellano y candidatos en inglés que el modelo local logra cambiar el orden de un empate léxico.
