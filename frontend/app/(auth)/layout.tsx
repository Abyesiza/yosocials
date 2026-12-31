import Image from "next/image";
import Link from "next/link";
import { LuCircleCheck } from "react-icons/lu";
import { PlatformIcon } from "@/app/components/ui";
import { CopyrightYear } from "@/app/(marketing)/_components/site-footer";
import type { Platform } from "@/app/lib/api/types";
import teamPhoto from "@/public/auth/african-business-team.jpg";

const PLATFORMS: Platform[] = ["instagram", "tiktok", "youtube", "linkedin", "x", "bluesky", "mastodon", "telegram", "discord"];
const POINTS = ["One composer for every platform", "AI plans your week at the best times", "Nothing posts until you approve it"];

// Photo: Iwaria Inc. on Unsplash (Unsplash License) — unsplash.com/photos/M7ALc3UuX_g
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-dvh flex-1 flex-col bg-background lg:flex-row">
      {/* Full-bleed photo: a short band on phones, the left half on desktop. */}
      <section className="relative h-64 shrink-0 overflow-hidden sm:h-80 lg:h-auto lg:w-[55%]">
        <Image
          src={teamPhoto}
          alt="Three African entrepreneurs planning their business together around a laptop"
          fill
          priority
          placeholder="blur"
          sizes="(min-width: 1024px) 55vw, 100vw"
          className="object-cover object-[center_35%]"
        />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/10" />
        <div className="absolute inset-x-0 bottom-0 p-6 text-white sm:p-10 lg:p-14">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider backdrop-blur">
            Built for African business
          </p>
          <h2 className="max-w-lg text-2xl font-bold leading-tight sm:text-3xl lg:text-4xl">
            Grow your business beyond borders.
          </h2>
          <p className="mt-3 hidden max-w-md text-base leading-7 text-white/85 sm:block">
            Plan, post and track every platform in one place. Reach customers from Kampala to Lagos, and the
            world.
          </p>
          <ul className="mt-6 hidden space-y-2 lg:block">
            {POINTS.map((p) => (
              <li key={p} className="flex items-center gap-2 text-sm text-white/90">
                <LuCircleCheck className="h-4 w-4 shrink-0 text-[#25d266]" aria-hidden /> {p}
              </li>
            ))}
          </ul>
          <div className="mt-8 hidden items-center gap-3 lg:flex" aria-label="Works with">
            <span className="text-xs font-medium uppercase tracking-wider text-white/60">Works with</span>
            <span className="flex items-center gap-2">
              {PLATFORMS.map((p) => (
                <span key={p} className="grid h-8 w-8 place-items-center rounded-full bg-white shadow-sm">
                  <PlatformIcon platform={p} size={16} />
                </span>
              ))}
            </span>
          </div>
        </div>
      </section>

      {/* Form side: no card, no border — just open space. */}
      <section className="flex flex-1 flex-col px-6 py-10 sm:px-10 lg:py-12">
        <div className="flex flex-1 items-start justify-center lg:items-center">
          <div className="w-full max-w-sm">
            <Link href="/" className="mb-10 flex items-center gap-3">
              <Image src="/logo.png" alt="" width={1024} height={1024} className="h-10 w-10" priority />
              <span className="text-xl font-bold tracking-tight text-foreground">Aby Socials</span>
            </Link>
            {children}
          </div>
        </div>
        <footer className="mx-auto mt-10 flex w-full max-w-sm items-center justify-between text-xs text-muted-foreground">
          <span>© <CopyrightYear /> Aby Socials</span>
          <span className="flex gap-4">
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
          </span>
        </footer>
      </section>
    </main>
  );
}
