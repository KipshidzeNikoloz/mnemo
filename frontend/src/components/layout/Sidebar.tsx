import { Link, NavLink } from "react-router-dom";
import { BookOpen, LogOut, Moon, Sun } from "lucide-react";
import { useLogout, useMe } from "../../api/queries";
import { useTheme } from "../../context/ThemeContext";
import { cn } from "../../lib/utils";
import { AIActivity } from "./AIActivity";
import { SearchField } from "./SearchField";
import { SidebarFilters } from "./SidebarFilters";
import { SpaceSwitcher } from "./SpaceSwitcher";
import { useNavItems } from "./navItems";

function ThemeButton() {
  const { resolvedTheme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="btn-ghost min-h-11 min-w-11 rounded-xl p-2 sm:min-h-0 sm:min-w-0"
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
