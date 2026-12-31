"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Button, Field, GoogleMark, PasswordInput } from "@/app/components/ui";
import { authCall } from "@/app/lib/api/client";
import { FormError, submitWithErrors } from "@/app/lib/forms";
import { confirmGoogleSchema, type ConfirmGoogleValues } from "@/app/lib/validation/schemas";

export function GoogleConfirmForm({ email }: { email: string }) {
  const router = useRouter();
  const form = useForm<ConfirmGoogleValues>({ resolver: zodResolver(confirmGoogleSchema), defaultValues: { password: "" } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = submitWithErrors(form, async ({ password }) => {
    const { next } = await authCall<{ next: string }>("google-confirm", { password });
    router.replace(next);
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="pb-2">
        <span className="mb-4 grid h-11 w-11 place-items-center rounded-full border border-border bg-card" aria-hidden>
          <GoogleMark className="h-5 w-5" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Add Google to your account</h1>
        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
          You already have an Aby Socials account for <span className="font-medium text-foreground">{email}</span>. Enter
          its password once to show it’s yours. After that, Continue with Google logs you straight in.
        </p>
      </div>
      {/* Lets password managers fill the right saved password. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label="Password" error={errors.password?.message}>
        <PasswordInput autoComplete="current-password" autoFocus aria-invalid={Boolean(errors.password)} {...form.register("password")} />
      </Field>
      <FormError form={form} />
      <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
        Log in and add Google
      </Button>
      <p className="pt-2 text-center text-sm text-muted-foreground">
        Not your account?{" "}
        <Link href="/signin" className="font-semibold text-primary hover:underline">
          Log in another way
        </Link>
      </p>
    </form>
  );
}
