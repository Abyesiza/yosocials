"use client";

import { useState } from "react";
import { LuSearch, LuShieldCheck } from "react-icons/lu";
import { Avatar, Badge, Button, Card, ErrorNote, Input, PageHeader } from "@/app/components/ui";
import { RowsSkeleton } from "@/app/components/skeletons";
import { api, useApi } from "@/app/lib/api/client";
import type { AdminUser, Me, Page, PlatformRole } from "@/app/lib/api/types";
import { timeAgo } from "@/app/lib/format";

const ROLE: Record<PlatformRole, { label: string; variant: "secondary" | "default" | "success" }> = {
  user: { label: "User", variant: "secondary" },
  admin: { label: "Admin", variant: "default" },
  super_admin: { label: "Super admin", variant: "success" },
};
const PAGE = 25;

export function AdminUsersView() {
  const { data: me } = useApi<Me>("/me");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const q = new URLSearchParams({ limit: String(PAGE), offset: String(offset), ...(search.trim() && { search: search.trim() }) });
  const { data, error, mutate } = useApi<Page<AdminUser>>(`/admin/users?${q}`, { keepPreviousData: true });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const superAdmin = me?.user.platformRole === "super_admin";

  async function setRole(user: AdminUser, role: "user" | "admin") {
    const verb = role === "admin" ? `Make ${user.name} an admin? They’ll see every workspace’s numbers and support tickets.` : `Remove admin access from ${user.name}?`;
    if (!confirm(verb)) return;
    setBusy(user.id);
    setActionError(null);
    try {
      await api(`/admin/users/${user.id}/role`, { method: "PATCH", body: { role } });
      await mutate();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader eyebrow="Admin" title="People" subtitle={superAdmin ? "Everyone with an Aby Socials account. You can make people admins." : "Everyone with an Aby Socials account. Only the super admin can change roles."} />
      <div className="relative mb-4 max-w-md">
        <LuSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} placeholder="Search by name or email" aria-label="Search people" className="pl-9" />
      </div>
      <ErrorNote error={error ?? actionError} />
      {!data ? <RowsSkeleton /> : (
        <Card className="overflow-hidden">
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <tr><th className="px-4 py-2.5">Person</th><th className="px-4 py-2.5">Role</th><th className="px-4 py-2.5">Workspaces</th><th className="px-4 py-2.5">Joined</th><th className="px-4 py-2.5">Last login</th><th className="px-4 py-2.5"><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.items.map((u) => (
                  <tr key={u.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <Avatar name={u.name} size={32} />
                        <div className="min-w-0"><p className="truncate font-medium text-foreground">{u.name}</p><p className="truncate text-xs text-muted-foreground">{u.email}</p></div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5"><Badge dot variant={ROLE[u.platformRole].variant}>{ROLE[u.platformRole].label}</Badge></td>
                    <td className="px-4 py-2.5 tabular-nums">{u.workspaces}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{timeAgo(u.createdAt)}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{u.lastSignInAt ? timeAgo(u.lastSignInAt) : "Never"}</td>
                    <td className="px-4 py-2.5 text-right">
                      {superAdmin && u.platformRole === "user" && <Button size="sm" variant="outline" loading={busy === u.id} onClick={() => setRole(u, "admin")}><LuShieldCheck className="h-3.5 w-3.5" aria-hidden /> Make admin</Button>}
                      {superAdmin && u.platformRole === "admin" && <Button size="sm" variant="destructive-ghost" loading={busy === u.id} onClick={() => setRole(u, "user")}>Remove admin</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.items.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted-foreground">No one matches “{search}”.</p>}
          <Pager total={data.total} offset={offset} page={PAGE} onOffset={setOffset} />
        </Card>
      )}
    </div>
  );
}

export function Pager({ total, offset, page, onOffset }: { total: number; offset: number; page: number; onOffset: (o: number) => void }) {
  if (total <= page) return null;
  return (
    <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
      <span>{offset + 1}–{Math.min(offset + page, total)} of {total}</span>
      <span className="flex gap-2">
        <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => onOffset(Math.max(0, offset - page))}>Previous</Button>
        <Button size="sm" variant="outline" disabled={offset + page >= total} onClick={() => onOffset(offset + page)}>Next</Button>
      </span>
    </div>
  );
}
