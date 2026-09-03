import type { ReactNode } from "react";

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

export function Markdown({ text }: { text: string }) {
  const blocks = text.split(/```/);
  const out: ReactNode[] = [];
  blocks.forEach((block, idx) => {
    if (idx % 2 === 1) {
      const nl = block.indexOf("\n");
      const code = nl >= 0 ? block.slice(nl + 1) : block;
      out.push(
        <pre key={`c${idx}`} className="md-code">
          <code>{code.replace(/\n$/, "")}</code>
        </pre>,
      );
      return;
    }
    const lines = block.split("\n");
    const acc: string[] = [];
    const flush = (key: string) => {
      if (!acc.length) return;
      out.push(
        <p key={key} className="md-p">
          {inline(acc.join(" "))}
        </p>,
      );
      acc.length = 0;
    };
    lines.forEach((line, li) => {
      const t = line.trimEnd();
      if (!t.trim()) {
        flush(`${idx}-${li}-p`);
        return;
      }
      if (t.startsWith("### ")) {
        flush(`${idx}-${li}-f`);
        out.push(<h4 key={`${idx}-${li}`}>{inline(t.slice(4))}</h4>);
        return;
      }
      if (t.startsWith("## ") || t.startsWith("# ")) {
        flush(`${idx}-${li}-f`);
        out.push(<h3 key={`${idx}-${li}`}>{inline(t.replace(/^#+ /, ""))}</h3>);
        return;
      }
      if (/^[-*]\s+/.test(t)) {
        flush(`${idx}-${li}-f`);
        out.push(
          <li key={`${idx}-${li}`} className="md-li">
            {inline(t.replace(/^[-*]\s+/, ""))}
          </li>,
        );
        return;
      }
      acc.push(t);
    });
    flush(`${idx}-end`);
  });
  return <div className="md">{out}</div>;
}
