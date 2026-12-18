// A very small PDF writer: one or more US Letter pages with text (Helvetica / Helvetica-Bold), lines and filled boxes.
// Enough for salary slips, with no extra package. Coordinates are in points from the top-left corner (612 x 792).
const W = 612; const H = 792;

// Helvetica character widths (per 1000 units of font size) for the printable ASCII characters, from the standard font metrics.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELV_B = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
/** Characters the standard fonts cannot show are replaced with simple ones. */
const plain = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/·/g, '-')
  .replace(/[^\x20-\x7e]/g, '?');
export function textWidth(text, size, bold = false) {
  const t = bold ? HELV_B : HELV;
  return [...plain(text)].reduce((a, c) => a + (t[c.charCodeAt(0) - 32] ?? 556), 0) * size / 1000;
}
/** Cuts text to fit a width, ending with "..." when it was too long. */
export function fit(text, size, width, bold = false) {
  let s = plain(text);
  if (textWidth(s, size, bold) <= width) return s;
  while (s && textWidth(`${s}...`, size, bold) > width) s = s.slice(0, -1);
  return `${s}...`;
}
const esc = (s) => plain(s).replace(/[\\()]/g, (c) => `\\${c}`);
const num = (n) => (Math.round(n * 100) / 100).toString();
const rgb = (hex) => { const v = parseInt(hex.replace('#', ''), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => num(c / 255)).join(' '); };

/** A page you draw on: page.text(x, y, text, { size, bold, color, align: left|right|center }), page.line(...), page.box(...). */
export function newPage() {
  const ops = [];
  return {
    ops,
    text(x, y, text, { size = 10, bold = false, color = '#111111', align = 'left' } = {}) {
      const w = textWidth(text, size, bold);
      const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
      ops.push(`BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgb(color)} rg ${num(left)} ${num(H - y)} Td (${esc(text)}) Tj ET`);
    },
    line(x1, y1, x2, y2, { width = 0.5, color = '#cccccc' } = {}) { ops.push(`${num(width)} w ${rgb(color)} RG ${num(x1)} ${num(H - y1)} m ${num(x2)} ${num(H - y2)} l S`); },
    box(x, y, w, h, { fill = '#f3f4f6', stroke = null } = {}) {
      ops.push(`${rgb(fill)} rg ${stroke ? `${rgb(stroke)} RG 0.5 w ` : ''}${num(x)} ${num(H - y - h)} ${num(w)} ${num(h)} re ${stroke ? 'B' : 'f'}`);
    },
  };
}

/** The finished PDF file (a Buffer). */
export function buildPdf(pages, { title = 'Document', author = 'ShiftDesk' } = {}) {
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null); const pagesId = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = pages.map((p) => {
    const content = p.ops.join('\n');
    const c = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
    return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`);
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title (${esc(title)}) /Author (${esc(author)}) /Producer (ShiftDesk) >>`);
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
export const PAGE = { W, H };
