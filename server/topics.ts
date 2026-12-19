import type { Topic } from '../lib/types'

export function fold(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}
type Place = { tower?: string; floor?: string; unit?: string; room?: string; axes?: string }
export function place(text: string): Place {
  const t = fold(text)
  const tower = t.match(/\btorre\s*([a-z]|\d{1,3})\b/)?.[1]?.toUpperCase()
  const floor = t.match(/\b(?:piso|nivel)\s*(?:n[°º]?\s*)?(-?\d{1,2})\b/)?.[1]
  const unit =
    t.match(/\b(?:departamento|depto|dpto|dpt|unidad|dto)\.?\s*(?:n[º°]?\s*)?(\d{1,5}[a-z]?)\b/)?.[1] ??
    t.match(/\b(?:en (?:el )?|del |del depto )([1-9]\d{2,3})\b(?![.,]?\d|\s*(?:mm|cm|m)\b)/)?.[1]
  const room =
    [
      ...new Set(
        t
          .replace(/\boficina tecnica\b/g, '')
          .match(
            /\b(?:oficina|bano|salon|vestibulo|dormitorio|cocina|sala de estar|terraza|lavadero|pasillo|logia|living|comedor|bodega)\b/g,
          ) ?? [],
      ),
    ]
      .sort()
      .join(' y ') || undefined
  const axes = t.match(
    /\b(?:entre(?: los)?(?: ejes)?|ejes?)\s+([a-z0-9]{1,2})\s*(?:y|[-–])\s*([a-z0-9]{1,2})\b/,
  )
  return {
    tower,
    floor,
    unit,
    room,
    axes: axes ? [axes[1], axes[2]].sort().join(' y ').toUpperCase().replace(' Y ', ' y ') : undefined,
  }
}

export function conflicts(a: Place, b: Place) {
  return (Object.keys(a) as (keyof Place)[]).some((k) => a[k] && b[k] && a[k] !== b[k])
}

function location({ tower, floor, unit, room, axes }: Place) {
  return [
    tower && 'Torre ' + tower,
    floor && 'Piso ' + floor,
    unit && 'Depto. ' + unit,
    room &&
      (room[0].toUpperCase() + room.slice(1))
        .replace(/bano/gi, (s) => s[0] + 'año')
        .replace(/salon/gi, (s) => s[0] + 'alón')
        .replace(/vestibulo/gi, (s) => s[0] + 'estíbulo'),
    axes && 'Ejes ' + axes,
  ]
    .filter(Boolean)
    .join(' · ')
}

// Group related words. The same opening can involve several disciplines and a
// frame comparison. A floor number on its own never identifies a finish.
const signals = {
  duct: /\b(?:ductos?|conductos?|extraccion|ventilacion|extractor|v[- ]?12)\b/,
  opening:
    /\b(?:aberturas?|vanos?|ventanas?|ventanales?|marcos?|luz (?:libre|horizontal)|v[- ]?0?1|a-10[37]|e-203|d-108)\b/,
  finish:
    /\b(?:porcelanato|baldosas?|ceramica|revestimiento|pavimento|terminacion(?:es)?|acabado|piso(?!\s*(?:n[°º]?\s*)?[-\d]|\s+(?:de (?:la )?torre|terminado)))\b/,
  power: /\b(?:enchufe|circuito|tomacorriente|interruptor|tablero electrico)\b/,
  water: /\b(?:griferia|llave de paso|fuga|desague|sumidero|alcantarillado)\b/,
  door: /\b(?:puertas?|porton)\b/,
}
type Kind = keyof typeof signals
export function kind(text: string) {
  const t = fold(text)
  if (/\bventanas?\b/.test(t) && !/\b(?:ductos?|conductos?|vigas?|extraccion|ventilacion)\b/.test(t))
    return 'opening'
  const known = (Object.keys(signals) as Kind[]).find((k) => signals[k].test(t))
  return known ?? (/\bv[- ]?\d{1,3}\b/.test(t) && !/\bvigas?\b/.test(t) ? 'opening' : undefined)
}
export function isFrame(text: string) {
  return /\b(?:marcos?|d-108)\b/.test(fold(text))
}
export function openingCode(text: string) {
  // Stable scope for matching a draft even when its codes occur in a different order.
  const codes = new Set<string>()
  for (const match of fold(text).matchAll(/\bv[- ]?(\d{1,3})\b/g)) codes.add('V-' + match[1].padStart(2, '0'))
  return [...codes].sort().join(' y ') || undefined
}

