import { memo, type ReactNode } from "react";

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const token = m[0];
    if (token.startsWith("**")) parts.push(<strong key={i++}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`")) parts.push(<code key={i++}>{token.slice(1, -1)}</code>);
    else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (link) {
        parts.push(
          <a key={i++} href={link[2]} target="_blank" rel="noreferrer">
            {link[1]}
          </a>,
        );
      } else parts.push(token);
    }
    last = m.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function withBreaks(text: string, key: string): ReactNode {
  const lines = text.split("\n");
  if (lines.length === 1) return inline(text);
  const out: ReactNode[] = [];
  lines.forEach((line, i) => {
    if (i) out.push(<br key={`${key}-br-${i}`} />);
    out.push(<span key={`${key}-ln-${i}`}>{inline(line)}</span>);
  });
  return out;
}

function isUl(line: string): boolean {
  return /^[-*]\s+/.test(line);
}

function isOl(line: string): boolean {
  return /^\d+\.\s+/.test(line);
}

function isHeading(line: string): number {
  const m = /^(#{1,4})\s+/.exec(line);
  return m ? m[1].length : 0;
}

function isTableRow(line: string): boolean {
  return /^\s*\|.+\|\s*$/.test(line);
}

function isTableSep(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function parseTable(rows: string[]): ReactNode {
  const cells = rows
    .filter((r) => !isTableSep(r))
    .map((r) =>
      r
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim()),
    );
  if (!cells.length) return null;
  const head = cells[0];
  const body = cells.slice(1);
  return (
    <table className="md-table">
      <thead>
        <tr>
          {head.map((c, i) => (
            <th key={i}>{inline(c)}</th>
          ))}
        </tr>
      </thead>
      {body.length > 0 && (
        <tbody>
          {body.map((row, ri) => (
            <tr key={ri}>
              {row.map((c, ci) => (
                <td key={ci}>{inline(c)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      )}
    </table>
  );
}

function renderProse(block: string, keyPrefix: string): ReactNode[] {
  const lines = block.replace(/\r\n/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trimEnd();
    if (!t.trim()) {
      i += 1;
      continue;
    }
    const heading = isHeading(t);
    if (heading) {
      const Tag = heading <= 2 ? "h3" : "h4";
      out.push(
        <Tag key={`${keyPrefix}-h-${i}`}>{inline(t.replace(/^#{1,4}\s+/, ""))}</Tag>,
      );
      i += 1;
      continue;
    }
    if (isTableRow(t)) {
      const rows: string[] = [];
      const start = i;
      while (i < lines.length && isTableRow(lines[i].trimEnd())) {
        rows.push(lines[i].trimEnd());
        i += 1;
      }
      out.push(
        <div key={`${keyPrefix}-tbl-${start}`} className="md-table-wrap">
          {parseTable(rows)}
        </div>,
      );
      continue;
    }
    if (isUl(t)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && isUl(lines[i].trimEnd())) {
        items.push(lines[i].trimEnd().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      out.push(
        <ul key={`${keyPrefix}-ul-${start}`} className="md-list">
          {items.map((item, li) => (
            <li key={li}>{inline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (isOl(t)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && isOl(lines[i].trimEnd())) {
        items.push(lines[i].trimEnd().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      out.push(
        <ol key={`${keyPrefix}-ol-${start}`} className="md-list">
          {items.map((item, li) => (
            <li key={li}>{inline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    const para: string[] = [];
    const start = i;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !isHeading(lines[i].trimEnd()) &&
      !isUl(lines[i].trimEnd()) &&
      !isOl(lines[i].trimEnd()) &&
      !isTableRow(lines[i].trimEnd())
    ) {
      para.push(lines[i].trimEnd());
      i += 1;
    }
    if (!para.length) {
      i += 1;
      continue;
    }
    out.push(
      <p key={`${keyPrefix}-p-${start}`} className="md-p">
        {withBreaks(para.join("\n"), `${keyPrefix}-p-${start}`)}
      </p>,
    );
  }
  return out;
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const blocks = text.split(/```/);
  const out: ReactNode[] = [];
  blocks.forEach((block, idx) => {
    if (idx % 2 === 1) {
      const nl = block.indexOf("\n");
      const lang = nl >= 0 ? block.slice(0, nl).trim() : "";
      const code = nl >= 0 ? block.slice(nl + 1) : block;
      out.push(
        <pre key={`c${idx}`} className="md-code" data-lang={lang || undefined}>
          <code>{code.replace(/\n$/, "")}</code>
        </pre>,
      );
      return;
    }
    out.push(...renderProse(block, `b${idx}`));
  });
  return <div className="md">{out}</div>;
});
