import type { ReactNode } from "react";
import {
  CalendarDays,
  Map,
  Paperclip,
  Rss,
  Settings,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useMe, useReviews } from "../../api/queries";

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

export const MOBILE_NAV_PATHS = [
  "/",
  "/calendar",
  "/map",
  "/attachments",
  "/review",
] as const;

export function useNavItems(): NavItem[] {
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