const concreteElement =
  /\b(?:sobre\s*cimiento|cimiento|fundacion(?:es)?|zapata|radier|losa|viga|muro|pilar|columna|dado|poste|cadena|pilote|emplantillado|pavimento|vereda|ciclovia|rampa|escalera|graderia|solera|machon|dintel|platea|encepado|sobrelosa|pedestal|estribo|meson|banco|cuneta|canaleta|camara|estanque|piscina|calzada|piso industrial|base de anclaje)s?\b/

// Pregunta de alcance previa a la comparación. Una referencia concreta puede
// identificar el elemento sin que el relato mencione su nombre.
export function concreteContext(text: string): string | undefined {
  const t = fold(text)
  if (!/\b(?:hormigon(?:es|ar|ando|ado|ados)?|concreto)\b/.test(t)) return
  if (
    !/\b(?:hormigonar|hormigonando|hormigonado|vaciado|vaciar|verter|pedido|pedir|encargar|despacho|colocar|orden de compra)\b/.test(
      t,
    )
  )
    return
  if (concreteElement.test(t) || /\b(?:detalle|partida|elemento|corte)\s*(?:n[°º]?\s*)?[a-z]?-?\d+\b/.test(t))
    return
  if (
    !/\b(?:distint[oa]s?|diferentes?|difieren?|no (?:me )?(?:calza|cuadra|coincide)n?|discrepancia|grado|resistencia|detenid[oa]|pendiente|contradiccion|que hormigon)\b/.test(
      t,
    )
  )
    return
  return '¿Qué elemento de la obra van a hormigonar?'
}

function topic(text: string): Topic {
  const k = kind(text)
  const id = openingCode(text)
  const t = fold(text)
  const locationText = location(place(text))
  const base = { location: locationText, text }
  if (!k && /\b(?:hormigon\w*|concreto)\b/.test(t)) {
    const names = Array.from(
      text.matchAll(
        /\b(?:sobre\s*cimiento|cimiento(?:s? corridos?)?|fundaci[oó]n(?:es)?|zapata|radier|losa|viga|muro|pilar|pavimento|vereda|ciclov[ií]a|emplantillado)s?\b/gi,
      ),
      (m) => m[0].toLowerCase(),
    )
    const element = [...new Set(names)].join(' y ')
    return {
      ...base,
      subject: element && element.length < 80 ? 'Hormigón · ' + element : 'Hormigón por definir',
      element: element.length <= 80 ? element : '',
      disciplines: '',
    }
  }
  switch (k) {
    case 'opening': {
      const label = isFrame(text) ? 'Marco' : /\bventan/.test(t) ? 'Ventana' : 'Vano'
      const element = label + (id?.includes(' y ') ? 's' : '') + (id ? ' ' + id : '')
      const disciplines = [
        /arquitectura|a-10/.test(t) && 'Arquitectura',
        /estructura|e-203/.test(t) && 'Estructuras',
      ]
        .filter(Boolean)
        .join(' · ')
      const subject = isFrame(text)
        ? 'Dimensiones del marco y del vano'
        : /ancho|luz|anchura/.test(t) && !/\b(?:alto|altura)\b/.test(t)
          ? 'Ancho libre del vano'
          : 'Dimensiones de la abertura'
      return { ...base, subject: subject + (id ? ' ' + id : ''), element, disciplines }
    }
    case 'duct': {
      const duct = /ventilacion|extraccion/.test(t) ? 'Ducto de ventilación' : 'Ducto'
      const beam = /viga|v[- ]?12/.test(t)
      return {
        ...base,
        subject: beam
          ? 'Interferencia del ducto con la viga' + (id ? ' ' + id : '')
          : 'Coordinación del ducto',
        element: duct + (beam ? ' y viga' + (id ? ' ' + id : '') : ''),
        disciplines: [/ventilacion|extraccion/.test(t) && 'Ventilación', beam && 'Estructuras']
          .filter(Boolean)
          .join(' · '),
      }
    }
    case 'finish':
      return {
        ...base,
        subject: /\bbano\b/.test(t) ? 'Terminación del piso del baño' : 'Terminación del recinto',
        element: /piso|pavimento/.test(t) ? 'Piso' : 'Revestimiento',
        disciplines: 'Arquitectura',
      }
    default:
      return {
        ...base,
        subject: text.replace(/\s+/g, ' ').slice(0, 110),
        element: '',
        disciplines: k === 'power' ? 'Electricidad' : k === 'water' ? 'Sanitaria' : '',
      }
  }
}

