import { BookOpen, FileQuestion, RefreshCw } from "lucide-react";
import { Link, Navigate, Outlet, Route, Routes, useSearchParams } from "react-router-dom";
import { ApiError } from "./api/client";
import { useMe } from "./api/queries";
import { AppShell } from "./components/layout/AppShell";
import { EmptyState, Spinner } from "./components/ui/Feedback";
import { SpaceProvider } from "./context/SpaceContext";
import { AdminPage } from "./features/admin/AdminPage";
import { AuthPage } from "./features/auth/AuthPage";
import { ResetPasswordPage } from "./features/auth/ResetPasswordPage";
import { AttachmentsPage } from "./features/attachments/AttachmentsPage";
import { CalendarPage } from "./features/calendar/CalendarPage";
import { FeedPage } from "./features/feed/FeedPage";
import { JobsPage } from "./features/jobs/JobsPage";
import { MapPage } from "./features/map/MapPage";
import { NotePage } from "./features/notes/NotePage";
import { ReviewQueuePage } from "./features/review/ReviewQueuePage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { JoinPage } from "./features/spaces/JoinPage";
import { TrashPage } from "./features/trash/TrashPage";

function SearchRedirect() {
  const [searchParams] = useSearchParams();
  const q = searchParams.get("q");
  return <Navigate to={q ? `/?q=${encodeURIComponent(q)}` : "/"} replace />;
}

function Splash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-paper-light dark:bg-paper-dark">
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-700 text-white dark:bg-teal-600">
        <BookOpen className="h-5 w-5" />
      </div>
      <Spinner />
      <p className="text-xs text-stone-400">Opening your journal…</p>
    </div>
  );
}

function LoadFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-paper-light px-4 text-center dark:bg-paper-dark">
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-stone-200 text-stone-500 dark:bg-stone-800 dark:text-stone-400">
        <BookOpen className="h-5 w-5" />
      </div>
      <h1 className="font-serif text-xl font-semibold text-stone-900 dark:text-stone-50">
        The journal is unreachable
      </h1>
      <p className="max-w-sm text-sm text-stone-500 dark:text-stone-400">
        The API did not answer. Check that the backend is running, then try again.
      </p>
      <button type="button" className="btn-secondary" onClick={onRetry}>
        <RefreshCw className="h-4 w-4" /> Try again
      </button>
    </div>
  );
}

function NotFoundPage() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <EmptyState
        icon={<FileQuestion className="h-8 w-8" />}
        title="Page not found"
        description="This page does not exist. It may have moved, or the link may be mistyped."
        action={
          <Link to="/" className="btn-secondary">
            Back to feed
          </Link>
        }
      />
    </div>
  );
}

function AuthGate() {
  const me = useMe();

  if (me.isLoading) return <Splash />;

  if (me.isError) {
    if (me.error instanceof ApiError && me.error.status === 401) {
      return <AuthPage />;
    }
    return <LoadFailure onRetry={() => void me.refetch()} />;
  }

  return (
    <SpaceProvider>
      <Outlet />
    </SpaceProvider>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<AuthGate />}>
        <Route path="join/:invite_code" element={<JoinPage />} />
        <Route element={<AppShell />}>
          <Route index element={<FeedPage />} />
          <Route path="search" element={<SearchRedirect />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="map" element={<MapPage />} />
          <Route path="review" element={<ReviewQueuePage />} />
          <Route path="jobs" element={<JobsPage />} />
          <Route path="notes/:noteId" element={<NotePage />} />
          <Route path="attachments" element={<AttachmentsPage />} />
          <Route path="trash" element={<TrashPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
