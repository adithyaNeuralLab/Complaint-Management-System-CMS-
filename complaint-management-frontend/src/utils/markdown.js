/**
 * Zero-dependency, XSS-safe Markdown renderer for live ticket comments.
 * Escapes all raw HTML first, then renders safe inline/block Markdown constructs
 * and highlights @mentions. Only allows https:// and http:// URLs in links.
 */

export function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInlineMarkdown(escapedLine) {
  let out = escapedLine;

  // Inline code: `code`
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");

  // Links: [label](https://...) — strictly http(s) only
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
  );

  // Bold: **text**
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  // Italic: *text*
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");

  // Highlight @mentions
  out = out.replace(
    /(^|\s)(@[a-zA-Z0-9._-]{2,40})/g,
    '$1<span class="mention-chip">$2</span>'
  );

  return out;
}

export function renderSafeMarkdownHtml(raw) {
  const safe = escapeHtml(raw).trim();
  if (!safe) return "";

  const lines = safe.split(/\r?\n/);
  const blocks = [];
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^[-*]\s+/.test(trimmed)) {
      if (!inList) {
        blocks.push('<ul class="md-list">');
        inList = true;
      }
      blocks.push(`<li>${renderInlineMarkdown(trimmed.replace(/^[-*]\s+/, ""))}</li>`);
      continue;
    }

    if (inList) {
      blocks.push("</ul>");
      inList = false;
    }

    if (trimmed.startsWith("&gt; ")) {
      blocks.push(
        `<blockquote class="md-quote">${renderInlineMarkdown(trimmed.slice(5))}</blockquote>`
      );
    } else if (trimmed === "") {
      blocks.push("<br />");
    } else {
      blocks.push(`<p class="md-p">${renderInlineMarkdown(trimmed)}</p>`);
    }
  }

  if (inList) blocks.push("</ul>");
  return blocks.join("");
}
