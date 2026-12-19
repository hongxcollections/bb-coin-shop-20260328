import { describe, expect, it } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderGuideInline, resolveGuideHref } from "../client/src/lib/guideContent";

type AnchorProps = { href?: string; target?: string; rel?: string };

function getLinks(nodes: ReactNode[]) {
  return nodes.filter((node): node is ReactElement<AnchorProps> => isValidElement(node) && node.type === "a");
}

describe("guide content links", () => {
  it("links bare external URLs and keeps terminal punctuation outside the href", () => {
    const nodes = renderGuideInline("參考 https://example.com/coin. 下一段");
    const link = getLinks(nodes)[0];
    expect(link.props.href).toBe("https://example.com/coin");
    expect(link.props.target).toBe("_blank");
    expect(link.props.rel).toBe("noopener noreferrer");
  });

  it("supports Markdown links alongside bold text", () => {
    const nodes = renderGuideInline("**重點** [展櫃](/virtual-store/5907)");
    const link = getLinks(nodes)[0];
    expect(nodes.some((node) => isValidElement(node) && node.type === "strong")).toBe(true);
    expect(link.props.href).toBe("/virtual-store/5907");
    expect(link.props.target).toBeUndefined();
  });

  it("stops bare URLs at adjacent Chinese parentheses and punctuation", () => {
    const nodes = renderGuideInline(
      "展櫃（https://hongxcollections.com/virtual-store/5907）慢慢睇；知識庫（https://hongxcollections.com/guides）。"
    );
    expect(getLinks(nodes).map((link) => link.props.href)).toEqual([
      "https://hongxcollections.com/virtual-store/5907",
      "https://hongxcollections.com/guides",
    ]);
  });

  it("rejects unsafe schemes and protocol-relative URLs", () => {
    expect(resolveGuideHref("javascript:alert(1)")).toBeNull();
    expect(resolveGuideHref("data:text/html,hello")).toBeNull();
    expect(resolveGuideHref("//example.com/path")).toBeNull();
    const nodes = renderGuideInline("[危險](javascript:alert(1))");
    expect(getLinks(nodes)).toHaveLength(0);
  });
});
