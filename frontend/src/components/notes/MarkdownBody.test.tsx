import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { MarkdownBody } from "./MarkdownBody";

function renderBody(body: string) {
  return render(
    <MemoryRouter>
      <MarkdownBody body={body} />
    </MemoryRouter>,
  );
}

describe("MarkdownBody", () => {
  it("renders a standard link with its href and external-link attributes", () => {
    renderBody("Read [the docs](https://example.com/docs).");

    const link = screen.getByRole("link", { name: "the docs" });
    expect(link).toHaveAttribute("href", "https://example.com/docs");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer noopener");
  });

  it("does not leak react-markdown's node prop into the DOM", () => {
    renderBody("[the docs](https://example.com/docs)");

    const link = screen.getByRole("link", { name: "the docs" });
    expect(link).not.toHaveAttribute("node");
    expect(link.outerHTML).not.toContain("node=");
  });

  it("strips javascript: URLs before rendering the link", () => {
    const { container } = renderBody("[click me](javascript:alert(1))");

    const link = container.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href") ?? "").toBe("");
    expect(link?.getAttribute("href") ?? "").not.toMatch(/javascript:/i);
  });
  it("renders a date pill and a clickable Markdown link on one line", () => {
    renderBody("/date 2026-11-20 with [docs](https://example.com)");

    const pill = screen.getByRole("link", { name: /2026-11-20/ });
    expect(pill).toHaveAttribute("href", "/calendar?date=2026-11-20");

    const link = screen.getByRole("link", { name: "docs" });
    expect(link).toHaveAttribute("href", "https://example.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer noopener");
  });

  it("renders a date with trailing punctuation and a hashtag as a date pill", () => {
    render(
      <MemoryRouter>
        <MarkdownBody
          body="/date 2026-12-20. #tag"
          refs={[
            {
              target_date: "2026-12-20",
              target_time: null,
              label: null,
              raw_expression: "2026-12-20. #tag",
            },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: /2026-12-20/ })).toHaveAttribute(
      "href",
      "/calendar?date=2026-12-20",
    );
  });
});
