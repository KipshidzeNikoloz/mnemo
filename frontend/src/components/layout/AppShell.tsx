import { Outlet } from "react-router-dom";
import { MobileHeader } from "./MobileHeader";
import { MobileNav } from "./MobileNav";
import { DesktopSidebar } from "./Sidebar";
import { ShortcutHelp } from "./ShortcutHelp";

export function AppShell() {
  return (
    <div className="flex min-h-screen">
      <DesktopSidebar />
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <MobileHeader />
        <main className="mx-auto w-full max-w-3xl flex-1 px-3 pb-24 pt-4 sm:px-4 lg:px-6 lg:pb-12">
          <Outlet />
        </main>
      </div>
      <MobileNav />
      <ShortcutHelp />
    </div>
  );
}
