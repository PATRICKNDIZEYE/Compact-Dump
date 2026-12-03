// Tiny real files for the viewer tests and screenshots: a PDF, an XLSX, a PNG.
import * as XLSX from 'xlsx';

export function makePdf(lines = ['Compact quarterly brief', 'Revenue is up, churn is down.']) {
  const content = `BT /F1 26 Tf 72 700 Td (${lines[0]}) Tj ET\n` + lines.slice(1).map((l, i) => `BT /F1 14 Tf 72 ${660 - i * 24} Td (${l}) Tj ET\n`).join('');
  const objs = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${content.length}>>\nstream\n${content}endstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export function makeXlsx() {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Region', 'Q1', 'Q2', 'Q3'], ['North', 120, 135, 150], ['South', 98, 110, 121], ['East', 143, 150, 161], ['West', 87, 92, 105],
  ]), 'Revenue');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Owner', 'Target'], ['Amara', 'Renewals'], ['Kwame', 'Expansion']]), 'Targets');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

// 2x2 red PNG
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP8z8Dwn4EIwESMolGFeBUCAF8aAQUQTC4wAAAAAElFTkSuQmCC', 'base64');
