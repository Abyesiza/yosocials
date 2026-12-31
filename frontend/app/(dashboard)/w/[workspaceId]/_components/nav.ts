import type { IconType } from "react-icons";
import {
  LuCalendarDays,
  LuChartColumn,
  LuHouse,
  LuLink2,
  LuSettings,
  LuSparkles,
  LuSquarePlus,
} from "react-icons/lu";
import type { WorkspaceRole } from "@/app/lib/api/types";

export interface NavItem {
  label: string;
  path: string;
  Icon: IconType;
  role?: WorkspaceRole;
  group: "Publish" | "Insights" | "Manage";
}

export const NAV: NavItem[] = [
  { label: "Home", path: "", Icon: LuHouse, group: "Publish" },
  { label: "Calendar", path: "/calendar", Icon: LuCalendarDays, group: "Publish" },
  { label: "Create", path: "/create", Icon: LuSquarePlus, role: "editor", group: "Publish" },
  { label: "Plan with AI", path: "/plan", Icon: LuSparkles, role: "editor", group: "Publish" },
  { label: "Analytics", path: "/analytics", Icon: LuChartColumn, group: "Insights" },
  { label: "Accounts", path: "/accounts", Icon: LuLink2, group: "Manage" },
  { label: "Settings", path: "/settings", Icon: LuSettings, group: "Manage" },
];

export const NAV_GROUPS = ["Publish", "Insights", "Manage"] as const;

export const TOGGLE_SIDEBAR = "toggle-sidebar";

export const toggleSidebar = () => window.dispatchEvent(new Event(TOGGLE_SIDEBAR));

/** Exact match for home, prefix match for everything nested under an item. */
export function isActive(pathname: string, href: string, exact: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}
