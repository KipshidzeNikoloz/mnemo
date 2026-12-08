import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FeedPage } from "./FeedPage";

const { pinNote, reprocessNote, deleteNote, restoreNote } = vi.hoisted(() => ({
  pinNote: vi.fn(),
  reprocessNote: vi.fn(),
  deleteNote: vi.fn(),
  restoreNote: vi.fn(),
}));

vi.mock("../../api/client", () => ({ exportUrl: () => "/api/v1/export?format=zip" }));

vi.mock("../../api/queries", () => ({
  useTags: () => ({ data: [] }),
  useFeed: () => ({
    data: {
      items: [{ id: "n1", title: "First note", body: "body" }],
      pinned: [],
      pages: 1,
      total: 1,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useDeleteNote: () => ({ mutateAsync: deleteNote }),
  useRestoreNote: () => ({ mutateAsync: restoreNote, isPending: false }),
  usePinNote: () => ({ mutateAsync: pinNote }),
  useReprocessNote: () => ({ mutateAsync: reprocessNote }),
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

vi.mock("../../components/composer/Composer", () => ({
  Composer: () => <div>Composer</div>,
}));

vi.mock("../../components/notes/NoteCard", () => ({
  NoteCard: ({ note, selected, onToggleSelected }: {
    note: { id: string; title: string };
    selected: boolean;
    onToggleSelected: () => void;
  }) => (
    <button type="button" onClick={onToggleSelected}>
      {selected ? "selected " : "select "}{note.title}
    </button>
  ),
}));

function renderFeed() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <FeedPage />
    </MemoryRouter>,
  );
}

describe("FeedPage bulk feedback", () => {
  beforeEach(() => {
    pinNote.mockReset().mockResolvedValue({});
    reprocessNote.mockReset().mockResolvedValue({});
    deleteNote.mockReset().mockResolvedValue({ id: "n1", deleted_at: null });
    restoreNote.mockReset().mockResolvedValue({});
  });

  it("reports a successful bulk action in the feedback banner", async () => {
    const user = userEvent.setup();
    renderFeed();

    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(screen.getByRole("button", { name: "select First note" }));
    await user.click(screen.getByRole("button", { name: "Pin" }));

    expect(await screen.findByText("1 updated")).toBeInTheDocument();
    expect(pinNote).toHaveBeenCalledWith({ id: "n1", pinned: true });
  });

  it("reports partial failures with the server message", async () => {
    const user = userEvent.setup();
    reprocessNote.mockRejectedValue(new Error("AI offline"));
    renderFeed();

    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(screen.getByRole("button", { name: "select First note" }));
    await user.click(screen.getByRole("button", { name: "Re-run AI" }));

    expect(await screen.findByText("0 updated, 1 failed")).toBeInTheDocument();
    expect(screen.getByText("AI offline")).toBeInTheDocument();
  });
});
