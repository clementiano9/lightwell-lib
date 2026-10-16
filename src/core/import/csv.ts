// RFC 4180 reader: quoted fields, doubled quotes, newlines inside quotes, CRLF, a byte order mark.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let started = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const endField = () => {
    row.push(field);
    field = "";
    started = false;
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && !started) {
      quoted = true;
      started = true;
    } else if (c === ",") endField();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      endRow();
    } else {
      field += c;
      started = true;
    }
  }
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

export interface CsvTable {
  header: string[];
  records: Array<Record<string, string>>;
}

// Header names are lower-cased and trimmed so `URL`, `Url` and ` url` are the same column.
export function readCsvTable(text: string): CsvTable {
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const records = rows.slice(1).map((r) => {
    const rec: Record<string, string> = {};
    header.forEach((h, i) => {
      if (h) rec[h] = (r[i] ?? "").trim();
    });
    return rec;
  });
  return { header, records };
}

// Unix seconds, Unix milliseconds or an ISO 8601 string.
export function parseWhen(raw: string | undefined): Date | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  const d = /^\d{9,13}$/.test(s) ? new Date(s.length >= 12 ? Number(s) : Number(s) * 1000) : new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
}