// Keep only an explicit shared introductory location. Never propagate a
// location embedded in a specific issue to a neighbouring clause.
function partition(segment: string): string[] {
  const normalized = fold(segment)
  // Two distinct locations can also be observations about the same element.
  const separators = [
    ...normalized.matchAll(/[;,\n]|\s+(?:y(?: tambien)?|tambien|ademas|luego|por otra parte|e)\s+/g),
  ]
  for (const match of separators.reverse()) {
    const left = segment.slice(0, match.index).trim()
    const right = segment.slice(match.index + match[0].length).trim()
    if (!left || !right || !kind(left) || !kind(right)) continue
    const different = kind(left) !== kind(right)
    const differentPlaces = conflicts(place(left), place(right))
    const leftCodes = openingCode(left)
    const rightCodes = openingCode(right)
    const differentElements = leftCodes && rightCodes && leftCodes !== rightCodes
    // In a list, the predicate applies to all codes. Separate independent reports
    // such as “V3 está fisurada y V4 no cierra” as before.
    if (
      !differentPlaces &&
      differentElements &&
      !/\b(?:vigas?|ductos?|conductos?)\b/.test(normalized) &&
      /\bv[- ]?\d{1,3}$/.test(fold(left)) &&
      /^(?:(?:la |el )?(?:ventana |vano |marco ))?v[- ]?\d{1,3}\b/.test(fold(right))
    )
      continue
    if (different || differentPlaces || differentElements) {
      // Avoid splitting a single definition between a door and its opening.
      if (
        !differentPlaces &&
        !differentElements &&
        /(?:\bentre\b|\bcruce de\b|\brelacion de\b)/.test(fold(left)) &&
        !/ejes?|\b[a-z] y [a-z]\b/.test(fold(left)) &&
        !/^(?:ancho|alto|altura|que|como|donde|si|necesito|tambien)\b/.test(fold(right))
      )
        continue
      return [...partition(left), ...partition(right)]
    }
  }
  // Two object names alone may describe a single interference.
  return [segment]
}

// A follow-up or operational consequence belongs to the previous observation.
function continuation(prev: string, part: string) {
  const t = fold(part)
  if (
    conflicts(place(prev), place(part)) ||
    /[?¿]|\b(?:ademas|tambien|otra|otro|falla|falta|presenta|hay|fisur\w*|grieta|fuga|roto|suelto|desaline\w*|no coincide|difiere|quedo mal)\b/.test(
      t,
    )
  )
    return false
  if (openingCode(prev) && openingCode(part) && openingCode(prev) !== openingCode(part)) return false
  if (
    /^(?:es (?:el|la|un|una)|son (?:los|las)|se trata de[l]?|corresponde[n]? a[l]?|me refiero a[l]?|afecta a[l]?|aplica a[l]?)\b/.test(
      t,
    )
  )
    return true
  const consequence =
    /\b(?:pedido|compra|orden|despacho|recepcion|entrega|trazado|fabricacion|trabajos?|montaje|instalacion|vaciado|faena|produccion)\b/
  return (
    consequence.test(t) &&
    /^(?:(?:tengo|tenemos|deje|dejamos|esta|quedo|sigue|el|la)\b.*\b(?:detenid[oa]|pendiente|parad[oa]|suspendid[oa]|en pausa|en espera)|(?:pare|paramos|detuve|detuvimos|no puedo|no podemos|no libere|no cerre)\b)/.test(
      t,
    )
  )
}

