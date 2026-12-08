import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Link,
  NavLink,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  LogOut,
  Map,
  Moon,
  Paperclip,
  Plus,
  Rss,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useLogout, useMe, useReviews } from "../../api/queries";
import { useSpace } from "../../context/SpaceContext";
import { useTheme } from "../../context/ThemeContext";
import { cn } from "../../lib/utils";
import { Modal } from "../ui/Modal";
import { AIActivity } from "./AIActivity";
import { CreateSpaceModal } from "./CreateSpaceModal";
import { SidebarFilters, useActiveFilterCount } from "./SidebarFilters";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

function useNavItems(): NavItem[] {
  const { data: reviews } = useReviews();
  const { data: me } = useMe();
  const pending = reviews?.items.length ?? 0;
  const items: NavItem[] = [
    { to: "/", label: "Feed", icon: <Rss className="h-4 w-4" /> },
    { to: "/calendar", label: "Calendar", icon: <CalendarDays className="h-4 w-4" /> },
    { to: "/map", label: "Map", icon: <Map className="h-4 w-4" /> },
    { to: "/attachments", label: "Attachments", icon: <Paperclip className="h-4 w-4" /> },
    {
      to: "/review",
      label: "Review Queue",
      icon: <Sparkles className="h-4 w-4" />,
      badge: pending,
    },
    { to: "/settings", label: "Settings", icon: <Settings className="h-4 w-4" /> },
  ];
  if (me?.is_admin) {
    items.push({
      to: "/admin",
      label: "Administration",
      icon: <ShieldCheck className="h-4 w-4" />,
    });
  }
  return items;
}

export function SpaceSwitcher({ compact = false }: { compact?: boolean }) {
  const { spaces, selectedSpace, setSelectedSpaceId } = useSpace();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const keyHandler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", keyHandler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", keyHandler);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex min-h-11 min-w-11 w-full items-center justify-between gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-left transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:hover:bg-stone-800",
          compact ? "py-1.5" : "sm:min-h-0 sm:min-w-0",
        )}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selectedSpace ? (
            <Users className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
          ) : (
            <BookOpen className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
          )}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-stone-800 dark:text-stone-100">
              {selectedSpace?.name ?? "My Journal"}
            </span>
            <span
              className={cn(
                "block text-xs uppercase tracking-wide text-stone-600 dark:text-stone-300",
                compact && "hidden",
              )}
            >
              {selectedSpace ? `${selectedSpace.role} space` : "Personal"}
            </span>
          </span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
      </button>

      {open ? (
        <div
          className="absolute left-0 right-0 top-full z-40 mt-1 min-w-[13rem] rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg dark:border-stone-700 dark:bg-stone-900"
          role="menu"
          aria-label="Switch space"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setSelectedSpaceId(null);
              setOpen(false);
            }}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800",
              !selectedSpace ? "bg-teal-50 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300" : "",
            )}
          >
            <BookOpen className="h-4 w-4" /> My Journal
          </button>
          {spaces.map((space) => (
            <button
              key={space.id}
              role="menuitem"
              type="button"
              onClick={() => {
                setSelectedSpaceId(space.id);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800",
                selectedSpace?.id === space.id
                  ? "bg-teal-50 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300"
                  : "",
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Users className="h-4 w-4 shrink-0" />
                <span className="truncate">{space.name}</span>
              </span>
              <span className="text-xs uppercase text-stone-600 dark:text-stone-300">{space.role}</span>
            </button>
          ))}
          <div className="my-1 border-t border-stone-100 dark:border-stone-800" role="separator" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setCreating(true);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-900/30"
          >
            <Plus className="h-4 w-4" /> Create space
          </button>
          <Link
            role="menuitem"
            to="/settings?tab=spaces"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800"
          >
            <Settings className="h-4 w-4" /> Manage spaces
          </Link>
        </div>
      ) : null}

      <CreateSpaceModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function ThemeButton({ compact = false }: { compact?: boolean }) {
  const { resolvedTheme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={cn("btn-ghost min-h-11 min-w-11 rounded-xl p-2 sm:min-h-0 sm:min-w-0", compact && "rounded-full")}
      title={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      aria-label="Toggle color theme"
    >
      {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

function LogoutButton() {
  const logout = useLogout();
  return (
    <button
      type="button"
      onClick={() => logout.mutate()}
      disabled={logout.isPending}
      className="btn-ghost min-h-11 min-w-11 rounded-xl p-2 sm:min-h-0 sm:min-w-0"
      title="Log out"
      aria-label="Log out"
    >
      <LogOut className="h-4 w-4" />
    </button>
  );
}

function SearchField({
  size = "md",
  className,
  formId,
  onSubmit,
}: {
  size?: "sm" | "md";
  className?: string;
  formId?: string;
  onSubmit?: () => void;
}) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const urlQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const lastCommitted = useRef(urlQuery);

  useEffect(() => {
    // Don't clobber an in-flight draft when our own debounce updates the URL.
    if (urlQuery === lastCommitted.current) return;
    setQuery(urlQuery);
  }, [urlQuery]);

  const commit = useCallback(
    (value: string) => {
      const next = new URLSearchParams(searchParams);
      next.delete("focus");
      next.delete("compose_date");
      const q = value.trim();
      lastCommitted.current = q;
      if (q) next.set("q", q);
      else next.delete("q");
      navigate(
        { pathname: "/", search: next.toString() },
        { replace: true },
      );
    },
    [navigate, searchParams],
  );

  useEffect(() => {
    if (query.trim() === urlQuery) return;
    const timer = window.setTimeout(() => commit(query), 350);
    return () => window.clearTimeout(timer);
  }, [query, urlQuery, commit]);

  const compact = size === "sm";

  return (
    <form
      id={formId}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        commit(query);
        onSubmit?.();
      }}
    >
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-stone-600 dark:text-stone-300">
          <Search className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
        </span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search notes…"
          aria-label="Search notes"
          className={cn(
            "input min-h-11 pr-8 sm:min-h-0",
            compact ? "py-1.5 pl-8 text-xs" : "py-2 pl-10 text-sm",
          )}
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              commit("");
            }}
            className="absolute inset-y-0 right-0.5 flex min-h-11 min-w-8 w-8 items-center justify-center rounded-full text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100 sm:min-h-7 sm:min-w-7 sm:w-7"
            aria-label="Clear search"
            title="Clear search"
          >
            <X className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
          </button>
        ) : null}
      </div>
      <p className="mt-1 px-1 text-xs text-stone-600 dark:text-stone-300">
        Results update as you type
      </p>
    </form>
  );
}

