import { ShieldCheck } from "lucide-react";
import { InvitesSection } from "./InvitesSection";
import { ServerSettingsSection } from "./ServerSettingsSection";
import { StatsSection } from "./StatsSection";
import { UsersSection } from "./UsersSection";

export function AdminPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
          <ShieldCheck className="h-5 w-5 text-stone-400" /> Administration
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Manage people, invites, server health, backups and the AI providers used for everyone.
        </p>
      </div>

      <UsersSection />
      <InvitesSection />
      <StatsSection />
      <ServerSettingsSection />
    </div>
  );
}
