"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useSWRConfig } from "swr";
import { Button, Card, CardHeader, Field, PasswordInput, PasswordStrength } from "@/app/components/ui";
import { api } from "@/app/lib/api/client";
import { FormError, submitWithErrors } from "@/app/lib/forms";
import { passwordSchema, setPasswordSchema, type PasswordValues } from "@/app/lib/validation/schemas";

/** Changes the password, or sets a first one for accounts that log in with Google. */
export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const { mutate } = useSWRConfig();
  const [changed, setChanged] = useState(false);
  const form = useForm<PasswordValues>({
    resolver: zodResolver(hasPassword ? passwordSchema : (setPasswordSchema as unknown as typeof passwordSchema)),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const newPassword = useWatch({ control: form.control, name: "newPassword" });

  const onSubmit = submitWithErrors(form, async (values) => {
    setChanged(false);
    await api("/me/password", {
      body: hasPassword ? { currentPassword: values.currentPassword, newPassword: values.newPassword } : { newPassword: values.newPassword },
    });
    form.reset();
    setChanged(true);
    if (!hasPassword) await mutate("/me");
  });

  return (
    <Card>
      <CardHeader title={hasPassword ? "Password" : "Set a password"} />
      <form onSubmit={onSubmit} noValidate className="space-y-4 p-5">
        {hasPassword ? (
          <Field label="Current password" error={errors.currentPassword?.message}>
            <PasswordInput what="current password" autoComplete="current-password" aria-invalid={Boolean(errors.currentPassword)} {...form.register("currentPassword")} />
          </Field>
        ) : (
          <p className="text-sm text-muted-foreground">You log in with Google. Add a password to also log in with your email.</p>
        )}
        <Field label="New password" hint="At least 8 characters. We’ll log you out on your other devices." error={errors.newPassword?.message}>
          <PasswordInput what="new password" autoComplete="new-password" aria-invalid={Boolean(errors.newPassword)} {...form.register("newPassword")} />
          <PasswordStrength value={newPassword ?? ""} />
        </Field>
        <Field label="Confirm new password" error={errors.confirmPassword?.message}>
          <PasswordInput what="new password" autoComplete="new-password" aria-invalid={Boolean(errors.confirmPassword)} {...form.register("confirmPassword")} />
        </Field>
        <FormError form={form} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" loading={isSubmitting}>{hasPassword ? "Change password" : "Set password"}</Button>
          {changed && <span role="status" className="text-sm text-success">Password saved. Your other devices are logged out.</span>}
        </div>
      </form>
    </Card>
  );
}
