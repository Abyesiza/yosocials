"use client";

import { useState } from "react";
import { LuCalendarDays, LuRefreshCw } from "react-icons/lu";
import { Badge, Button, ButtonLink, Card, CardHeader, ErrorNote, Field, Select, Textarea } from "@/app/components/ui";
import { Bone } from "@/app/components/skeletons";
import { api, useApi } from "@/app/lib/api/client";
import type { Account, Autopilot } from "@/app/lib/api/types";
import { dateTime } from "@/app/lib/format";
import { AccountPicker } from "./account-picker";
import { Toggle } from "./plan-form-fields";
import { useWorkspace } from "./workspace-context";

const WEEKS = [2, 3, 4, 5, 6, 8];
const PER_WEEK = [1, 2, 3, 4, 5, 7, 10, 14];

type Settings = Pick<Autopilot, "enabled" | "brief" | "accountIds" | "postsPerWeekPerAccount" | "weeksAhead" | "useTrends">;

/** Autopilot: AI keeps the next few weeks planned with drafts, every morning. */
export function AutopilotCard({ accounts }: { accounts: Account[] }) {
  const { base } = useWorkspace();
  const { data, mutate } = useApi<Autopilot>(`${base}/agent/autopilot`, {
    // While a background run is going, check in so new drafts and the result show up.
    refreshInterval: (latest) => (latest?.running ? 10_000 : 0),
  });
  if (!data) {
    return (
      <Card className="p-6">
        <Bone className="h-5 w-40" />
        <Bone className="mt-4 h-24 w-full" />
      </Card>
    );
  }
  return <AutopilotForm key={data.configured ? "saved" : "new"} pilot={data} accounts={accounts} onSaved={(p) => mutate(p, { revalidate: false })} />;
}

function AutopilotForm({ pilot, accounts, onSaved }: { pilot: Autopilot; accounts: Account[]; onSaved: (p: Autopilot) => void }) {
  const { base, href } = useWorkspace();
  const [form, setForm] = useState<Settings>(() => ({
    enabled: pilot.configured ? pilot.enabled : true,
    brief: pilot.brief,
    accountIds: pilot.configured ? pilot.accountIds.filter((id) => accounts.some((a) => a.id === id)) : accounts.map((a) => a.id),
    postsPerWeekPerAccount: pilot.postsPerWeekPerAccount,
    weeksAhead: pilot.weeksAhead,
    useTrends: pilot.useTrends,
  }));
  const [busy, setBusy] = useState<"save" | "run" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const set = (changes: Partial<Settings>) => setForm((f) => ({ ...f, ...changes }));
  const briefShort = form.brief.trim().length < 10;

  async function act(kind: "save" | "run", call: () => Promise<Autopilot>, done: (p: Autopilot) => string | null) {
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      const next = await call();
      onSaved(next);
      setNotice(done(next));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    act(
      "save",
      () => api<Autopilot>(`${base}/agent/autopilot`, { method: "PUT", body: form }),
      (p) => (!p.enabled ? "Autopilot is off. Drafts it already planned stay on the calendar." : p.running ? "Saved. Autopilot is planning your next weeks now." : "Saved. Autopilot plans every morning."),
    );
  const run = () =>
    act(
      "run",
      () => api<Autopilot>(`${base}/agent/autopilot/run`, { method: "POST" }),
      (p) => (p.running ? "Planning in the background. Drafts appear on the calendar as each week is done." : `Done. ${planned(p.lastRunPosts)}`),
    );

  return (
    <Card>
      <CardHeader title="Autopilot" description="Keeps your calendar planned ahead" icon={<LuRefreshCw />} action={<Badge dot variant={pilot.enabled ? "success" : "secondary"}>{pilot.enabled ? "On" : "Off"}</Badge>} />
      <div className="space-y-5 p-6">
        <p className="text-sm text-muted-foreground">
          Keeps your next {form.weeksAhead} weeks planned. Every morning, AI fills the weeks that are mostly empty, building around posts already on the calendar. Everything it writes is a draft: nothing is posted until you approve it.
        </p>
        <Toggle checked={form.enabled} onChange={(enabled) => set({ enabled })} label="Turn on autopilot" hint="You can turn it off at any time. Drafts it planned stay until you delete them." />
        <Field label="What to post about" hint="Your business, offers, themes and tone. AI uses this every week." error={form.brief && briefShort ? "Describe what to post about in at least 10 characters" : undefined}>
          <Textarea rows={5} value={form.brief} onChange={(e) => set({ brief: e.target.value })} placeholder="Budgeting app for young professionals in Kampala. Mix money tips, product updates and customer stories. Friendly, no jargon." />
        </Field>
        <AccountPicker accounts={accounts} selected={form.accountIds} onChange={(accountIds) => set({ accountIds })} label="Accounts" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Plan ahead">
            <Select value={form.weeksAhead} onChange={(e) => set({ weeksAhead: Number(e.target.value) })}>
              {WEEKS.map((w) => <option key={w} value={w}>{w} weeks</option>)}
            </Select>
          </Field>
          <Field label="Posts per week, per account">
            <Select value={form.postsPerWeekPerAccount} onChange={(e) => set({ postsPerWeekPerAccount: Number(e.target.value) })}>
              {PER_WEEK.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </Field>
        </div>
        <Toggle checked={form.useTrends} onChange={(useTrends) => set({ useTrends })} label="Use what’s trending" hint="AI checks trends for your audience’s country each week and uses the ones that fit." />

        <ErrorNote error={error} />
        {notice && <p role="status" className="text-sm text-success">{notice}</p>}
        {pilot.lastError && !error && <ErrorNote error={pilot.lastError} />}

        <div className="flex flex-wrap items-center gap-2">
          <Button loading={busy === "save"} disabled={briefShort || form.accountIds.length === 0 || busy !== null} onClick={save}>Save autopilot</Button>
          {pilot.configured && pilot.enabled && (
            <Button variant="outline" loading={busy === "run" || pilot.running} disabled={busy !== null || pilot.running} onClick={run}>
              <LuRefreshCw className="h-4 w-4" aria-hidden /> {pilot.running ? "Planning…" : "Plan now"}
            </Button>
          )}
          <ButtonLink href={href("/calendar")} variant="ghost" size="sm"><LuCalendarDays className="h-4 w-4" aria-hidden /> View calendar</ButtonLink>
        </div>
        {!pilot.background && pilot.configured && pilot.enabled && (
          <p className="text-xs text-muted-foreground">Planning several weeks can take a minute or two. Keep this page open until it finishes.</p>
        )}
        {pilot.lastRunAt && (
          <p className="text-xs text-muted-foreground">Last planned {dateTime(pilot.lastRunAt)}. {planned(pilot.lastRunPosts)}</p>
        )}
      </div>
    </Card>
  );
}

function planned(n: number | null): string {
  if (!n) return "Every week already had enough posts, so nothing new was planned.";
  return `${n} new ${n === 1 ? "draft" : "drafts"} to review.`;
}
