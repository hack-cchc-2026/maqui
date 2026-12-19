import { tool } from '@openai/agents'
import { z } from 'zod'
import { budget } from './limits'

const operands = z.object({
  operacion: z.enum(['pendiente', 'convertir', 'perfil', 'cabida']),
  lecturas: z
    .array(
      z.object({
        pageKey: z.string().min(1).max(100).describe('Clave de la vista abierta donde consta la lectura'),
        valor: z
          .string()
          .min(1)
          .max(90)
          .describe(
            'Valor literal con unidad. Sin separador de miles. Conserva el signo de cada nivel. Para secciones, coloca la unidad al final.',
          ),
      }),
    )
    .min(1)
    .max(4),
})

type Calculation = z.infer<typeof operands>
const units: Record<string, number> = {
  m: 1e9,
  cm: 1e7,
  mm: 1e6,
  um: 1000,
  micra: 1000,
  micras: 1000,
  micrometro: 1000,
  micrometros: 1000,
  '"': 25400000,
  in: 25400000,
  pulg: 25400000,
  pulgada: 25400000,
  pulgadas: 25400000,
}
function need(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function decimal(raw: string) {
  const parts = raw.trim().match(/^([+-]?)(\d{1,8})(?:[,.](\d{1,6}))?$/)
  need(parts, 'Transcribe una cifra decimal sin miles ni texto adicional.')
  const [, sign, integer, fraction = ''] = parts
  need(
    !(fraction.length === 3 && Number(integer) !== 0 && raw.includes('.')),
    'Confirma si el punto separa miles o decimales. Usa coma para decimales.',
  )
  return { num: Number(sign + integer + fraction), den: 10 ** fraction.length }
}

// Longitudes enteras en nanómetros. Las únicas aproximaciones ocurren en
// la presentación del porcentaje y del desnivel calculado con ese porcentaje.
function lengths(raw: string, level = false) {
  const literal = raw
    .trim()
    .toLowerCase()
    .replace(/[−–]/g, '-')
    .replace(/[μµ]/g, 'u')
    .replace(/[“”″]/g, '"')
    .replace(/ó/g, 'o')
  const unit = literal.match(/([a-z]+|")\.?$/)?.[1]
  need(unit && Object.hasOwn(units, unit), 'Indica la unidad documentada, en m, cm, mm, micras o pulgadas.')
  const factor = units[unit]
  return literal
    .replace(/([a-z]+|")\.?$/, '')
    .split(/[x×✕]/)
    .map((part) => {
      const v = part
        .trim()
        .replace(/(\d)([¼½¾])/, '$1 $2')
        .replace(/¼/g, '1/4')
        .replace(/½/g, '1/2')
        .replace(/¾/g, '3/4')
      const ratio = v.match(/^(?:(\d{1,4})\s+)?(\d{1,3})\/(\d{1,3})$/)
      let nm: number
      if (ratio) {
        const [, whole = '0', n, d] = ratio
        need(
          factor === units.in && [2, 4, 8, 16, 32, 64].includes(+d),
          'Solo se admiten fracciones usuales de pulgada.',
        )
        nm = ((Number(whole) * Number(d) + Number(n)) * factor) / Number(d)
      } else {
        const { num, den } = decimal(v)
        const product = BigInt(num) * BigInt(factor)
        need(product % BigInt(den) === 0n, 'La resolución mínima es un nanómetro.')
        nm = Number(product / BigInt(den))
      }
      need(
        Number.isSafeInteger(nm) && Math.abs(nm) <= 1e15 && (level || nm > 0),
        'Comprueba magnitud, signo y unidad.',
      )
      return nm
    })
}
export function scalar(raw: string, level = false) {
  const values = lengths(raw, level)
  need(values.length === 1, 'Indica una sola longitud por lectura.')
  return values[0]
}
const mm = (nm: number) => nm / 1e6
function compute({ operacion, lecturas }: Calculation) {
  const v = lecturas.map((r) => r.valor)
  if (operacion === 'pendiente') {
    need(v.length === 4, 'Orden requerido: nivel inicial, nivel final, largo horizontal y pendiente en %.')
    const delta = scalar(v[1], true) - scalar(v[0], true)
    const run = scalar(v[2])
    need(v[3].trim().endsWith('%'), 'Indica la pendiente en %.')
    const { num, den } = decimal(v[3].trim().slice(0, -1))
    need(num >= 0, 'Indica la magnitud de la pendiente en porcentaje positivo.')
    const horizontal = BigInt(run) * BigInt(num)
    const divisor = BigInt(100 * den)
    const residual = BigInt(Math.abs(delta)) * divisor - horizontal
    return {
      cambioNivelMm: mm(delta),
      pendienteCalculadaPorcentaje: Number(((Math.abs(delta) * 100) / run).toFixed(6)),
      desnivelSegunPendienteMm: mm(Number(horizontal) / Number(divisor)),
      desnivelAbsolutoMenosPrevistoMm: mm(Number(residual) / Number(divisor)),
      coincideExactamente: residual === 0n,
      condicion:
        'Solo si los extremos del largo horizontal coinciden con los niveles. Verificar redondeo antes de afirmar una incompatibilidad.',
    }
  }
  if (operacion === 'convertir') {
    need(v.length === 1 || v.length === 2, 'Indica una o dos longitudes con sus respectivas unidades.')
    const nums = v.map((s) => scalar(s))
    return {
      valores: nums.map((n) => ({ mm: mm(n), micras: n / 1000, metros: n / 1e9 })),
      ...(nums.length === 2 ? { diferenciaAbsolutaMm: mm(Math.abs(nums[0] - nums[1])) } : {}),
      condicion: 'Equivalencia de unidades únicamente. Verificar mismo elemento, magnitud y referencias.',
    }
  }
  need(v.length === 2, 'Indica dos juegos de dimensiones.')
  const [a, b] = v.map((s) => lengths(s))
  need(
    a.length === b.length && (a.length === 3 || (operacion === 'perfil' && a.length === 2)),
    'Transcribe ambas secciones en el mismo orden y número de componentes, con unidad al final.',
  )
  const delta = b.map((n, i) => n - a[i])
  const dimensions = { primeraMm: a.map(mm), segundaMm: b.map(mm), segundaMenosPrimeraMm: delta.map(mm) }
  if (operacion === 'perfil')
    return {
      ...dimensions,
      coincidenEnOrden: delta.every((d) => d === 0),
      condicion: 'Contraste nominal por componente, sin rotar, sustituir ni inferir equivalencia resistente.',
    }
  return {
    ...dimensions,
    ejesConDeficit: delta.flatMap((n, i) => (n < 0 ? [['ancho', 'largo', 'altura'][i]] : [])),
    condicion:
      'Solo si el hueco corresponde al elemento completo y coinciden orientación y referencias. No se consideran tolerancias ni holguras.',
  }
}

export function calculateGeometry(data: Calculation, validPage: (key: string) => boolean) {
  if (!data.lecturas.every((r) => validPage(r.pageKey)))
    return { corregir: 'Todas las lecturas deben proceder de vistas abiertas. Verifica las claves.' }
  try {
    return {
      ...compute(data),
      lecturas: data.lecturas,
      aviso: 'Cálculo condicional con datos transcritos. No autoriza ejecución.',
    }
  } catch (error) {
    return { corregir: error instanceof Error ? error.message : 'Revisa las lecturas.' }
  }
}

export function geometryTool(
  charge: () => void,
  record: (s: string) => void,
  validPage: (key: string) => boolean,
  remember?: (text: string) => void,
  rejected?: () => void,
) {
  return tool({
    name: 'calcular_geometria',
    description:
      'Cálculo auxiliar sin clave comparison. pendiente: niveles inicial y final, largo horizontal, porcentaje. convertir: una o dos longitudes con unidad, también micras o pulgadas. perfil: dos secciones A×B o A×B×espesor. cabida: elemento seguido del hueco, ambos ancho×largo×altura. Cita las páginas originales.',
    parameters: operands,
    errorFunction: null,
    timeoutMs: budget.operationMs,
    timeoutBehavior: 'raise_exception',
    execute: (data) => {
      charge()
      const result = calculateGeometry(data, validPage)
      if ('corregir' in result) rejected?.()
      else {
        record('Cálculo condicional · ' + data.operacion)
        remember?.(JSON.stringify(result))
      }
      return result
    },
  })
}
