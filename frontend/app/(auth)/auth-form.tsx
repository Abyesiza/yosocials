"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { Button, Field, GoogleButton, Input, PasswordInput, PasswordStrength } from "@/app/components/ui";
import { authCall } from "@/app/lib/api/client";
import { FormError, submitWithErrors } from "@/app/lib/forms";
import { takeNotice } from "@/app/lib/notice";
import { signInSchema, signUpSchema } from "@/app/lib/validation/schemas";

// Only follow same-site relative paths, so ?next= can't send users elsewhere.
const safeNext = (next: string | null) =>
  next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

type SignUpInput = z.input<typeof signUpSchema>;

export function AuthForm({ mode, google }: { mode: "signin" | "signup"; google: boolean }) {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const signup = mode === "signup";
  const form = useForm<SignUpInput, unknown, z.output<typeof signUpSchema>>({
    // Sign-in only validates the fields it renders.
    resolver: zodResolver((signup ? signUpSchema : signInSchema) as typeof signUpSchema),
    defaultValues: { name: "", email: "", password: "", confirmPassword: "", workspaceName: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const password = useWatch({ control: form.control, name: "password" });

  // A message from the Google redirect, e.g. "Google hasn’t confirmed the email…".
  useEffect(() => {
    const notice = takeNotice();
    if (notice) form.setError("root.server", { message: notice.message });
  }, [form]);

  const onSubmit = submitWithErrors(form, async (values) => {
    // The confirmation only checks typing; the API takes the password once.
    const { name, email, password, workspaceName } = values;
    await authCall(mode, signup ? { name, email, password, workspaceName } : { email, password });
    router.replace(next);
    router.refresh();
  });

  const switchHref = `${signup ? "/signin" : "/signup"}${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="pb-2">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{signup ? "Create your account" : "Welcome back"}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {signup ? "Plan, post and track every platform in one place." : "Log in to plan, publish and track your posts."}
        </p>
      </div>
      {google && (
        <>
          <GoogleButton href={`/auth/google${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`} />
          <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden>
            <span className="h-px flex-1 bg-border" />
            or with your email
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      {signup && (
        <Field label="Name" error={errors.name?.message}>
          <Input autoComplete="name" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
        </Field>
      )}
      <Field label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" aria-invalid={Boolean(errors.email)} {...form.register("email")} />
      </Field>
      <Field label="Password" hint={signup ? "At least 8 characters. A short phrase is easy to remember and hard to guess." : undefined} error={errors.password?.message}>
        <PasswordInput autoComplete={signup ? "new-password" : "current-password"} aria-invalid={Boolean(errors.password)} {...form.register("password")} />
        {signup && <PasswordStrength value={password ?? ""} />}
      </Field>
      {signup && (
        <Field label="Confirm password" error={errors.confirmPassword?.message}>
          <PasswordInput autoComplete="new-password" aria-invalid={Boolean(errors.confirmPassword)} {...form.register("confirmPassword")} />
        </Field>
      )}
      {signup && (
        <Field label="Workspace name (optional)" hint="You can rename it later." error={errors.workspaceName?.message}>
          <Input placeholder="Acme Marketing" {...form.register("workspaceName")} />
        </Field>
      )}
      <FormError form={form} />
      {signup && (
        <p className="text-xs leading-5 text-muted-foreground">
          By signing up{google ? " (with Google or your email)" : ""}, you agree to our{" "}
          <Link href="/terms" className="font-medium text-primary hover:underline">Terms of Service</Link> and{" "}
          <Link href="/privacy" className="font-medium text-primary hover:underline">Privacy Policy</Link>.
        </p>
      )}
      <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
        {signup ? "Sign up" : "Log in"}
      </Button>
      <p className="pt-2 text-center text-sm text-muted-foreground">
        {signup ? "Have an account? " : "Don’t have an account? "}
        <Link href={switchHref} className="font-semibold text-primary hover:underline">
          {signup ? "Log in" : "Sign up"}
        </Link>
      </p>
    </form>
  );
}
