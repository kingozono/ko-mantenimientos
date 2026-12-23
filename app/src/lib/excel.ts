// Leer y escribir Excel (.xlsx) en el navegador, solo con lo que necesita el catálogo de artículos (23/12/2026).
// Un .xlsx es un ZIP con ficheros XML. El ZIP lo hace fflate (MIT, ya estaba en la app por el PDF); el XML, el navegador.
// Se hace aquí y no con una librería de Excel porque hace falta saber CÓMO se ve cada número: «21 %» se guarda como 0,21 y
// «09001» puede ser el número 9001 con formato de ceros. Una lectura que solo dé el número cambiaría el IVA o el código.
// Este fichero se carga con import() solo al exportar o al elegir un fichero: no engorda el arranque.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const XMLNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAX_FICHERO = 20 * 1024 * 1024
const MAX_DESCOMPRIMIDO = 200 * 1024 * 1024
export const MAX_FILAS_EXCEL = 50_000
const MAX_COLUMNAS = 1000

// ----------------------------------------------------------------------------- escribir

export type TipoColumna = 'texto' | 'euros' | 'numero' | 'fecha'
export type ColumnaExcel = { titulo: string; tipo: TipoColumna; ancho: number }
/** texto: string · euros: céntimos (entero) · numero: number · fecha: Date (se escribe la hora de Madrid). null: celda vacía. */
export type CeldaExcel = string | number | Date | null

const ESTILO: Record<TipoColumna, number> = { texto: 1, euros: 2, numero: 3, fecha: 4 }

/** Texto para XML. Lo que XML no admite va como lo escribe Excel (_x0007_), y lo que ya parece una de esas marcas se protege. */
const xml = (s: string) => s
  .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B-\u001F\uFFFE\uFFFF]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const deXml = (s: string) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)))

const letra = (i: number): string => (i < 26 ? '' : letra(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))

/** Número de serie de Excel de un instante, con la hora de Madrid. */
function serie(d: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 86_400_000 + 25_569
}

