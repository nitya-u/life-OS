/** Small markdown renderer for Martha's plans and reviews: headings, lists, tables, bold. */
function inline(text: string, key: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={`${key}-${i}`}>{p.slice(2, -2)}</strong> : <span key={`${key}-${i}`}>{p}</span>));
}

export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const k = `l${i}`;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.trim().startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      out.push(
        <div key={k} className="scroll-x my-2">
          <table className="w-full text-left text-xs">
            <thead>
              <tr>{head.map((c, j) => <th key={j} className="border-b border-line px-2 py-1 font-medium text-muted">{inline(c, `${k}h${j}`)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri}>{r.map((c, j) => <td key={j} className="border-b border-line px-2 py-1 align-top">{inline(c, `${k}${ri}${j}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      out.push(<p key={k} className={h[1].length <= 2 ? "mt-3 text-sm font-semibold" : "mt-2 text-[13px] font-medium"}>{inline(h[2], k)}</p>);
      i++;
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ""));
      out.push(<ul key={k} className="my-1 list-disc space-y-0.5 pl-5 text-sm">{items.map((t, j) => <li key={j}>{inline(t, `${k}${j}`)}</li>)}</ul>);
      continue;
    }
    out.push(<p key={k} className="my-1 text-sm">{inline(line, k)}</p>);
    i++;
  }
  return <div className={className}>{out}</div>;
}
