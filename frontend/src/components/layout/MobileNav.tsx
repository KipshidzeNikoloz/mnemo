import { NavLink } from "react-router-dom";
import { cn } from "../../lib/utils";
import { MOBILE_NAV_PATHS, useNavItems } from "./navItems";

export function MobileNav() {
  const navItems = useNavItems().filter((item) =>
    (MOBILE_NAV_PATHS as readonly string[]).includes(item.to),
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
