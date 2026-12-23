// Leer y escribir Excel (23/12/2026). Solo datos ficticios; los ficheros se montan aquí, no hay ninguno en el repositorio.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { ExcelIlegible, escribirExcel, leerExcel, tipoFichero, type ColumnaExcel } from './excel'

const COL: ColumnaExcel[] = [{ titulo: 'Código', tipo: 'texto', ancho: 10 }, { titulo: 'Descripción', tipo: 'texto', ancho: 30 }, { titulo: 'Precio de venta', tipo: 'euros', ancho: 10 }]

/** Un .xlsx como los que hace Excel: textos en sharedStrings, formatos en styles y la hoja con el XML que se le dé. */
function libro(filas: string, extra: Record<string, string> = {}) {
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const f: Record<string, string> = {
    '_rels/.rels': `<Relationships xmlns="x"><Relationship Id="r1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="Oculta" sheetId="1" state="hidden" r:id="r9"/><sheet name="Lista" sheetId="2" r:id="r1"/><sheet name="Otra" sheetId="3" r:id="r2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="x"><Relationship Id="r1" Type="${R}/worksheet" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="r3" Type="${R}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="r4" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    'xl/sharedStrings.xml': `<sst xmlns="${M}"><si><t>Código</t></si><si><r><t>Lámpara </t></r><r><t>ficticia</t></r><rPh><t>no</t></rPh></si></sst>`,
    'xl/styles.xml': `<styleSheet xmlns="${M}"><numFmts><numFmt numFmtId="170" formatCode="00000000"/><numFmt numFmtId="171" formatCode="0.00\\ %"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet2.xml': `<worksheet xmlns="${M}"><sheetData>${filas}</sheetData></worksheet>`, ...extra,
  }
  return zipSync(Object.fromEntries(Object.entries(f).map(([n, t]) => [n, strToU8(t)])))
}

describe('Excel · ida y vuelta', () => {
  it('conserva los ceros a la izquierda, los signos y lo que empieza por = + - @, sin cambiar nada', () => {
    const textos = ['=1+1', '+34 ficticio', '-5 grados', '@ficticio', '  dos  espacios', 'a<b & "c"', 'línea 1\nlínea 2', 'raro \u0007 y _x0041_', "'apóstrofo"]
    const b = escribirExcel('Artículos', COL, textos.map((t, i) => [`0900100${i}`, t, 1205]))
    const r = leerExcel(b)
    expect(r.hoja).toBe('Artículos')
    expect(r.filas[0]).toEqual(['Código', 'Descripción', 'Precio de venta'])
    expect(r.filas.slice(1)).toEqual(textos.map((t, i) => [`0900100${i}`, t.trim(), '12,05']))
    // Es una celda de texto, no una fórmula, y con el formato «Texto» de Excel.
    const hoja = strFromU8(unzipSync(b)['xl/worksheets/sheet1.xml'])
    expect(hoja).toContain('<c r="B2" s="1" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>')
    expect(hoja).not.toContain('<f')
  })
  it('la fecha va con la hora de Madrid', () => {
    const b = escribirExcel('X', [{ titulo: 'F', tipo: 'fecha', ancho: 10 }], [[new Date('2026-12-23T20:06:00Z')], [new Date('2026-07-01T22:30:00Z')]])
    const v = [...strFromU8(unzipSync(b)['xl/worksheets/sheet1.xml']).matchAll(/<v>([\d.]+)<\/v>/g)].map((m) => new Date(Math.round((Number(m[1]) - 25569) * 86400) * 1000).toISOString().slice(0, 16))
    expect(v).toEqual(['2026-12-23T21:06', '2026-07-02T00:30'])
  })
})

describe('Excel · leer lo que exportan otros', () => {
  it('lee la primera hoja a la vista, con textos compartidos, huecos y los números como se ven', () => {
    const r = leerExcel(libro(
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>IVA</t></is></c></row>'
      + '<row r="3"><c r="A3" s="2"><v>9001001</v></c><c r="B3" t="s"><v>1</v></c><c r="C3" s="1"><v>0.21</v></c><c r="D3" t="b"><v>1</v></c><c r="E3"><v>1.234</v></c><c r="F3" s="3"><v>0.105</v></c><c r="G3"><v>1.2E3</v></c></row>'
      + '<row><c><v>9001002</v></c><c t="e"><v>#N/A</v></c><c t="str"><f>A1</f><v>calculado</v></c></row>'))
    expect(r).toMatchObject({ hoja: 'Lista', hojas: 2 })
    expect(r.filas).toEqual([
      ['Código', '', 'IVA'], [],
      // 09001001 era un número con formato de ceros; 21 % se guarda como 0,21; 1.234 es 1,234 y no mil doscientos.
      ['09001001', 'Lámpara ficticia', '21 %', 'Sí', '1,234', '10,5 %', '1200'],
      ['9001002', '#N/A', 'calculado'],
    ])
    expect(r.numericas[0]).toBe(1)
  })
  it('un fichero mal formado se explica y no rompe nada', () => {
    const bueno = escribirExcel('X', COL, [['1', 'Artículo ficticio', 1]])
    const mal = (b: Uint8Array) => { try { leerExcel(b); return 'leído' } catch (e) { return e instanceof ExcelIlegible ? e.message : `OTRO: ${(e as Error).message}` } }
    expect(mal(bueno.slice(0, bueno.length - 60))).toMatch(/dañado o a medias/)
    expect(mal(libro('<row><c>'))).toMatch(/está dañado/)
    expect(mal(libro('', { 'xl/worksheets/sheet2.xml': '<!DOCTYPE x [<!ENTITY a "b">]><worksheet/>' }))).toMatch(/por seguridad/)
    expect(mal(libro(''))).toMatch(/vacía/)
    expect(mal(zipSync({ 'nota.xml': strToU8('<a/>') }))).toMatch(/no es un Excel/)
    expect(mal(strToU8('Código;Descripción'))).toMatch(/no es un Excel/)
    expect(mal(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]))).toMatch(/Excel antiguo/)
    expect(tipoFichero(new Uint8Array())).toBe('otro')
  })
})
