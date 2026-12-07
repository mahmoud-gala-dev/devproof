/** A small, predictable Markdown renderer: no raw HTML passes through. */
export function renderMarkdown(markdown: string): string {
  const escape = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inline = (text: string): string =>
    escape(text).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  const out: string[] = [];
  let inList = false;
  let inCode = false;
  let inTable = false;
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
  const closeTable = () => { if (inTable) { out.push('</tbody></table>'); inTable = false; } };

  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) {
      closeList(); closeTable();
      out.push(inCode ? '</code></pre>' : '<pre><code>');
      inCode = !inCode;
      continue;
    }
    if (inCode) { out.push(escape(line)); continue; }
    if (/^\s*$/.test(line)) { closeList(); closeTable(); continue; }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      closeList(); closeTable();
      const level = heading[1]!.length;
      out.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      closeTable();
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${inline(line.replace(/^\s*[-*]\s+/, ''))}</li>`);
      continue;
    }
    if (/^\|.*\|$/.test(line)) {
      closeList();
      const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
      if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
      if (!inTable) {
        out.push('<table><thead><tr>' + cells.map((cell) => `<th>${inline(cell)}</th>`).join('') + '</tr></thead><tbody>');
        inTable = true;
      } else {
        out.push('<tr>' + cells.map((cell) => `<td>${inline(cell)}</td>`).join('') + '</tr>');
      }
      continue;
    }
    closeList(); closeTable();
    out.push(`<p>${inline(line)}</p>`);
  }
  closeList(); closeTable();
  if (inCode) out.push('</code></pre>');
  return out.join('\n');
}

export function renderHtmlDocument(title: string, markdown: string, branding?: { company?: string; client?: string }): string {
  const body = renderMarkdown(markdown);
  const header = branding?.company || branding?.client
    ? `<header><div>${branding.company ?? ''}</div><div>${branding.client ?? ''}</div></header>`
    : '';
  const safeTitle = title.replace(/[<>&]/g, '');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${safeTitle}</title>
<style>
 body{font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.6;color:#111827;max-width:900px;margin:40px auto;padding:0 24px}
 h1{font-size:28px;border-bottom:1px solid #e5e7eb;padding-bottom:8px} h2{font-size:22px;margin-top:32px} h3{font-size:18px}
 code{background:#f3f4f6;padding:1px 4px;border-radius:4px;font-size:90%}
 pre{background:#f9fafb;border:1px solid #e5e7eb;padding:12px;overflow:auto;border-radius:6px}
 table{border-collapse:collapse;width:100%;margin:12px 0} th,td{border:1px solid #e5e7eb;padding:6px 8px;text-align:left;font-size:14px}
 header{display:flex;justify-content:space-between;font-size:12px;color:#6b7280;border-bottom:1px solid #e5e7eb;padding-bottom:8px;margin-bottom:24px}
 ul{padding-left:22px}
</style></head><body>${header}${body}</body></html>`;
}
