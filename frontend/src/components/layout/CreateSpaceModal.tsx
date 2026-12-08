import { useState } from "react";
import { Plus } from "lucide-react";
import { useCreateSpace } from "../../api/queries";
import { useSpace } from "../../context/SpaceContext";
import { errorMessage } from "../../lib/utils";
import { ErrorBanner } from "../ui/Feedback";
import { Modal } from "../ui/Modal";

export function CreateSpaceModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const createSpace = useCreateSpace();
  const { setSelectedSpaceId } = useSpace();

  const submit = () => {
    if (!name.trim()) {
      setError("Give your space a name.");
      return;
    }
    setError(null);
    createSpace.mutate(
      { name: name.trim(), description: description.trim() || null },
      {
        onSuccess: (space) => {
          setSelectedSpaceId(space.id);
          setName("");
          setDescription("");
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a space"
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={submit}
            disabled={createSpace.isPending}
          >
            <Plus className="h-4 w-4" />
            {createSpace.isPending ? "Creating…" : "Create space"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorBanner message={error} />
        <div>
          <label className="label" htmlFor="space-name">
            Name
          </label>
          <input
            id="space-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="input"
            placeholder="Weekend adventures"
            autoFocus
            maxLength={200}
          />
        </div>
        <div>
          <label className="label" htmlFor="space-description">
            Description
          </label>
          <textarea
            id="space-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="input min-h-20 resize-y"
            placeholder="Optional context for this shared journal"
          />
        </div>
      </div>
    </Modal>
  );
}
