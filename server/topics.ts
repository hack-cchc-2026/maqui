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
  const room = t.match(
    /\b(bano|dormitorio|cocina|sala de estar|terraza|lavadero|pasillo|logia|living|comedor|bodega)\b/,
  )?.[1]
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
    room && room[0].toUpperCase() + room.slice(1).replace('ano', 'año'),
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
  return (Object.keys(signals) as Kind[]).find((k) => signals[k].test(t))
}
export function isFrame(text: string) {
  return /\b(?:marcos?|d-108)\b/.test(fold(text))
}
export function openingCode(text: string) {
  const id = fold(text).match(/\bv[- ]?(\d{1,3})\b/)?.[1]
  return id ? 'V-' + id.padStart(2, '0') : undefined
}

function topic(text: string): Topic {
  const k = kind(text)
  const id = openingCode(text)
  const t = fold(text)
  const locationText = location(place(text))
  const base = { location: locationText, text }
  switch (k) {
    case 'opening': {
      const element =
        (isFrame(text) ? 'Marco' : /\bventan/.test(t) ? 'Ventana' : 'Vano') + (id ? ' ' + id : '')
      const disciplines = [
        /arquitectura|a-10/.test(t) && 'Arquitectura',
        /estructura|e-203/.test(t) && 'Estructuras',
      ]
        .filter(Boolean)
        .join(' · ')
      const subject = isFrame(text)
        ? 'Dimensiones del marco y del vano'
        : /ancho|luz|anchura/.test(t)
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
    const differentElements =
      openingCode(left) && openingCode(right) && openingCode(left) !== openingCode(right)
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

export function split(text: string): Topic[] {
  const input = text.trim().normalize('NFC')
  if (!input) return []
  const segments = input
    .replace(/^([^:!?\n]{2,120}):\s+/, (prefix, head: string) =>
      !kind(head) && location(place(head)) ? head + '\n' : prefix,
    )
    .split(/(?<!(?:depto|dpto|dpt|dto|rev|pág|art|ej|nro)\.)(?<=[.!?])\s+|[;\n]+/iu)
    .map((s) => s.trim())
    .filter(Boolean)
  const pieces: string[] = []
  const header: string[] = []
  for (const segment of segments) {
    const parts = partition(segment)
    for (const part of parts) {
      if (!kind(part) && location(place(part)) && !pieces.length && !/\?|problema|falla|fisura/i.test(part)) {
        header.push(part)
        continue
      }
      const prev = pieces.at(-1)
      // Una frase de contexto seguida de una pregunta dependiente no
      // constituye dos solicitudes por el solo hecho de haber un punto.
      const followsContext =
        prev &&
        !kind(prev) &&
        !kind(part) &&
        !/[?¿]/.test(prev) &&
        !conflicts(place(prev), place(part)) &&
        !/^(?:otra?\b|ademas|tambien|por otra parte|aparte)\b/.test(fold(part)) &&
        (/^¿/.test(part) ||
          (/^(?:en |para |respecto |sobre |segun |estamos |se |necesito )/.test(fold(prev)) &&
            !/^(?:hay|falta|tenemos|se observa)\b/.test(fold(part))))
      if (followsContext) {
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
