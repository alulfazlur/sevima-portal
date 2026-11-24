"use client";

import { useActionState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login } from "./actions";

export type DemoGroup = {
  campus: string;
  accounts: { label: string; email: string; note?: string }[];
};

export function LoginForm({ demo }: { demo?: { password: string; groups: DemoGroup[] } }) {
  const [state, action, pending] = useActionState(login, undefined);
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);

  function fillForm(e: string) {
    if (email.current) email.current.value = e;
    if (password.current && demo) password.current.value = demo.password;
    password.current?.focus();
  }

  return (
    <div className="space-y-8">
      <form action={action} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            ref={email}
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            inputMode="email"
            required
            className="h-11 text-base"
            aria-invalid={state?.error ? true : undefined}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Kata sandi</Label>
          <Input
            ref={password}
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="h-11 text-base"
            aria-invalid={state?.error ? true : undefined}
          />
        </div>
        <p role="alert" aria-live="polite" className="min-h-5 text-sm text-destructive">
          {state?.error}
        </p>
        <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={pending}>
          {pending ? "Memeriksa…" : "Masuk"}
        </Button>
      </form>

      {demo && (
        <section aria-labelledby="demo-title" className="border-t pt-6">
          <h2 id="demo-title" className="eyebrow !font-sans">
            Akun demo · kata sandi{" "}
            {/* normal-case: .eyebrow memaksa huruf kapital, padahal kata sandinya huruf kecil */}
            <code className="font-mono normal-case tracking-normal text-foreground">{demo.password}</code>
          </h2>
          <div className="mt-4 space-y-4">
            {demo.groups.map((g) => (
              <div key={g.campus}>
                <p className="mb-2 text-sm font-medium">{g.campus}</p>
                <div className="flex flex-wrap gap-2">
                  {g.accounts.map((a) => (
                    <button
                      key={a.email}
                      type="button"
                      onClick={() => fillForm(a.email)}
                      title={a.email}
                      className="rounded-full border bg-card px-3 py-1.5 text-xs transition-colors hover:border-primary hover:text-primary focus-visible:outline-2"
                    >
                      {a.label}
                      {a.note && <span className="ml-1 text-muted-foreground">· {a.note}</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
