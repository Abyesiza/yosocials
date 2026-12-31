"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { LuRefreshCw, LuSparkles } from "react-icons/lu";
import { Button, ButtonLink, Card, CardHeader, cn, EmptyState, focusRing, PageHeader } from "@/app/components/ui";
import { FormSkeleton } from "@/app/components/skeletons";
import { api, useApi } from "@/app/lib/api/client";
import type { Account, AgentCapabilities, PlanResult, PlatformInfo } from "@/app/lib/api/types";
import { startOfDayIn, suggestedZone } from "@/app/lib/audience";
import { FormError, submitWithErrors } from "@/app/lib/forms";
import { planSchema } from "@/app/lib/validation/schemas";
import type { Audience } from "./audience-fields";
import { AudienceNudge } from "./audience-nudge";
import { AutopilotCard } from "./autopilot-card";
import { todayIn } from "./calendar-utils";
import { PlanFormFields, type PlanToggles } from "./plan-form-fields";
import { PlanResults } from "./plan-results";
import { RoleGate } from "./role-gate";
import { TrendsPanel } from "./trends-panel";
import { useWorkspace } from "./workspace-context";

export function PlanView() {
  return (
    <RoleGate role="editor" skeleton={<FormSkeleton fields={4} />}>
      <Planner />
    </RoleGate>
  );
}

function Planner() {
  const { base, href, can, workspace } = useWorkspace();
  const { data: accounts } = useApi<Account[]>(`${base}/accounts`);
  const { data: caps } = useApi<PlatformInfo[]>("/integrations");
  const { data: ai } = useApi<AgentCapabilities>(`${base}/agent/capabilities`, { revalidateOnFocus: false });
  const [selected, setSelected] = useState<string[] | null>(null);
  const [audience, setAudience] = useState<Audience>(() => {
    const country = workspace?.audienceCountry ?? "";
    return { country, timeZone: workspace?.audienceTimeZone ?? suggestedZone(country) };
  });
  const [toggles, setToggles] = useState<PlanToggles>({ useTrends: true, searchWeb: false });
  const [result, setResult] = useState<PlanResult | null>(null);
  const [mode, setMode] = useState<"plan" | "autopilot">("plan");

  const form = useForm<z.input<typeof planSchema>, unknown, z.output<typeof planSchema>>({
    resolver: zodResolver(planSchema),
    defaultValues: { brief: "", startDate: todayIn(audience.timeZone), days: 7, postsPerWeekPerAccount: 4 },
  });

  if (!accounts) return <FormSkeleton fields={4} />;
  if (accounts.length === 0) {
    return (
      <EmptyState
        title="Connect an account first"
        body="AI plans posts for the accounts connected to this workspace."
        action={can("admin") && <ButtonLink href={href("/accounts")}>Connect an account</ButtonLink>}
      />
    );
  }
  const chosen = selected ?? accounts.map((a) => a.id);
  const zone = audience.timeZone;

  const onSubmit = submitWithErrors(form, async (values) => {
    setResult(null);
    const plan = await api<PlanResult>(`${base}/agent/plan`, {
      body: {
        ...values,
        accountIds: chosen,
        startDate: startOfDayIn(values.startDate, zone),
        timezone: zone,
        ...(audience.country && { country: audience.country }),
        useTrends: toggles.useTrends,
        searchWeb: Boolean(ai?.searchWeb && toggles.searchWeb),
      },
    });
    setResult(plan);
  });

  const addToBrief = (term: string) => {
    const brief = form.getValues("brief").trim();
    form.setValue("brief", `${brief}${brief ? "\n" : ""}Trending now: ${term}`, { shouldDirty: true });
  };

  const { isSubmitting } = form.formState;
  return (
    <div>
      <AudienceNudge />
      <PageHeader eyebrow="Planner" title="Plan with AI" subtitle="Describe your goal and AI drafts posts at the best times for each platform. Nothing is posted until you approve it." />
      {/* Inputs on the left (sticky on wide screens), the plan you review on the right. */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
        <div className="scrollbar-none space-y-4 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-6rem)] xl:self-start xl:overflow-y-auto">
          <div role="tablist" aria-label="How to plan" className="grid grid-cols-2 gap-1 rounded-full border border-border bg-card p-1 shadow-card">
            {([["plan", "New plan", LuSparkles], ["autopilot", "Autopilot", LuRefreshCw]] as const).map(([value, label, Icon]) => (
              <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => setMode(value)} className={cn("flex min-h-10 items-center justify-center gap-2 rounded-full text-sm font-medium transition-colors", focusRing, mode === value ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                <Icon className="h-4 w-4" aria-hidden /> {label}
              </button>
            ))}
          </div>
          {mode === "plan" ? (
            <Card>
              <CardHeader title="New plan" description="Tell AI what you want to achieve" icon={<LuSparkles />} />
              <form onSubmit={onSubmit} noValidate className="space-y-5 p-5">
                <PlanFormFields
                  form={form}
                  accounts={accounts}
                  caps={caps ?? []}
                  chosen={chosen}
                  onChosen={setSelected}
                  audience={audience}
                  onAudience={setAudience}
                  toggles={toggles}
                  onToggles={setToggles}
                  canSearchWeb={Boolean(ai?.searchWeb)}
                />
                <FormError form={form} />
                <div className="sticky bottom-0 -mx-5 -mb-5 border-t border-border bg-card/95 px-5 py-4 backdrop-blur">
                  <Button type="submit" size="lg" loading={isSubmitting} disabled={chosen.length === 0} className="w-full">
                    <LuSparkles className="h-4 w-4" aria-hidden /> {isSubmitting ? "Planning…" : "Plan my posts"}
                  </Button>
                </div>
              </form>
            </Card>
          ) : (
            <AutopilotCard accounts={accounts} />
          )}
        </div>
        <section aria-label="Your plan" className="min-w-0 space-y-6">
          <PlanResults result={result} caps={caps ?? []} onPosts={(update) => setResult((r) => (r ? { ...r, posts: update(r.posts) } : r))} />
          <TrendsPanel country={audience.country} onAdd={(t) => { addToBrief(t); setMode("plan"); }} />
        </section>
      </div>
    </div>
  );
}
