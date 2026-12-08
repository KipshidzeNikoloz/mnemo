import { useState, type FormEvent } from "react";
import { Check, KeyRound, Loader2 } from "lucide-react";
import { useChangePassword } from "../../api/queries";
import { ErrorBanner } from "../../components/ui/Feedback";
import { PasswordInput } from "../../components/ui/PasswordInput";
import { useTransientNotice } from "../../hooks/useTransientNotice";
import { errorMessage } from "../../lib/utils";

export function PasswordSection() {
  const changePassword = useChangePassword();
  const { notice: passwordSaved, showNotice } = useTransientNotice(4000);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const submitPassword = (event: FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError("Fill in your current password and the new one twice.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("The new password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("The new passwords don't match.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Choose a new password that differs from the current one.");
      return;
    }
    changePassword.mutate(
      { current_password: currentPassword, new_password: newPassword },
      {
        onSuccess: () => {
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
          showNotice("Password changed");
        },
        onError: (err) => setPasswordError(errorMessage(err)),
      },
    );
  };

  return (
    <form className="card p-4" onSubmit={submitPassword}>
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-stone-400">
        <KeyRound className="h-4 w-4" /> Change password
      </h2>
      <p className="mt-1 text-xs text-stone-400">
        Use at least 8 characters. Your other sessions stay signed in until you revoke them.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <PasswordInput
          id="current-password"
          label="Current password"
          className="pr-11"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          autoComplete="current-password"
          required
        />
        <PasswordInput
          id="new-password"
          label="New password"
          className="pr-11"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
        <PasswordInput
          id="confirm-password"
          label="Confirm new password"
          className="pr-11"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary" disabled={changePassword.isPending}>
          {changePassword.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <KeyRound className="h-4 w-4" />
          )}
          {changePassword.isPending ? "Changing…" : "Change password"}
        </button>
        {passwordSaved ? (
          <span
            role="status"
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-300"
          >
            <Check className="h-3.5 w-3.5" /> {passwordSaved}
          </span>
        ) : null}
      </div>
      <div className="mt-3">
        <ErrorBanner message={passwordError} />
      </div>
    </form>
  );
}
