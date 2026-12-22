/**
 * Minimal RFC 4180 CSV reader (quoted fields, "" escapes, CRLF or LF).
 * Same algorithm as client/src/appsflyerFile.ts; AppsFlyer quotes fields with
 * commas, such as Event Value JSON and user agents.
 */
export function* csvRecords(text: string): Generator<string[]> {
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < n) {
    const rec: string[] = [];
    for (;;) {
      let val: string;
      if (text.charCodeAt(i) === 34) {
        let j = i + 1;
        val = "";
        for (;;) {
          const k = text.indexOf('"', j);
          if (k < 0) { val += text.slice(j); i = n; break; }
          if (text.charCodeAt(k + 1) === 34) { val += text.slice(j, k + 1); j = k + 2; }
          else { val += text.slice(j, k); i = k + 1; break; }
        }
      } else {
        let k = i;
        while (k < n) { const c = text.charCodeAt(k); if (c === 44 || c === 10 || c === 13) break; k++; }
        val = text.slice(i, k);
        i = k;
      }
      rec.push(val);
      if (text.charCodeAt(i) === 44) { i++; continue; }
      if (text.charCodeAt(i) === 13) i++;
      if (text.charCodeAt(i) === 10) i++;
      break;
    }
    if (rec.length > 1 || rec[0] !== "") yield rec;
  }
}
