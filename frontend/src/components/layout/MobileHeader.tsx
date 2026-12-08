import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { BookOpen, ChevronDown, LogOut, Moon, Search, Settings, ShieldCheck, Sun } from "lucide-react";
import { useLogout, useMe } from "../../api/queries";
import { useTheme } from "../../context/ThemeContext";
import { cn } from "../../lib/utils";
import { Modal } from "../ui/Modal";
import { AIActivity } from "./AIActivity";
import { SearchField } from "./SearchField";
import { SidebarFilters, useActiveFilterCount } from "./SidebarFilters";
import { SpaceSwitcher } from "./SpaceSwitcher";

export function MobileHeader() {
  const { data: me } = useMe();
  const logout = useLogout();
  const location = useLocation();
  const { resolvedTheme, toggleTheme } = useTheme();
  const activeFilterCount = useActiveFilterCount();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const profileButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!profileOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target as Node)
      ) {
        setProfileOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileOpen]);

  const closeProfile = () => setProfileOpen(false);

  return (
    <header className="safe-top sticky top-0 z-[1200] border-b border-stone-200/80 bg-paper-light/90 px-3 py-2 backdrop-blur dark:border-stone-800 dark:bg-paper-dark/90 lg:hidden">
      <div className="flex items-center gap-1.5">
        <Link
          to="/"
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center"
          aria-label="Journal home"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-700 text-white dark:bg-teal-600">
            <BookOpen className="h-4 w-4" />
          </span>
        </Link>
        <div className="min-w-0 flex-1">
          <SpaceSwitcher compact />
        </div>
        <button
          type="button"
          onClick={() => setFiltersOpen(true)}
          className="relative flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-stone-600 transition hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
          title="Search and filters"
          aria-label={
            activeFilterCount
              ? `Search and filters, ${activeFilterCount} active filter${activeFilterCount === 1 ? "" : "s"}`
              : "Search and filters"
          }
        >
          <Search className="h-5 w-5" />
          {activeFilterCount ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-600 px-0.5 text-[9px] font-semibold text-white">
              {activeFilterCount > 9 ? "9+" : activeFilterCount}
            </span>
          ) : null}
        </button>
        <div className="relative" ref={profileRef}>
          <button
            ref={profileButtonRef}
            type="button"
            onClick={() => setProfileOpen((value) => !value)}
            className={cn(
              "flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-0.5 rounded-full bg-stone-200 text-xs font-semibold text-stone-600 transition dark:bg-stone-700 dark:text-stone-300",
              (location.pathname === "/settings" ||
                location.pathname === "/admin") &&
                "ring-2 ring-teal-500/60",
            )}
            aria-haspopup="menu"
            aria-expanded={profileOpen}
            aria-label="Profile menu"
          >
            {me?.display_name.slice(0, 1).toUpperCase() ?? "?"}
            <ChevronDown className="h-3 w-3" />
          </button>
          {profileOpen ? (
            <div
              role="menu"
              aria-label="Profile menu"
              className="absolute right-0 top-full z-[1200] mt-1 w-60 rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg dark:border-stone-700 dark:bg-stone-900"
            >
              <div className="flex items-center gap-2 px-2 py-1.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-stone-200 text-xs font-semibold text-stone-600 dark:bg-stone-700 dark:text-stone-300">
                  {me?.display_name.slice(0, 1).toUpperCase() ?? "?"}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-stone-800 dark:text-stone-100">
                    {me?.display_name ?? "You"}
                  </span>
                  <span className="block truncate text-xs text-stone-600 dark:text-stone-300">
                    @{me?.username ?? "account"}
                  </span>
                </span>
              </div>
              <div
                className="my-1 border-t border-stone-100 dark:border-stone-800"
                role="separator"
              />
              <Link
                role="menuitem"
                to="/settings"
                onClick={closeProfile}
                className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800"
              >
                <Settings className="h-4 w-4" /> Settings
              </Link>
              {me?.is_admin ? (
                <Link
                  role="menuitem"
                  to="/admin"
                  onClick={closeProfile}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800"
                >
                  <ShieldCheck className="h-4 w-4" /> Administration
                </Link>
              ) : null}
              <div
                className="my-1 border-t border-stone-100 dark:border-stone-800"
                role="separator"
              />
              <div className="px-0.5" onClick={closeProfile}>
                <AIActivity />
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  toggleTheme();
                  closeProfile();
                }}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800"
              >
                {resolvedTheme === "dark" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
                {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
              </button>
              <div
                className="my-1 border-t border-stone-100 dark:border-stone-800"
                role="separator"
              />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeProfile();
                  logout.mutate();
                }}
                disabled={logout.isPending}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <Modal
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Search and filters"
        footer={
          <button
            type="submit"
            form="mobile-search-form"
            className="btn-primary w-full rounded-full text-sm"
          >
            Show results
          </button>
        }
      >
        <SearchField
          formId="mobile-search-form"
          onSubmit={() => setFiltersOpen(false)}
        />
        <div className="mt-3">
          <SidebarFilters embedded />
        </div>
      </Modal>
    </header>
  );
}
