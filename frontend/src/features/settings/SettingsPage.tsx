import {
  Bot,
  HardDriveDownload,
  Send,
  Settings2,
  Sparkles,
  Tags,
  UserRound,
  Users,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { cn } from "../../lib/utils";
import { AIPreferencesTab } from "./AIPreferencesTab";
import { DataTab } from "./DataTab";
import { ProfileTab } from "./ProfileTab";
import { SpacesTab } from "./SpacesTab";
import { TagsTab } from "./TagsTab";
import { TelegramTab } from "./TelegramTab";

const TABS = [
  { id: "profile", label: "Profile", icon: <UserRound className="h-4 w-4" /> },
  { id: "data", label: "Data", icon: <HardDriveDownload className="h-4 w-4" /> },
  { id: "ai", label: "AI", icon: <Sparkles className="h-4 w-4" /> },
  { id: "tags", label: "Tags", icon: <Tags className="h-4 w-4" /> },
  { id: "telegram", label: "Telegram", icon: <Send className="h-4 w-4" /> },
  { id: "spaces", label: "Spaces", icon: <Users className="h-4 w-4" /> },
] as const;

type TabId = (typeof TABS)[number]["id"];

function isTab(value: string | null): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("tab");
  const active: TabId = isTab(requested) ? requested : "profile";

  const select = (tab: TabId) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set("tab", tab);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
          <Settings2 className="h-5 w-5 text-stone-400" /> Settings
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Tune your journal, providers and the people you share it with.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5 pb-1">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => select(tab.id)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition",
              active === tab.id
                ? "bg-teal-700 text-white shadow-sm dark:bg-teal-600"
                : "text-stone-500 hover:bg-stone-200/60 dark:text-stone-400 dark:hover:bg-stone-800",
            )}
            aria-current={active === tab.id ? "page" : undefined}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      <div>
        {active === "profile" ? <ProfileTab /> : null}
        {active === "data" ? <DataTab /> : null}
        {active === "ai" ? <AIPreferencesTab /> : null}
        {active === "tags" ? <TagsTab /> : null}
        {active === "telegram" ? <TelegramTab /> : null}
        {active === "spaces" ? <SpacesTab /> : null}
      </div>

      {active === "ai" ? (
        <p className="flex items-center gap-1 text-[11px] text-stone-400">
          <Bot className="h-3.5 w-3.5" /> Provider endpoints and keys are managed by an
          administrator.
        </p>
      ) : null}
    </div>
  );
}
