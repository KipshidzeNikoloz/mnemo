import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check,
  Copy,
  Crown,
  LogIn,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  useAddMember,
  useCreateSpace,
  useDeleteSpace,
  useJoinSpace,
  useMe,
  useMembers,
  useRegenerateInvite,
  useRemoveMember,
  useSpaces,
  useUpdateMemberRole,
  useUpdateSpace,
} from "../../api/queries";
import type { MemberOut, SpaceOut, SpaceRole } from "../../api/types";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { ErrorBanner } from "../../components/ui/Feedback";
import { useSpace } from "../../context/SpaceContext";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useTransientNotice } from "../../hooks/useTransientNotice";
import { errorMessage, relativeTime } from "../../lib/utils";

const ROLES: SpaceRole[] = ["owner", "editor", "viewer"];

export function SpacesTab() {
  const { data: spaces = [], isLoading } = useSpaces();
  const createSpace = useCreateSpace();
  const joinSpace = useJoinSpace();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { notice, showNotice, clearNotice } = useTransientNotice(2500);

  const clearMessages = () => {
    setError(null);
    clearNotice();
  };

  const create = () => {
    if (!name.trim() || createSpace.isPending) return;
    clearMessages();
    createSpace.mutate(
      { name: name.trim(), description: description.trim() || null },
      {
        onSuccess: () => {
          setName("");
          setDescription("");
          showNotice("Space created");
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const join = () => {
    if (!joinCode.trim() || joinSpace.isPending) return;
    clearMessages();
    joinSpace.mutate(joinCode.trim(), {
      onSuccess: () => {
        setJoinCode("");
        showNotice("Joined space");
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <div className="space-y-4">
      <ErrorBanner message={error} />
      {notice ? (
        <p
          role="status"
          aria-live="polite"
          className="text-xs font-medium text-teal-700 dark:text-teal-400"
        >
          {notice}
        </p>
      ) : null}

      <section className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">
          Create a space
        </h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="input"
            placeholder="Space name"
            maxLength={200}
          />
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="input"
            placeholder="Description (optional)"
          />
          <button
            type="button"
            className="btn-primary"
            onClick={create}
            disabled={!name.trim() || createSpace.isPending}
          >
            <Plus className="h-4 w-4" /> Create
          </button>
        </div>
      </section>

      <section className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">
          Join with an invite code
        </h2>
        <div className="mt-3 flex gap-2">
          <input
            value={joinCode}
            onChange={(event) => setJoinCode(event.target.value)}
            className="input max-w-xs font-mono"
            placeholder="Invite code"
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={join}
            disabled={!joinCode.trim() || joinSpace.isPending}
          >
            <LogIn className="h-4 w-4" /> Join
          </button>
        </div>
      </section>

      <div className="space-y-3">
        {isLoading ? (
          <p className="text-sm text-stone-400">Loading spaces…</p>
        ) : null}
        {!isLoading && !spaces.length ? (
          <div className="card p-6 text-center">
            <Users className="mx-auto h-8 w-8 text-stone-300 dark:text-stone-600" />
            <p className="mt-2 text-sm font-medium text-stone-600 dark:text-stone-300">
              No shared spaces yet
            </p>
            <p className="text-xs text-stone-400">
              Create one above, or join with a code from a friend.
            </p>
          </div>
        ) : null}
        {spaces.map((space) => (
          <SpaceCard key={space.id} space={space} />
        ))}
      </div>
    </div>
  );
}

function SpaceCard({ space }: { space: SpaceOut }) {
  const { data: me } = useMe();
  const { selectedSpaceId, setSelectedSpaceId } = useSpace();
  const navigate = useNavigate();
  const { data: members = [], isLoading: membersLoading } = useMembers(space.id);
  const addMember = useAddMember(space.id);
  const updateRole = useUpdateMemberRole(space.id);
  const removeMember = useRemoveMember(space.id);
  const updateSpace = useUpdateSpace();
  const deleteSpace = useDeleteSpace();
  const regenerate = useRegenerateInvite();
  const { notice, showNotice, clearNotice } = useTransientNotice(2500);
  const { copied, copy } = useCopyToClipboard(2000);
  const [identifier, setIdentifier] = useState("");
  const [role, setRole] = useState<SpaceRole>("editor");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(space.name);
  const [description, setDescription] = useState(space.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<MemberOut | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const clearMessages = () => {
    setError(null);
    clearNotice();
  };

  const isOwner = space.role === "owner";
  const isSelected = selectedSpaceId === space.id;

  const copyInvite = async () => {
    clearMessages();
    const ok = await copy(space.invite_code);
    if (!ok) setError("Clipboard access was denied.");
  };

  const add = () => {
    if (!identifier.trim() || addMember.isPending) return;
    clearMessages();
    addMember.mutate(
      { identifier: identifier.trim(), role },
      {
        onSuccess: () => {
          setIdentifier("");
          showNotice("Member added");
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const saveSpace = () => {
    if (!name.trim() || updateSpace.isPending) return;
    clearMessages();
    updateSpace.mutate(
      { id: space.id, input: { name: name.trim(), description: description.trim() || null } },
      {
        onSuccess: () => {
          setEditing(false);
          showNotice("Space updated");
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const changeRole = (userId: string, nextRole: SpaceRole) => {
    if (updateRole.isPending) return;
    clearMessages();
    updateRole.mutate(
      { userId, role: nextRole },
      {
        onSuccess: () => showNotice("Role updated"),
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const remove = () => {
    const member = pendingRemove;
    if (!member || removeMember.isPending) return;
    clearMessages();
    removeMember.mutate(member.user_id, {
      onSuccess: () => {
        showNotice("Member removed");
        setPendingRemove(null);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const regenerateInvite = () => {
    if (regenerate.isPending) return;
    clearMessages();
    regenerate.mutate(space.id, {
      onSuccess: () => showNotice("Invite code regenerated"),
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const deleteCurrentSpace = () => {
    clearMessages();
    if (deleteSpace.isPending) return;
    deleteSpace.mutate(space.id, {
      onSuccess: () => {
        if (isSelected) setSelectedSpaceId(null);
        setDeleteConfirmOpen(false);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {editing ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="input max-w-[14rem] py-1.5"
              />
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="input max-w-[18rem] py-1.5"
                placeholder="Description"
              />
              <button
                type="button"
                className="btn-primary px-2 py-1.5"
                onClick={saveSpace}
                disabled={updateSpace.isPending}
              >
                <Check className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="btn-ghost px-2 py-1.5"
                onClick={() => setEditing(false)}
                disabled={updateSpace.isPending}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div>
              <h3 className="flex items-center gap-1.5 text-base font-semibold text-stone-900 dark:text-stone-50">
                {space.name}
                {space.role === "owner" ? (
                  <Crown className="h-3.5 w-3.5 text-amber-500" aria-label="Owner" />
                ) : null}
              </h3>
              <p className="text-xs text-stone-400">
                {space.description || "No description"} · {space.role} · created{" "}
                {relativeTime(space.created_at)}
              </p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="btn-secondary px-2.5 py-1 text-xs"
            onClick={() => {
              setSelectedSpaceId(isSelected ? null : space.id);
              navigate("/");
            }}
          >
            {isSelected ? "Currently viewing" : "View feed"}
          </button>
          {isOwner ? (
            <button
              type="button"
              className="btn-ghost px-2.5 py-1 text-xs"
              onClick={() => setEditing((value) => !value)}
            >
              Edit
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
          Invite code
        </span>
        <code className="rounded-lg bg-stone-100 px-2 py-1 font-mono text-xs text-stone-700 dark:bg-stone-800 dark:text-stone-200">
          {space.invite_code}
        </code>
        <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={copyInvite}>
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
        {isOwner ? (
          <button
            type="button"
            className="btn-ghost px-2 py-1 text-xs"
            onClick={regenerateInvite}
            disabled={regenerate.isPending}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Regenerate
          </button>
        ) : null}
      </div>

      <ErrorBanner message={error} />
      {notice ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-2 text-xs font-medium text-teal-700 dark:text-teal-400"
        >
          {notice}
        </p>
      ) : null}

      <div className="mt-3 border-t border-stone-100 pt-3 dark:border-stone-800">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
          Members · {members.length}
        </h4>
        {membersLoading ? (
          <p className="mt-1 text-xs text-stone-400">Loading members…</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {members.map((member) => (
              <MemberRow
                key={member.user_id}
                member={member}
                isOwner={isOwner}
                isSelf={member.user_id === me?.id}
                onChangeRole={(nextRole) => changeRole(member.user_id, nextRole)}
                onRemove={() => setPendingRemove(member)}
                disabled={updateRole.isPending || removeMember.isPending}
              />
            ))}
          </ul>
        )}

        {isOwner ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <input
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  add();
                }
              }}
              className="input max-w-[15rem] py-1.5 text-xs"
              placeholder="Username or email"
            />
            <select
              value={role}
              onChange={(event) => setRole(event.target.value as SpaceRole)}
              className="input w-auto py-1.5 text-xs"
            >
              {ROLES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-secondary px-2.5 py-1.5 text-xs"
              onClick={add}
              disabled={!identifier.trim() || addMember.isPending}
            >
              <UserPlus className="h-3.5 w-3.5" /> Add member
            </button>
          </div>
        ) : null}
      </div>

      {isOwner ? (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            className="btn-ghost px-2 py-1 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
            onClick={() => {
              clearMessages();
              setDeleteConfirmOpen(true);
            }}
            disabled={deleteSpace.isPending}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete space
          </button>
        </div>
      ) : null}

      <ConfirmModal
        open={pendingRemove !== null}
        title="Remove member"
        destructive
        busy={removeMember.isPending}
        confirmLabel="Remove member"
        onCancel={() => setPendingRemove(null)}
        onConfirm={remove}
      >
        <p className="text-sm text-stone-600 dark:text-stone-300">
          Remove {pendingRemove?.display_name ?? "this member"} from this space?
        </p>
      </ConfirmModal>

      <ConfirmModal
        open={deleteConfirmOpen}
        title="Delete space"
        destructive
        busy={deleteSpace.isPending}
        confirmLabel="Delete space"
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={deleteCurrentSpace}
      >
        <p className="text-sm text-stone-600 dark:text-stone-300">
          Delete space “{space.name}” and all its notes? This cannot be undone.
        </p>
      </ConfirmModal>
    </section>
  );
}

function MemberRow({
  member,
  isOwner,
  isSelf,
  onChangeRole,
  onRemove,
  disabled,
}: {
  member: MemberOut;
  isOwner: boolean;
  isSelf: boolean;
  onChangeRole: (role: SpaceRole) => void;
  onRemove: () => void;
  disabled?: boolean;
}) {
  return (
    <li className="flex flex-wrap items-center gap-2">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-stone-200 text-[10px] font-semibold text-stone-600 dark:bg-stone-700 dark:text-stone-300">
        {member.display_name.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 text-sm text-stone-700 dark:text-stone-200">
        {member.display_name}
        <span className="ml-1 text-xs text-stone-400">@{member.username}</span>
        {isSelf ? <span className="ml-1 text-[10px] text-stone-400">(you)</span> : null}
      </span>
      {isOwner && !isSelf ? (
        <>
          <select
            value={member.role}
            onChange={(event) => onChangeRole(event.target.value as SpaceRole)}
            className="input w-auto py-1 text-xs"
            aria-label={`Role for ${member.display_name}`}
            disabled={disabled}
          >
            {ROLES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="rounded p-1 text-stone-400 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
            onClick={onRemove}
            aria-label={`Remove ${member.display_name}`}
            disabled={disabled}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </>
      ) : (
        <span className="chip bg-stone-100 text-[10px] uppercase text-stone-500 dark:bg-stone-800 dark:text-stone-400">
          {member.role}
        </span>
      )}
    </li>
  );
}
