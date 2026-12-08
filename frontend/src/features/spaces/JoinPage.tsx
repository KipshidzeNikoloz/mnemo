import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, BookOpen, Loader2, Users } from "lucide-react";
import { useJoinSpace } from "../../api/queries";
import { useSpace } from "../../context/SpaceContext";
import { errorMessage } from "../../lib/utils";

export function JoinPage() {
  const { invite_code: inviteCode } = useParams<{ invite_code: string }>();
  const navigate = useNavigate();
  const { setSelectedSpaceId } = useSpace();
  const joinSpace = useJoinSpace();
  const [error, setError] = useState<string | null>(null);
  const attemptedRef = useRef<string | null>(null);
  const redirectRef = useRef<number | null>(null);

  useEffect(() => {
    if (!inviteCode) {
      attemptedRef.current = null;
      return;
    }
    if (attemptedRef.current === inviteCode) return;
    attemptedRef.current = inviteCode;
    if (redirectRef.current) {
      window.clearTimeout(redirectRef.current);
      redirectRef.current = null;
    }
    setError(null);
    joinSpace.reset();
    joinSpace.mutate(inviteCode, {
      onSuccess: (space) => {
        if (attemptedRef.current !== inviteCode) return;
        setSelectedSpaceId(space.id);
        redirectRef.current = window.setTimeout(() => navigate("/", { replace: true }), 900);
      },
      onError: (err) => {
        if (attemptedRef.current !== inviteCode) return;
        setError(errorMessage(err));
      },
    });
  }, [inviteCode, joinSpace, navigate, setSelectedSpaceId]);

  useEffect(
    () => () => {
      if (redirectRef.current) window.clearTimeout(redirectRef.current);
    },
    [],
  );

  const joined = joinSpace.isSuccess && joinSpace.variables === inviteCode;
  const joining = joinSpace.isPending && !error;

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper-light px-4 dark:bg-paper-dark">
      <div className="card w-full max-w-md p-6 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-700 text-white dark:bg-teal-600">
          <BookOpen className="h-5 w-5" />
        </div>
        <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
          {joined ? "You are in" : "Join a shared space"}
        </h1>

        {joining ? (
          <div className="mt-5 flex flex-col items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
            <Loader2 className="h-5 w-5 animate-spin text-teal-600" />
            Joining with invite code…
          </div>
        ) : null}

        {joined ? (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-center gap-2 text-sm font-medium text-teal-800 dark:text-teal-300">
              <Users className="h-4 w-4" /> {joinSpace.data?.name}
            </div>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Taking you to the feed…
            </p>
            <Link to="/" className="btn-primary w-full">
              Open feed <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : null}

        {error ? (
          <div className="mt-4 space-y-3">
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
            <button
              type="button"
              className="btn-primary w-full"
              onClick={() => {
                if (!inviteCode) return;
                setError(null);
                joinSpace.mutate(inviteCode, {
                  onSuccess: (space) => {
                    if (attemptedRef.current !== inviteCode) return;
                    setSelectedSpaceId(space.id);
                    redirectRef.current = window.setTimeout(
                      () => navigate("/", { replace: true }),
                      900,
                    );
                  },
                  onError: (err) => {
                    if (attemptedRef.current !== inviteCode) return;
                    setError(errorMessage(err));
                  },
                });
              }}
            >
              Try again
            </button>
            <Link to="/" className="btn-ghost w-full">
              Back to my journal
            </Link>
          </div>
        ) : null}

        {!inviteCode && !joined && !joining && !error ? (
          <p className="mt-4 text-sm text-stone-500">This invite link is missing its code.</p>
        ) : null}
      </div>
    </div>
  );
}
