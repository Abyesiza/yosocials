const initialsOf = (name: string) =>
  name
    .replace(/^@/, "")
    .split(/[\s._@-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("") || "?";

// Soft tints with dark text (all AA); a name always gets the same one.
const TINTS = [
  "bg-[#e0edff] text-[#0b4fb3]",
  "bg-[#dcfce7] text-[#166534]",
  "bg-[#fef3c7] text-[#92400e]",
  "bg-[#ffe4e6] text-[#9f1239]",
  "bg-[#ede9fe] text-[#5b21b6]",
  "bg-[#ccfbf1] text-[#115e59]",
];
const tintOf = (name: string) => TINTS[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TINTS.length];

/** Avatar with an optional story-style ring in the logo's colors. */
export function Avatar({
  name,
  src,
  size = 40,
  ring = false,
}: {
  name: string;
  src?: string | null;
  size?: number;
  ring?: boolean;
}) {
  const inner = (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ${src ? "bg-muted" : tintOf(name)}`}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {src ? (
        // Avatars come from many platform CDNs that next/image would each need allowlisted.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
  if (!ring) return inner;
  return (
    <span
      className="inline-flex rounded-full p-[2px]"
      style={{
        background:
          "conic-gradient(var(--brand-yellow), var(--brand-red), var(--brand-green), var(--brand-blue), var(--brand-yellow))",
      }}
    >
      <span className="rounded-full bg-background p-[2px]">{inner}</span>
    </span>
  );
}
