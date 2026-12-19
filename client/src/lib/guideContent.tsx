import React, { type ReactNode } from "react";

const URL_OR_MARKDOWN_RE =
  /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>"'()（）\[\]，。！？；：、]+|(?<![\w/])\/(?!\/)[^\s<>"'()（）\[\]，。！？；：、]+)/gi;
const TRAILING_PUNCTUATION_RE = /[.,!?;:，。！？；：、）》】」』）\)]+$/;

export function resolveGuideHref(rawHref: string): { href: string; external: boolean } | null {
  const href = rawHref.trim();
  if (!href || /[\u0000-\u0020\\]/.test(href)) return null;

  if (href.startsWith("/")) {
    if (href.startsWith("//")) return null;
    return { href, external: false };
  }

  try {
    const url = new URL(href);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
      return null;
    }
    const currentOrigin =
      typeof window !== "undefined" ? window.location.origin : "https://hongxcollections.com";
    return { href, external: url.origin !== currentOrigin };
  } catch {
    return null;
  }
}

function renderBoldText(text: string, keyPrefix: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={`${keyPrefix}-bold-${index}`} className="font-semibold text-gray-900">{part.slice(2, -2)}</strong>
      : <span key={`${keyPrefix}-text-${index}`}>{part}</span>
  );
}

export function renderGuideInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  URL_OR_MARKDOWN_RE.lastIndex = 0;

  while ((match = URL_OR_MARKDOWN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(...renderBoldText(text.slice(lastIndex, match.index), `plain-${lastIndex}`));
    }

    if (match[1] !== undefined) {
      nodes.push(
        <strong key={`bold-${match.index}`} className="font-semibold text-gray-900">
          {renderBoldText(match[1], `bold-inner-${match.index}`)}
        </strong>
      );
    } else {
      const isMarkdown = match[2] !== undefined;
      const rawUrl = isMarkdown ? match[3] : match[0];
      const trailing = isMarkdown ? "" : (rawUrl.match(TRAILING_PUNCTUATION_RE)?.[0] ?? "");
      const candidateHref = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;
      const safe = resolveGuideHref(candidateHref);

      if (!safe) {
        nodes.push(<span key={`unsafe-${match.index}`}>{match[0]}</span>);
      } else {
        const label = isMarkdown ? match[2] : candidateHref;
        nodes.push(
          <a
            key={`link-${match.index}`}
            href={safe.href}
            target={safe.external ? "_blank" : undefined}
            rel={safe.external ? "noopener noreferrer" : undefined}
            className="text-amber-700 underline underline-offset-2 break-words hover:text-amber-800"
          >
            {renderBoldText(label, `link-label-${match.index}`)}
          </a>
        );
        if (trailing) nodes.push(<span key={`punct-${match.index}`}>{trailing}</span>);
      }
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(...renderBoldText(text.slice(lastIndex), `plain-${lastIndex}`));
  }
  return nodes;
}
