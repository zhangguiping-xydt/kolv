import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Citation } from "../api";
import { MarkdownContent } from "./MarkdownContent";

vi.mock("./MermaidDiagram", () => ({
  MermaidDiagram: ({ code }: { code: string }) => <pre data-testid="mermaid">{code}</pre>,
}));

function renderMarkdown(markdown: string, citations: Citation[] = [], activeCitationId?: string | null) {
  const onNavigate = vi.fn();
  const onSelectCitation = vi.fn();
  const view = render(
    <MarkdownContent
      markdown={markdown}
      citations={citations}
      activeCitationId={activeCitationId}
      onNavigate={onNavigate}
      onSelectCitation={onSelectCitation}
    />,
  );
  return { ...view, onNavigate, onSelectCitation };
}

afterEach(cleanup);

describe("MarkdownContent blocks", () => {
  it("renders headings, inline styles, lists, tables, code and callouts", () => {
    const { container } = renderMarkdown(
      [
        "# Title",
        "",
        "Intro **bold**, *emphasized* and `code`.",
        "",
        "- one",
        "  - nested",
        "",
        "1. first",
        "2. second",
        "",
        "| Name | Value |",
        "| --- | --- |",
        "| a | 1 |",
        "| b | 2 |",
        "",
        '```ts title="x.ts"',
        "const x = 1;",
        "```",
        "",
        "> [!WARNING]",
        "> Careful.",
      ].join("\n"),
    );

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Title");
    expect(screen.getByText("bold").closest("strong")).not.toBeNull();
    expect(screen.getByText("emphasized").tagName).toBe("EM");
    expect(screen.getByText("code").tagName).toBe("CODE");
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "one",
      "nested",
      "first",
      "second",
    ]);
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Name", "Value"]);
    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["a", "1", "b", "2"]);
    expect(container.querySelector("pre")?.textContent).toBe("const x = 1;");
    const callout = screen.getByText("Careful.").closest("div")!;
    expect(callout.className).toContain("border-amber-500/35");
  });

  it("hides HTML comments and draws horizontal rules", () => {
    const { container } = renderMarkdown("<!-- kolv-metrics: files=2 -->\nvisible\n\n---\n\nmore");
    expect(screen.queryByText(/kolv-metrics/)).toBeNull();
    expect(screen.getAllByRole("paragraph").map((p) => p.textContent)).toEqual(["visible", "more"]);
    expect(container.querySelectorAll("hr")).toHaveLength(1);
  });

  it("treats CRLF input like LF input", () => {
    const { container } = renderMarkdown("first\r\n\r\nsecond\r\n");
    expect(Array.from(container.querySelectorAll("p"), (p) => p.textContent)).toEqual(["first", "second"]);
  });
});

describe("MarkdownContent inline", () => {
  it("turns wikilinks into navigation buttons with a normalized slug", () => {
    const { onNavigate } = renderMarkdown("See [[My Page.MD#Section|Alias]] and [[plain-note]].");
    fireEvent.click(screen.getByRole("button", { name: "Alias" }));
    fireEvent.click(screen.getByRole("button", { name: "plain-note" }));
    expect(onNavigate.mock.calls).toEqual([["my-page"], ["plain-note"]]);
  });

  it("renders embeds as plain pills", () => {
    renderMarkdown("![[image.png]]");
    expect(screen.getByText("image.png").tagName).toBe("SPAN");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("links only http(s) URLs and hardens the anchor", () => {
    renderMarkdown("[site](https://example.com/a?b=1) and [bad](javascript:alert(1))");
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toBe("site");
    expect(links[0].getAttribute("href")).toBe("https://example.com/a?b=1");
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText(/javascript:alert/).textContent).toContain("[bad](javascript:alert(1))");
  });

  it("shows citation metadata and reports which one was selected", () => {
    const citation: Citation = { id: "1", source: "runbook.md", location: "src/a.py:12", excerpt: "Check lag" };
    const { onSelectCitation } = renderMarkdown("Claim.[^1] Also.[^2]", [citation]);
    const known = screen.getByRole("button", { name: "^1" });
    expect(known.getAttribute("title")).toBe("[1] runbook.md · src/a.py:12");
    expect(known.className).not.toContain("ring-2");
    expect(screen.getByRole("button", { name: "^2" }).getAttribute("title")).toBe("Citation ^2");
    fireEvent.click(known);
    expect(onSelectCitation.mock.calls).toEqual([["1"]]);
  });

  it("marks the active citation", () => {
    renderMarkdown("Claim.[^1]", [], "1");
    expect(screen.getByRole("button", { name: "^1" }).className).toContain("ring-2");
  });

  it("renders structured citation rows and reports a clicked one", () => {
    const { onSelectCitation } = renderMarkdown(
      '- [^1] runbook.md | src/a.py:12 | "Check lag first"\n- [^2] plan.md | |',
    );
    expect(screen.getAllByText(/^\[\^\d\]$/).map((badge) => badge.textContent)).toEqual(["[^1]", "[^2]"]);
    expect(screen.getByText("src/a.py:12").tagName).toBe("SPAN");
    expect(screen.getByText("“Check lag first”").tagName).toBe("P");
    fireEvent.click(screen.getByText("plan.md"));
    expect(onSelectCitation.mock.calls).toEqual([["2"]]);
  });

  it("keeps inline markup inside bold text", () => {
    renderMarkdown("**see `code`**");
    expect(screen.getByText("code").tagName).toBe("CODE");
    expect(screen.getByText("code").closest("strong")).not.toBeNull();
  });

  it("routes mermaid fences to the diagram component", () => {
    renderMarkdown("```mermaid\ngraph TD; A-->B\n```");
    expect(screen.getByTestId("mermaid").textContent).toBe("graph TD; A-->B");
  });
});