export function split(text: string): Topic[] {
  const input = text.trim().normalize('NFC')
  if (!input) return []
  const segments = input
    .replace(/^([^:!?\n]{2,120}):\s+/, (prefix, head: string) =>
      !kind(head) && location(place(head)) ? head + '\n' : prefix,
    )
    .split(
      /(?<!(?:depto|dpto|dpt|dto|rev|pág|págs|art|ej|nro|ref|fig|mts?|n\.[tpf]\.[ntf]|ee\.tt|e\.e\.t\.t)\.)(?<=[.!?])\s+|[;\n]+/iu,
    )
    .map((s) => s.trim())
    .filter(Boolean)
  const pieces: string[] = []
  const header: string[] = []
  for (const segment of segments) {
    const parts = partition(segment)
    for (const part of parts) {
      if (
        !kind(part) &&
        location(place(part)) &&
        !pieces.length &&
        !/\?|problema|falla|fisura|difier|diferenc|discrep|no coincide|no calza|no cuadra/i.test(part)
      ) {
        header.push(part)
        continue
      }
      const prev = pieces.at(-1)
      if (prev && continuation(prev, part)) {
        pieces[pieces.length - 1] += ' ' + part
        continue
      }
      if (prev && concreteContext(prev) && !conflicts(place(prev), place(part))) {
        const clarification = fold(part)
        const identifiesElement =
          concreteElement.test(clarification) &&
          !/^(?:otr[oa]|ademas|tambien|por otra parte|aparte)\b/.test(clarification) &&
          !/\b(?:tiene|presenta|falla|falta|fisura|no|otro|otra)\b/.test(clarification)
        const consequence =
          /^(?:tengo|tenemos|esta|quedo|sigue) (?:detenid[oa]|pendiente|parad[oa]|suspendid[oa]) (?:el |la )?(?:pedido|orden|vaciado|despacho|compra)\b/.test(
            clarification,
          )
        if (
          concreteElement.test(clarification) &&
          /\b(?:fisura|fisurado|grieta|agrietado|desalineado|desplomado)\b/.test(clarification)
        ) {
          pieces.push(part)
          continue
        }
        if (identifiesElement || consequence) {
          pieces[pieces.length - 1] += ' ' + part
          continue
        }
      }
      // Una frase de contexto seguida de una pregunta dependiente no
      // constituye dos solicitudes por el solo hecho de haber un punto.
      const dependentDetail =
        prev &&
        !/[?¿]/.test(prev) &&
        !conflicts(place(prev), place(part)) &&
        !kind(prev) &&
        !/^(?:otr[oa]|ademas|tambien|por otra parte|aparte)\b/.test(fold(part)) &&
        (/^(?:falta|necesito|hay que) (?:aclarar|confirmar|revisar|definir|resolver)l[oa]\b/.test(
          fold(part),
        ) ||
          /\b(?:esa misma|ese mismo|la misma|el mismo|difiere de|no coincide con)\b/.test(fold(part)))
      const followsContext =
        prev &&
        !kind(prev) &&
        !kind(part) &&
        !/[?¿]/.test(prev) &&
        !conflicts(place(prev), place(part)) &&
        !/^(?:otr[oa]|ademas|tambien|por otra parte|aparte)\b/.test(fold(part)) &&
        (/^¿/.test(part) ||
          (/^(?:en |para |respecto |sobre |segun |estamos |se |necesito )/.test(fold(prev)) &&
            !/^(?:hay|falta|tenemos|se observa)\b/.test(fold(part))))
      if (followsContext || dependentDetail) {
        pieces[pieces.length - 1] += ' ' + part
        continue
      }
      if (
        prev &&
        !kind(part) &&
        (!part.includes('?') || !prev.includes('?')) &&
        !/^(?:otro|otra|además|también)\b/iu.test(part) &&
        !conflicts(place(prev), place(part)) &&
        (kind(prev) ||
          /^(?:revisa|necesito|investiga|genera|prepara|consulta|gracias|solicito)\b/i.test(part))
      ) {
        pieces[pieces.length - 1] += ' ' + part
      } else if (
        prev &&
        kind(prev) &&
        kind(part) === kind(prev) &&
        !conflicts(place(prev), place(part)) &&
        (!openingCode(prev) || !openingCode(part) || openingCode(prev) === openingCode(part)) &&
        !prev.includes('?')
      ) {
        pieces[pieces.length - 1] += ' ' + part
      } else {
        pieces.push(part)
      }
    }
  }
  if (pieces.length < 2) return [topic(input)]
  const shared = header.join(' ')
  return pieces.map((part) =>
    topic(shared && !conflicts(place(shared), place(part)) ? shared + ' ' + part : part),
  )
}