function celda(ref: string, tipo: TipoColumna, v: CeldaExcel): string {
  if (v === null || v === '') return ''
  const s = ESTILO[tipo]
  if (tipo === 'texto') {
    const t = String(v)
    if (t.length > 32_767) throw new Error('Hay un texto demasiado largo para una celda de Excel.')
    // Siempre como texto y nunca como fórmula, empiece por lo que empiece: es un tipo de celda, no se añade ni se quita nada.
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(t)}</t></is></c>`
  }
  if (tipo === 'euros') {
    const c = Number(v)
    return `<c r="${ref}" s="${s}"><v>${Math.trunc(c / 100)}.${String(c % 100).padStart(2, '0')}</v></c>`
  }
  return `<c r="${ref}" s="${s}"><v>${v instanceof Date ? serie(v) : Number(v)}</v></c>`
}

/** Un libro con una hoja: cabecera fija y con filtro. Las columnas de texto llevan además el formato «Texto» de Excel, para
 *  que al corregir una celda a mano no se coma los ceros ni convierta en fórmula lo que empieza por = + - @. */
export function escribirExcel(hoja: string, columnas: ColumnaExcel[], filas: CeldaExcel[][]): Uint8Array {
  const ultima = `${letra(columnas.length - 1)}${filas.length + 1}`
  const cuerpo = [`<row r="1">${columnas.map((c, i) => `<c r="${letra(i)}1" s="5" t="inlineStr"><is><t>${xml(c.titulo)}</t></is></c>`).join('')}</row>`]
  filas.forEach((f, n) => cuerpo.push(`<row r="${n + 2}">${columnas.map((c, i) => celda(`${letra(i)}${n + 2}`, c.tipo, f[i] ?? null)).join('')}</row>`))
  const ficheros: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${XMLNS}" xmlns:r="${REL}"><sheets><sheet name="${xml(hoja)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${XMLNS}"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts>`
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>'
      + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + `<cellXfs count="6">${[[0, 0], [49, 0], [164, 0], [0, 0], [165, 0], [49, 1]].map(([n, f]) => `<xf numFmtId="${n}" fontId="${f}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`).join('')}</cellXfs>`
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${XMLNS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho}" style="${ESTILO[c.tipo]}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${cuerpo.join('')}</sheetData><autoFilter ref="A1:${ultima}"/></worksheet>`,
  }
  return zipSync(Object.fromEntries(Object.entries(ficheros).map(([n, t]) => [n, strToU8(CAB + t)])))
}

// ----------------------------------------------------------------------------- leer

/** El fichero no se puede leer: el mensaje se enseña tal cual a la persona. */
export class ExcelIlegible extends Error {}

export type LecturaExcel = {
  hoja: string
  /** Cuántas hojas a la vista tiene el libro: se lee la primera. */
  hojas: number
  /** Todas las celdas como texto; la posición en la lista es la fila de Excel menos uno. */
  filas: string[][]
  /** Por columna, cuántas celdas son un NÚMERO sin ceros delante a la vista (en un código, los ceros se habrían perdido). */
  numericas: number[]
}

const hijos = (e: Element | Document, nombre: string) => [...e.getElementsByTagNameNS('*', nombre)]

function leerXml(partes: Record<string, Uint8Array>, nombre: string): Document | null {
  const b = partes[nombre]
  if (!b) return null
  const t = strFromU8(b).replace(/^\uFEFF/, '')
  if (/<!DOCTYPE/i.test(t)) throw new ExcelIlegible('El fichero no es un Excel normal y no se abre por seguridad.')
  const d = new DOMParser().parseFromString(t, 'application/xml')
  if (d.getElementsByTagName('parsererror').length) throw new ExcelIlegible('El fichero de Excel está dañado: ábrelo en Excel, guárdalo de nuevo y vuelve a elegirlo.')
  return d
}

/** Texto de una cadena de Excel (trozos con formato incluidos; sin la guía fonética). */
const textoDe = (e: Element) => deXml(hijos(e, 't').filter((t) => (t.parentNode as Element).localName !== 'rPh').map((t) => t.textContent ?? '').join(''))

type Formato = { porcentaje: boolean; ceros: number }
function leerFormatos(d: Document | null): Formato[] {
  if (!d) return []
  const propios = new Map(hijos(d, 'numFmt').map((n) => [n.getAttribute('numFmtId'), n.getAttribute('formatCode') ?? '']))
  const xfs = hijos(d, 'cellXfs')[0]
  return (xfs ? hijos(xfs, 'xf') : []).map((x) => {
    const id = x.getAttribute('numFmtId')
    const codigo = (propios.get(id) ?? '').replace(/"[^"]*"|\\./g, '')
    return { porcentaje: id === '9' || id === '10' || codigo.includes('%'), ceros: /^0{2,}(;.*)?$/.test(codigo) ? codigo.split(';')[0].length : 0 }
  })
}

/** Un número de Excel como se lee en España: coma decimal y sin puntos de millar («1.234» sería ambiguo). */
function textoNumero(v: string, f: Formato | undefined): { texto: string; pelado: boolean } {
  const n = Number(v)
  if (v.trim() === '' || !Number.isFinite(n)) return { texto: v, pelado: false }
  const limpio = Number((f?.porcentaje ? n * 100 : n).toPrecision(15))
  let t = Number.isInteger(limpio) ? BigInt(limpio).toString() : String(limpio).replace('.', ',')
  if (f?.ceros && Number.isInteger(limpio) && limpio >= 0) t = t.padStart(f.ceros, '0')
  return { texto: f?.porcentaje ? `${t} %` : t, pelado: !f?.ceros }
}

const columnaDe = (ref: string | null) => {
  const l = /^[A-Z]+/.exec(ref ?? '')?.[0]
  return l ? [...l].reduce((s, c) => s * 26 + c.charCodeAt(0) - 64, 0) - 1 : null
}
const unir = (base: string, destino: string) => {
  if (destino.startsWith('/')) return destino.slice(1)
  const r: string[] = base.split('/').slice(0, -1)
  for (const p of destino.split('/')) { if (p === '..') r.pop(); else if (p !== '.') r.push(p) }
  return r.join('/')
}

/** ¿Es un ZIP (y por tanto quizá un .xlsx)? ¿O un Excel antiguo (.xls) o con contraseña? Se mira el contenido, no el nombre. */
export function tipoFichero(b: Uint8Array): 'xlsx' | 'xls' | 'otro' {
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'xlsx'
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'xls'
  return 'otro'
}

export function leerExcel(bytes: Uint8Array): LecturaExcel {
  const tipo = tipoFichero(bytes)
  if (tipo === 'xls') throw new ExcelIlegible('Es un Excel antiguo (.xls) o tiene contraseña. Ábrelo en Excel, guárdalo como «Libro de Excel (.xlsx)» sin contraseña y vuelve a elegirlo.')
  if (tipo !== 'xlsx') throw new ExcelIlegible('El fichero no es un Excel (.xlsx).')
  if (bytes.length > MAX_FICHERO) throw new ExcelIlegible('El fichero es demasiado grande (más de 20 MB).')
  let partes: Record<string, Uint8Array>
  try {
    let total = 0
    partes = unzipSync(bytes, { filter: (f) => {
      if (!/\.(xml|rels)$/i.test(f.name)) return false
      total += f.originalSize
      if (total > MAX_DESCOMPRIMIDO) throw new ExcelIlegible('El fichero es demasiado grande por dentro: deja solo la lista de artículos y vuelve a elegirlo.')
      return true
    } })
  } catch (e) {
    if (e instanceof ExcelIlegible) throw e
    throw new ExcelIlegible('El fichero de Excel está dañado o a medias: vuelve a exportarlo y elígelo otra vez.')
  }

  const raiz = leerXml(partes, '_rels/.rels')
  const principal = raiz && hijos(raiz, 'Relationship').find((r) => /\/officeDocument$/.test(r.getAttribute('Type') ?? ''))?.getAttribute('Target')
  const libroRuta = unir('', principal ?? 'xl/workbook.xml')
  const libro = leerXml(partes, libroRuta)
  const enlaces = leerXml(partes, libroRuta.replace(/([^/]+)$/, '_rels/$1.rels'))
  if (!libro || !enlaces) throw new ExcelIlegible('El fichero no es un Excel (.xlsx): ábrelo en Excel, guárdalo como «Libro de Excel (.xlsx)» y vuelve a elegirlo.')
  const rels = hijos(enlaces, 'Relationship')
  const parte = (fin: RegExp) => { const t = rels.find((r) => fin.test(r.getAttribute('Type') ?? ''))?.getAttribute('Target'); return t ? unir(libroRuta, t) : '' }
  const visibles = hijos(libro, 'sheet').filter((s) => !/hidden/i.test(s.getAttribute('state') ?? ''))
  const primera = visibles[0]
  const id = primera && [...primera.attributes].find((a) => a.localName === 'id' && a.name !== 'id')?.value
  const destino = rels.find((r) => r.getAttribute('Id') === id)?.getAttribute('Target')
  const hoja = destino ? leerXml(partes, unir(libroRuta, destino)) : null
  if (!primera || !hoja) throw new ExcelIlegible('El Excel no tiene ninguna hoja con datos.')

  const cadenasXml = leerXml(partes, parte(/\/sharedStrings$/))
  const cadenas = cadenasXml ? hijos(cadenasXml, 'si').map(textoDe) : []
  const formatos = leerFormatos(leerXml(partes, parte(/\/styles$/)))

  const filas: string[][] = []
  const numericas: number[] = []
  let n = -1
  for (const f of hijos(hoja, 'row')) {
    const r = Number(f.getAttribute('r'))
    n = r > 0 ? r - 1 : n + 1
    let c = -1
    const fila: string[] = []
    for (const x of hijos(f, 'c')) {
      c = columnaDe(x.getAttribute('r')) ?? c + 1
      if (c >= MAX_COLUMNAS) break
      const t = x.getAttribute('t') ?? 'n'
      const v = hijos(x, 'v')[0]?.textContent ?? ''
      let texto = ''
      if (t === 's') texto = cadenas[Number(v)] ?? ''
      else if (t === 'inlineStr') texto = textoDe(x)
      else if (t === 'b') texto = v === '1' ? 'Sí' : v === '0' ? 'No' : ''
      else if (t === 'n') {
        const num = textoNumero(v, formatos[Number(x.getAttribute('s') ?? 0)])
        texto = num.texto
        if (num.pelado && n > 0) numericas[c] = (numericas[c] ?? 0) + 1
      } else texto = deXml(v)
      if (texto.trim() === '') continue
      while (fila.length < c) fila.push('')
      fila[c] = texto.trim()
    }
    if (!fila.length) continue
    if (n >= MAX_FILAS_EXCEL) throw new ExcelIlegible(`El Excel pasa de ${MAX_FILAS_EXCEL.toLocaleString('es-ES')} filas: divídelo.`)
    while (filas.length < n) filas.push([])
    filas[n] = fila
  }
  if (!filas.length) throw new ExcelIlegible('La primera hoja del Excel está vacía.')
  return { hoja: primera.getAttribute('name') ?? '', hojas: visibles.length, filas, numericas }
}
