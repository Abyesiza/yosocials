"use client";

import { useState, type InputHTMLAttributes, type KeyboardEvent, type Ref } from "react";
import { LuEye, LuEyeOff } from "react-icons/lu";
import { cn, focusRing } from "./cn";
import { Input } from "./field";

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  ref?: Ref<HTMLInputElement>;
  /** What the eye reveals, for its label: "password", "app password", "bot token"… */
  what?: string;
  /** Tokens and keys: monospace, and no spelling or capital-letter help. */
  secret?: boolean;
};

/**
 * A password or secret field with a show/hide eye and a Caps Lock warning.
 * Works with react-hook-form's `register` (the ref passes straight through).
 */
export function PasswordInput({ what = "password", secret = false, className, onKeyUp, onBlur, ...rest }: PasswordInputProps) {
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const checkCaps = (e: KeyboardEvent<HTMLInputElement>) => {
    setCaps(e.getModifierState?.("CapsLock") ?? false);
    onKeyUp?.(e);
  };

  return (
    <span className="block">
      <span className="relative block">
        <Input
          {...rest}
          type={shown ? "text" : "password"}
          onKeyUp={checkCaps}
          onBlur={(e) => { setCaps(false); onBlur?.(e); }}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          className={cn("pr-12", secret && "font-mono text-[13px] tracking-tight", className)}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? `Hide ${what}` : `Show ${what}`}
          aria-pressed={shown}
          title={shown ? `Hide ${what}` : `Show ${what}`}
          className={cn("absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground", focusRing)}
        >
          {shown ? <LuEyeOff className="h-[18px] w-[18px]" aria-hidden /> : <LuEye className="h-[18px] w-[18px]" aria-hidden />}
        </button>
      </span>
      {caps && <span role="status" className="mt-1 block text-xs font-medium text-warning">Caps Lock is on.</span>}
    </span>
  );
}

/** How strong a new password looks, from 0 (empty) to 4. A nudge only; the server enforces the rules. */
export function passwordStrength(value: string): 0 | 1 | 2 | 3 | 4 {
  if (!value) return 0;
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(value)).length;
  if (value.length < 8) return 1;
  if (value.length >= 14 && variety >= 2) return 4;
  if (value.length >= 10 && variety >= 3) return 4;
  return variety >= 3 || value.length >= 12 ? 3 : 2;
}

const STRENGTH = [
  null,
  { label: "Too short", bar: "bg-destructive" },
  { label: "Okay", bar: "bg-warning" },
  { label: "Good", bar: "bg-primary" },
  { label: "Strong", bar: "bg-success" },
] as const;

export function PasswordStrength({ value }: { value: string }) {
  const level = passwordStrength(value);
  const meta = STRENGTH[level];
  if (!meta) return null;
  return (
    <span className="mt-2 flex items-center gap-3" aria-live="polite">
      <span aria-hidden className="grid flex-1 grid-cols-4 gap-1">
        {[1, 2, 3, 4].map((i) => <span key={i} className={cn("h-1 rounded-full", i <= level ? meta.bar : "bg-muted")} />)}
      </span>
      <span className="w-16 text-right text-xs font-medium text-muted-foreground">{meta.label}</span>
    </span>
  );
}
