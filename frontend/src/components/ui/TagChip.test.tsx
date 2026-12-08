import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { TagChip } from "./TagChip";

const tag = { name: "focus", color: "#0d9488" };

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="path">{location.pathname}</span>;
}

function renderChip(onRemove?: () => void) {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <TagChip tag={tag} to="/notes/focus" onRemove={onRemove} />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("TagChip", () => {
  it("renders the label link and the remove button as siblings", () => {
    renderChip(() => undefined);

    const link = screen.getByRole("link", { name: "#focus" });
    const remove = screen.getByRole("button", { name: "Remove #focus" });

    expect(remove.parentElement).toBe(link.parentElement);
    expect(link.contains(remove)).toBe(false);
    expect(remove.contains(link)).toBe(false);
  });

  it("calls onRemove without navigating when the remove button is clicked", async () => {
    const onRemove = vi.fn();
    const user = userEvent.setup();
    renderChip(onRemove);

    await user.click(screen.getByRole("button", { name: "Remove #focus" }));

    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("path")).toHaveTextContent("/");
  });
});
