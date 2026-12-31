"use client";

import { useState } from "react";
import { LuSearch } from "react-icons/lu";
import { Card, ErrorNote, Input, PageHeader } from "@/app/components/ui";
import { RowsSkeleton } from "@/app/components/skeletons";
import { useApi } from "@/app/lib/api/client";
import type { AdminWorkspace, Page } from "@/app/lib/api/types";
import { timeAgo } from "@/app/lib/format";
import { Pager } from "./admin-users";

const PAGE = 25;

export function AdminWorkspacesView() {
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const q = new URLSearchParams({ limit: String(PAGE), offset: String(offset), ...(search.trim() && { search: search.trim() }) });
  const { data, error } = useApi<Page<AdminWorkspace>>(`/admin/workspaces?${q}`, { keepPreviousData: true });
  return (
    <div>
      <PageHeader eyebrow="Admin" title="Workspaces" subtitle="Every workspace, with its members, connected accounts and posts." />
      <div className="relative mb-4 max-w-md">
        <LuSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} placeholder="Search by workspace name" aria-label="Search workspaces" className="pl-9" />
      </div>
      <ErrorNote error={error} />
      {!data ? <RowsSkeleton /> : (
        <Card className="overflow-hidden">
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <tr><th className="px-4 py-2.5">Workspace</th><th className="px-4 py-2.5">Owner</th><th className="px-4 py-2.5 text-right">Members</th><th className="px-4 py-2.5 text-right">Accounts</th><th className="px-4 py-2.5 text-right">Scheduled</th><th className="px-4 py-2.5 text-right">Published</th><th className="px-4 py-2.5">Created</th></tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {data.items.map((w) => (
                  <tr key={w.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5 font-medium text-foreground">{w.name}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{w.owner ?? "–"}</td>
                    <td className="px-4 py-2.5 text-right">{w.members}</td>
                    <td className="px-4 py-2.5 text-right">{w.accounts}</td>
                    <td className="px-4 py-2.5 text-right">{w.scheduled}</td>
                    <td className="px-4 py-2.5 text-right">{w.published}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{timeAgo(w.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.items.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted-foreground">No workspaces match “{search}”.</p>}
          <Pager total={data.total} offset={offset} page={PAGE} onOffset={setOffset} />
        </Card>
      )}
    </div>
  );
}
