import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useSearchParams } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { SidebarFilters, useActiveFilterCount } from "./SidebarFilters";

vi.mock("../../api/queries", () => ({
  useTags: () => ({ data: [] }),
}));

vi.mock("../../context/SpaceContext", () => ({
  useSpace: () => ({
    spaces: [],
    selectedSpaceId: null,
    selectedSpace: null,
    setSelectedSpaceId: vi.fn(),
    isLoading: false,
  }),
}));

function SearchProbe() {
  const [params] = useSearchParams();
  return <output data-testid="params">{params.toString()}</output>;
}

function CountBadge() {
  return <output data-testid="count">{useActiveFilterCount()}</output>;
}

function renderFilters(entry = "/") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <SearchProbe />
      <CountBadge />
      <SidebarFilters embedded />
    </MemoryRouter>,
  );
}

describe("SidebarFilters", () => {
  it("changes the tag placeholder once a tag is selected", async () => {
    const user = userEvent.setup();
    renderFilters();
    const tagInput = screen.getByLabelText("Filter by tags");
    expect(tagInput).toHaveAttribute("placeholder", "Filter by tags…");

    await user.type(tagInput, "travel{Enter}");
    expect(tagInput).toHaveAttribute("placeholder", "Add another tag…");
    expect(screen.getByTestId("params").textContent).toContain("tags=travel");
  });

  it("counts URL-backed flags and reflects their pressed state", async () => {
    const user = userEvent.setup();
    renderFilters("/?q=cats&voice=1&pinned=1");

    expect(screen.getByTestId("count").textContent).toBe("3");
    expect(screen.getByRole("button", { name: "Voice" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Media" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    await user.click(screen.getByRole("button", { name: "Media" }));
    expect(screen.getByTestId("params").textContent).toContain("media=1");
    expect(screen.getByTestId("count").textContent).toBe("4");

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByTestId("params").textContent).toBe("");
    expect(screen.getByTestId("count").textContent).toBe("0");
  });

  it("flags an inverted date range", () => {
    renderFilters("/?date_from=2024-05-02&date_to=2024-05-01");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The “From” date must be on or before the “To” date.",
    );
  });
});
