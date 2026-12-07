import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { webUrl } from "@/lib/finding-presentation";

// Model-written drafts are Markdown. Shown as formatted text, but safely: raw HTML is never rendered
// (react-markdown's default), images are dropped (an image URL in untrusted text would make the reader's
// browser fetch it), links open in a new tab only if they are plain http(s), and tables scroll sideways.
export function MarkdownContent({ text }: { text: string }) {
  return <div className="studio-draft studio-markdown">
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      disallowedElements={["img", "script", "iframe", "style"]}
      unwrapDisallowed
      components={{
        a: ({ href, children }) => {
          const safe = href ? webUrl(href) : null;
          return safe ? <a href={safe} target="_blank" rel="noopener noreferrer">{children}<span className="visually-hidden"> (opens in a new tab)</span></a> : <span>{children}</span>;
        },
        table: ({ children }) => <div className="studio-payload-table-wrap" role="region" aria-label="Table" tabIndex={0}><table className="findings-table">{children}</table></div>,
      }}
    >{text}</ReactMarkdown>
  </div>;
}
