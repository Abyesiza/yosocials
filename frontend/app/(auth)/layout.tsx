import Image from "next/image";
import Link from "next/link";
import teamPhoto from "@/public/auth/african-business-team.jpg";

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
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            Built for African business
          </p>
          <h2 className="max-w-lg text-2xl font-bold leading-tight sm:text-3xl lg:text-4xl">
            Grow your business beyond borders.
          </h2>
          <p className="mt-3 hidden max-w-md text-base leading-7 text-white/85 sm:block">
            Plan, post and track every platform in one place. Reach customers from Kampala to Lagos, and the
            world.
          </p>
        </div>
      </section>

      {/* Form side: no card, no border — just open space. */}
      <section className="flex flex-1 items-start justify-center px-6 py-10 sm:px-10 lg:items-center lg:py-16">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-10 flex items-center gap-3">
            <Image src="/logo.png" alt="" width={1024} height={1024} className="h-11 w-11" priority />
            <span className="text-xl font-bold tracking-tight text-foreground">Aby Socials</span>
          </Link>
          {children}
        </div>
      </section>
    </main>
  );
}
