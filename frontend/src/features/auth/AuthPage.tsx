import { useState, type FormEvent, type KeyboardEvent } from "react";
import { BookOpen, Eye, EyeOff, Loader2, Lock, Mail, User } from "lucide-react";
import { useLogin, useRegister } from "../../api/queries";
import { cn, errorMessage } from "../../lib/utils";
import { ErrorBanner } from "../../components/ui/Feedback";

type Mode = "login" | "register";

export function AuthPage() {
  const [mode, setMode] = useState<Mode>("login");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const login = useLogin();
  const register = useRegister();
  const pending = login.isPending || register.isPending;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (mode === "login") {
      if (!identifier.trim() || !password) {
        setError("Enter your email or username and password.");
        return;
      }
      login.mutate(
        { identifier: identifier.trim(), password },
        { onError: (err) => setError(errorMessage(err)) },
      );
      return;
    }
    if (!email.trim() || !username.trim() || password.length < 8) {
      setError("Email, username and a password of at least 8 characters are required.");
      return;
    }
    register.mutate(
      {
        email: email.trim(),
        username: username.trim(),
        password,
        display_name: displayName.trim() || undefined,
      },
      { onError: (err) => setError(errorMessage(err)) },
    );
  };

  const selectMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setShowPassword(false);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const order: Mode[] = ["login", "register"];
    const current = order.indexOf(mode);
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (current + 1) % order.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + order.length) % order.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = order.length - 1;
    if (next === null) return;
    event.preventDefault();
    const nextMode = order[next];
    selectMode(nextMode);
    event.currentTarget
      .querySelector<HTMLButtonElement>(`[data-tab="${nextMode}"]`)
      ?.focus();
  };

  return (
    <div className="grid min-h-screen bg-paper-light dark:bg-paper-dark lg:grid-cols-[1.1fr_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-teal-800 px-12 py-14 text-teal-50 lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10">
            <BookOpen className="h-5 w-5" />
          </span>
          <span className="font-serif text-xl font-semibold tracking-tight">Journal</span>
        </div>
        <div className="max-w-md">
          <p className="font-serif text-4xl leading-tight">
            A quiet place for the days that add up.
          </p>
          <p className="mt-4 text-sm leading-relaxed text-teal-100/80">
            Write, speak, or send a note. Reference dates, attach photos and let local AI gently
            title, summarise and tag your memories — always on your approval.
          </p>
          <ul className="mt-8 space-y-2 text-sm text-teal-100/80">
            <li>· Self-hosted, no vendor lock-in</li>
            <li>· Private spaces for the people you trust</li>
            <li>· Voice notes and photos beside every entry</li>
          </ul>
        </div>
      </aside>

      <main className="flex items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-700 text-white">
              <BookOpen className="h-4 w-4" />
            </span>
            <span className="font-serif text-lg font-semibold text-stone-900 dark:text-stone-50">
              Journal
            </span>
          </div>

          <div className="mb-5">
            <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
              {mode === "login" ? "Welcome back" : "Create your journal"}
            </h1>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
              {mode === "login"
                ? "Sign in to keep writing."
                : "A few details and your first entry is ready."}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Sign in or register"
            onKeyDown={handleTabKeyDown}
            className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-stone-200/60 p-1 dark:bg-stone-800/60"
          >
            {(["login", "register"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                id={`auth-tab-${value}`}
                data-tab={value}
                aria-selected={mode === value}
                aria-controls="auth-panel"
                tabIndex={mode === value ? 0 : -1}
                onClick={() => selectMode(value)}
                className={cn(
                  "rounded-lg py-1.5 text-sm font-medium transition",
                  mode === value
                    ? "bg-white text-stone-900 shadow-sm dark:bg-stone-900 dark:text-stone-100"
                    : "text-stone-500 hover:text-stone-700 dark:text-stone-400",
                )}
              >
                {value === "login" ? "Sign in" : "Register"}
              </button>
            ))}
          </div>

          <form
            id="auth-panel"
            role="tabpanel"
            aria-labelledby={`auth-tab-${mode}`}
            onSubmit={submit}
            className="space-y-3"
          >
            <ErrorBanner message={error} />
            {mode === "login" ? (
              <label className="block">
                <span className="label">Email or username</span>
                <span className="relative block">
                  <Mail className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    value={identifier}
                    onChange={(event) => setIdentifier(event.target.value)}
                    className="input pl-8"
                    placeholder="you@example.com"
                    autoComplete="username"
                    autoFocus
                  />
                </span>
              </label>
            ) : (
              <>
                <label className="block">
                  <span className="label">Email</span>
                  <span className="relative block">
                    <Mail className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      className="input pl-8"
                      placeholder="you@example.com"
                      autoComplete="email"
                      autoFocus
                    />
                  </span>
                </label>
                <label className="block">
                  <span className="label">Username</span>
                  <span className="relative block">
                    <User className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                    <input
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      className="input pl-8"
                      placeholder="lowercase_letters"
                      autoComplete="username"
                      pattern="[A-Za-z0-9_]{3,30}"
                      title="3–30 letters, numbers or underscores"
                    />
                  </span>
                </label>
                <label className="block">
                  <span className="label">Display name</span>
                  <input
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    className="input"
                    placeholder="Optional"
                    autoComplete="name"
                  />
                </label>
              </>
            )}
            <div className="block">
              <label htmlFor="auth-password" className="label">
                Password
              </label>
              <span className="relative block">
                <Lock className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="input pl-8 pr-10"
                  placeholder={mode === "register" ? "At least 8 characters" : "Your password"}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-1.5 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-md p-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50 dark:hover:bg-stone-800 dark:hover:text-stone-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </div>
            <button type="submit" className="btn-primary w-full py-2.5" disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-stone-400">
            {mode === "login" ? (
              <>
                First time here?{" "}
                <button
                  type="button"
                  className="font-medium text-teal-700 hover:underline dark:text-teal-300"
                  onClick={() => selectMode("register")}
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  className="font-medium text-teal-700 hover:underline dark:text-teal-300"
                  onClick={() => selectMode("login")}
                >
                  Sign in
                </button>
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
