import type { ReactNode } from "react";
import { PRIVATE_METADATA } from "@/app/lib/seo";
import { AdminShell } from "./_components/admin-shell";

export const metadata = { ...PRIVATE_METADATA, title: { default: "Admin", template: "%s · Admin · Aby Socials" } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
