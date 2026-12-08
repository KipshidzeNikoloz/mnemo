import { useState, type FormEvent } from "react";
import { BookOpen, CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useResetPassword } from "../../api/queries";
import { ErrorBanner } from "../../components/ui/Feedback";
import { errorMessage } from "../../lib/utils";

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const resetPassword = useResetPassword();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Choose a password of at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("The passwords don't match.");
      return;
    }
    resetPassword.mutate(
      { token, new_password: password },
      {
        onSuccess: () => setDone(true),
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper-light px-4 py-10 dark:bg-paper-dark">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white dark:bg-teal-600">
            <BookOpen className="h-5 w-5" />
          </span>
          <span className="font-serif text-xl font-semibold text-stone-900 dark:text-stone-50">
            Journal
          </span>
        </div>

        <div className="card p-6">
          {done ? (
            <div className="flex flex-col items-center gap-3 text-center">
              <CheckCircle2 className="h-9 w-9 text-teal-600 dark:text-teal-400" />
              <h1 className="font-serif text-xl font-semibold text-stone-900 dark:text-stone-50">
                Password reset
              </h1>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                Your new password is set. Sign in with it to get back to your journal.
              </p>
              <Link to="/" className="btn-primary w-full">
                Go to sign in
              </Link>
            </div>
          ) : (
            <>
              <h1 className="flex items-center gap-2 font-serif text-xl font-semibold text-stone-900 dark:text-stone-50">
                <KeyRound className="h-5 w-5 text-stone-400" /> Choose a new password
              </h1>
              <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
                Enter a new password for your account twice.
              </p>

              {!token ? (
                <div className="mt-4 space-y-3">
                  <ErrorBanner message="This reset link is missing its token. Request a new link and open it from the same browser." />
                  <Link to="/" className="btn-secondary w-full">
                    Back to sign in
                  </Link>
                </div>
              ) : (
                <form className="mt-4 space-y-3" onSubmit={submit}>
                  <label>
                    <span className="label">New password</span>
                    <input
                      type="password"
                      className="input"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>
                  <label>
                    <span className="label">Confirm new password</span>
                    <input
                      type="password"
                      className="input"
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>
                  <ErrorBanner message={error} />
                  <button
                    type="submit"
                    className="btn-primary w-full py-2.5"
                    disabled={resetPassword.isPending}
                  >
                    {resetPassword.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <KeyRound className="h-4 w-4" />
                    )}
                    {resetPassword.isPending ? "Resetting…" : "Reset password"}
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        {!done ? (
          <p className="mt-4 text-center text-xs text-stone-400">
            Remembered it?{" "}
            <Link to="/" className="font-medium text-teal-700 hover:underline dark:text-teal-300">
              Back to sign in
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}