export function DesktopSidebar() {
  const navItems = useNavItems();
  const { data: me } = useMe();

  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-stone-200/80 bg-white/60 px-3 py-4 backdrop-blur dark:border-stone-800 dark:bg-stone-950/40 lg:flex">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <Link to="/" className="mb-4 flex items-center gap-2 px-2 py-1">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-700 text-white dark:bg-teal-600">
            <BookOpen className="h-5 w-5" />
          </span>
          <span className="font-serif text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-50">
            Journal
          </span>
        </Link>

        <SpaceSwitcher />

        <SearchField size="sm" className="mt-2" />

        <SidebarFilters />

        <nav className="mt-4 flex-1 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) => cn("nav-item", isActive && "nav-item-active")}
            >
              {item.icon}
              <span className="flex-1">{item.label}</span>
              {item.badge ? (
                <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              ) : null}
            </NavLink>
          ))}
          <div className="px-1 pt-2">
            <AIActivity />
          </div>
        </nav>
      </div>
      <div className="mt-2 shrink-0 border-t border-stone-200 pt-3 dark:border-stone-800">
        <div className="flex items-center gap-2 px-1">
          <Link to="/settings" className="flex min-w-0 flex-1 items-center gap-2 rounded-xl p-1 hover:bg-stone-100 dark:hover:bg-stone-800">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-stone-200 text-xs font-semibold text-stone-600 dark:bg-stone-700 dark:text-stone-300">
              {me?.display_name.slice(0, 1).toUpperCase() ?? "?"}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold text-stone-700 dark:text-stone-200">
                {me?.display_name ?? "You"}
              </span>
              <span className="block truncate text-xs text-stone-600 dark:text-stone-300">@{me?.username ?? "account"}</span>
            </span>
          </Link>
          <ThemeButton />
          <LogoutButton />
        </div>
      </div>
    </aside>
  );
}

export function MobileHeader() {
  const { data: me } = useMe();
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

export function MobileNav() {
  const navItems = useNavItems().filter((item) =>
    ["/", "/calendar", "/map", "/attachments", "/review"].includes(item.to),
  );
  return (
    <nav className="safe-bottom fixed inset-x-0 bottom-0 z-[1100] grid grid-cols-5 border-t border-stone-200/80 bg-paper-light/95 backdrop-blur dark:border-stone-800 dark:bg-paper-dark/95 lg:hidden">
      {navItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === "/"}
          className={({ isActive }) =>
            cn(
              "relative flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium",
              isActive
                ? "text-teal-700 dark:text-teal-300"
                : "text-stone-500 dark:text-stone-400",
            )
          }
        >
          <span className="relative flex items-center justify-center">
            {item.icon}
            {item.badge ? (
              <span className="absolute left-full top-0 flex h-3.5 min-w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-violet-600 px-0.5 text-[8px] font-semibold text-white">
                {item.badge > 9 ? "9+" : item.badge}
              </span>
            ) : null}
          </span>
          <span className="max-w-full truncate">
            {item.label === "Review Queue"
              ? "Review"
              : item.label === "Attachments"
                ? "Files"
                : item.label}
          </span>
        </NavLink>
      ))}
    </nav>
  );
}
