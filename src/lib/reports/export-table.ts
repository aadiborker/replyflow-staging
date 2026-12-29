/** Client-side table export: CSV, Excel (SpreadsheetML), print-to-PDF. */

export function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function toCsv(headers: string[], rows: string[][]): string {
  const lines = [
    headers.map(csvEscape).join(","),
    ...rows.map((row) => row.map(csvEscape).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Excel 2003 XML — opens in Excel, Sheets, and LibreOffice. Saved as .xls. */
export function toExcelXml(
  sheetName: string,
  headers: string[],
  rows: string[][],
): string {
  const name = xmlEscape(sheetName.slice(0, 31) || "Sheet1");
  const headerRow = `<Row>${headers
    .map((h) => `<Cell><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`)
    .join("")}</Row>`;
  const body = rows
    .map(
      (row) =>
        `<Row>${row
          .map((cell) => {
            const n = Number(cell);
            if (cell !== "" && Number.isFinite(n) && /^-?\d+(\.\d+)?$/.test(cell)) {
              return `<Cell><Data ss:Type="Number">${cell}</Data></Cell>`;
            }
            return `<Cell><Data ss:Type="String">${xmlEscape(cell)}</Data></Cell>`;
          })
          .join("")}</Row>`,
    )
    .join("");
  return (
    `<?xml version="1.0"?>` +
    `<?mso-application progid="Excel.Sheet"?>` +
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"` +
    ` xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
    `<Worksheet ss:Name="${name}"><Table>` +
    `${headerRow}${body}` +
    `</Table></Worksheet></Workbook>`
  );
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadTextFile(
  filename: string,
  mime: string,
  contents: string,
): void {
  downloadBlob(filename, new Blob([contents], { type: mime }));
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function u16(n: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, true);
  return b;
}

function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const len = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(len);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function zipStore(
  files: Array<{ name: string; data: Uint8Array }>,
): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const local = concatBytes([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(file.data.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      name,
      file.data,
    ]);
    locals.push(local);
    centrals.push(
      concatBytes([
        u32(0x02014b50),
        u16(20),
        u16(20),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(crc),
        u32(file.data.length),
        u32(file.data.length),
        u16(name.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        name,
      ]),
    );
    offset += local.length;
  }
  const centralDir = concatBytes(centrals);
  return concatBytes([
    ...locals,
    centralDir,
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
}

function colLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Real Office Open XML workbook so Excel opens the .xlsx without a format warning. */
export function toXlsxBlob(
  sheetName: string,
  headers: string[],
  rows: string[][],
): Blob {
  const enc = new TextEncoder();
  const name = xmlEscape((sheetName || "Sheet1").slice(0, 31));
  const all = [headers, ...rows];
  const sheetRows = all
    .map((row, rIdx) => {
      const r = rIdx + 1;
      const cells = row
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${r}`;
          if (val !== "" && /^-?\d+(\.\d+)?$/.test(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r}">${cells}</row>`;
    })
    .join("");

  const files = [
    {
      name: "[Content_Types].xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="xml" ContentType="application/xml"/>` +
          `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
          `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
          `</Types>`,
      ),
    },
    {
      name: "_rels/.rels",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
          `</Relationships>`,
      ),
    },
    {
      name: "xl/workbook.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"` +
          ` xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
          `<sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets>` +
          `</workbook>`,
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `</Relationships>`,
      ),
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
          `<sheetData>${sheetRows}</sheetData>` +
          `</worksheet>`,
      ),
    },
  ];

  return new Blob([zipStore(files)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export type PrintBar = { label: string; value: number };
export type PrintMetaRow = { label: string; value: string };

function campaignPrintHtml(
  title: string, subtitle: string, headers: string[], rows: string[][],
) {
  const single = rows.length === 1;
  const number = (value: string) =>
    /^\d+$/.test(value) ? Number(value).toLocaleString("en-IN") : xmlEscape(value);
  const campaigns = rows.map((row) => {
    const values = new Map(headers.map((key, index) => [key, row[index] ?? ""]));
    const raw = (key: string) => values.get(key) ?? "";
    const text = (key: string) => xmlEscape(raw(key));
    const count = (key: string) => number(raw(key));
    const sent = Number(raw("Sent"));
    const stages = [
      ["Sent", ""], ["Delivered", "Delivery %"], ["Read", "Read %"], ["Replied", "Reply %"],
    ];
    const outcomes = ["Recipients", "Failed", "Retry eligible", "Delivered after retry", "Quick replies"];
    if (single) {
      return `<section>
        <h2>${text("Campaign")}</h2>
        <div class="details"><span>Template <b>${text("Template")}</b></span>
          <span>Start (IST) <b>${text("Start (IST)")}</b></span><span>Status <b>${text("Status")}</b></span></div>
        <table><thead><tr><th>Message stage</th><th>Count</th><th>Rate</th><th>Share of sent</th></tr></thead>
        <tbody>${stages.map(([key, rate]) => {
          const width = sent > 0 ? Math.min(100, Math.max(0, Number(raw(key)) / sent * 100)) : 0;
          const basis = key === "Delivered" ? "sent" : "delivered";
          return `<tr><td>${key}</td><td>${count(key)}</td>
            <td>${rate && raw(rate).endsWith("%") ? text(rate) + " of " + basis : "&mdash;"}</td>
            <td><div class="track"><div style="width:${width}%"></div></div></td></tr>`;
        }).join("")}</tbody></table>
        <div class="outcomes">${outcomes.map(key =>
          `<div>${key}<strong>${count(key)}</strong></div>`).join("")}</div>
      </section>`;
    }
    return `<tr><td><b>${text("Campaign")}</b><small>${text("Template")}</small></td>
      <td>${text("Start (IST)").replace(" ", "<br>")}<small>${text("Status")}</small></td>
      <td>${count("Recipients")}</td>
      ${stages.map(([key, rate])=>`<td>${count(key)}<small>${text(rate)}</small></td>`).join("")}
      ${outcomes.slice(1).map(key=>`<td>${count(key)}</td>`).join("")}</tr>`;
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${xmlEscape(title)}</title>
  <style>
    @page { size: ${single ? "252mm 156mm" : "A4 landscape"}; margin: 0 }
    * { box-sizing:border-box; print-color-adjust:exact; -webkit-print-color-adjust:exact }
    body { margin:0; padding:9mm; font:14px/1.4 Arial,sans-serif; color:#142d40; font-variant-numeric:tabular-nums }
    header { display:flex; align-items:center; justify-content:space-between; gap:16px; padding-bottom:12px; border-bottom:2px solid #008964 }
    h1,h2 { margin:0; font-size:21px; overflow-wrap:anywhere }
    h2 { margin:20px 0 6px; font-size:25px }
    header span,.details,small { color:#516575 }
    .details { display:flex; flex-wrap:wrap; gap:8px 26px; overflow-wrap:anywhere }
    .details b { margin-left:5px; color:#142d40 }
    table { border-collapse:collapse; width:100%; margin-top:20px; font-size:${single?"15px":"11px"} }
    th,td { padding:${single?"11px 14px":"6px"}; text-align:right; border-bottom:1px solid #dce6e7 }
    th { color:#244c48; background:#eaf5f2; font-size:.91em }
    td { white-space:nowrap }
    th:first-child,td:first-child { text-align:left; width:24%; white-space:normal; overflow-wrap:anywhere }
    tr { break-inside:avoid }
    tbody tr:nth-child(even) { background:#f7fafb }
    small { display:block; font-size:10px }
    .track { width:100%; min-width:140px; background:#dfeeea; border-radius:5px; overflow:hidden }
    .track div { height:9px; background:#008964 }
    .outcomes { display:grid; grid-template-columns:repeat(5,1fr); margin-top:22px; padding:14px 0; background:#f1f6f7; font-size:13px; color:#516575 }
    .outcomes div { padding:0 12px; border-left:1px solid #dce6e7 }
    strong { display:block; color:#142d40; font-size:21px; margin-top:3px }
  </style></head><body>
  <header><h1>${xmlEscape(title)}</h1><span>${xmlEscape(subtitle)}</span></header>
  ${single ? campaigns : `<table><thead><tr><th>Campaign / Template</th><th>Start (IST)<br>Status</th>
    <th>Recipients</th><th>Sent</th><th>Delivered</th><th>Read</th><th>Replied</th><th>Failed</th>
    <th>Retry<br>eligible</th><th>Delivered<br>after retry</th><th>Quick<br>replies</th></tr></thead>
    <tbody>${campaigns}</tbody></table>`}
  </body></html>`;
}

export function buildPrintableTableHtml(
  title: string,
  subtitle: string,
  headers: string[],
  rows: string[][],
  meta: PrintMetaRow[] = [],
  bars: PrintBar[] = [],
): string {
  if (rows.length && headers[0] === "Campaign" && headers.includes("Delivery %") && headers.includes("Start (IST)")) {
    return campaignPrintHtml(title, subtitle, headers, rows);
  }
  const peak = Math.max(1, ...bars.map(bar => bar.value));
  const chart = bars.length ? '<section style="break-inside:avoid;margin:14px 0">' +
    bars.map(bar => `
      <div style="display:grid;grid-template-columns:100px 1fr 90px;gap:10px;font-size:12px;margin:6px 0">
        <span>${xmlEscape(bar.label)}</span>
        <span style="border-bottom:10px solid #059669;width:${100 * bar.value / peak}%"></span>
        <b>${bar.value.toLocaleString()}</b>
      </div>`).join('') + '</section>' : '';
  const th = headers.map((h) => `<th>${xmlEscape(h)}</th>`).join("");
  const body = rows
    .map(
      (row) =>
        `<tr>${row.map((c) => `<td>${xmlEscape(c)}</td>`).join("")}</tr>`,
    )
    .join("");
  const metaBlock =
    meta.length === 0
      ? ""
      : `<dl class="meta">${meta
          .map(
            (row) =>
              `<div><dt>${xmlEscape(row.label)}</dt><dd>${xmlEscape(row.value)}</dd></div>`,
          )
          .join("")}</dl>`;
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${xmlEscape(title)}</title>
  <style>
    ${bars.length ? "@page { size: landscape; margin: 10mm } body table {font-size:10px;overflow-wrap:anywhere} body td,body th {padding:4px} tr {break-inside:avoid}" : ""}
    body { font-family: Arial, sans-serif; color: #111; margin: 24px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .subtitle { font-size: 12px; color: #555; margin: 0 0 12px; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin: 0 0 16px; }
    .meta div { display: flex; gap: 8px; font-size: 12px; }
    .meta dt { color: #555; min-width: 110px; font-weight: 600; }
    .meta dd { margin: 0; }
    table { border-collapse: collapse; width: 100%; font-size: 12px; }
    th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; }
    th { background: #f3f3f3; }
    .footer { margin-top: 16px; font-size: 10px; color: #777; }
    @media print { body { margin: 12px; } .meta { grid-template-columns: 1fr 1fr; } }
  </style>
</head>
<body>
  <h1>${xmlEscape(title)}</h1>
  <p class="subtitle">${xmlEscape(subtitle)}</p>
  ${metaBlock}
  ${chart}
  <table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>
</body>
</html>`;
}

/**
 * Opens the browser print dialog from a hidden iframe.
 * `window.open(..., "noopener")` returns null, so a popup path is a no-op.
 */
export function printTableAsPdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: string[][],
  meta: PrintMetaRow[] = [],
  bars: PrintBar[] = [],
): boolean {
  if (typeof document === "undefined") return false;
  const html = buildPrintableTableHtml(title, subtitle, headers, rows, meta, bars);
  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", title);
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    iframe.remove();
  };

  const win = iframe.contentWindow;
  if (!win) {
    cleanup();
    return false;
  }

  win.addEventListener("afterprint", cleanup);
  window.setTimeout(cleanup, 120_000);

  iframe.addEventListener("load", () => {
    if (!iframe.contentDocument?.querySelector("table")) return;
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        cleanup();
      }
    }, 50);
  });
  iframe.srcdoc = html;
  return true;
}
