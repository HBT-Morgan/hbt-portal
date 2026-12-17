import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Headphones, Lock } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useMemberAccess } from "@/lib/access";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";

type Episode = Database["public"]["Tables"]["podcast_episodes"]["Row"];
type Platform = "spotify" | "apple" | "iheart" | "here";

const searchSchema = z.object({
  platform: z.enum(["spotify", "apple", "iheart", "none", "here"]).optional().catch(undefined),
  ep: z.union([z.string(), z.number()]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/_portal/podcast")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Podcast Library: Your Roadmap to Rebuilding Trust" },
      { name: "description", content: "24 essential episodes on healing the hurt, rebuilding trust, and reconnecting." },
      { property: "og:title", content: "Podcast Library: Your Roadmap to Rebuilding Trust" },
      { property: "og:description", content: "24 essential episodes on healing the hurt, rebuilding trust, and reconnecting." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Podcast,
});

const ICON = "https://assets.cdn.filesafe.space/4LcQzJICNy5BxqBonnlY/media/";
const PLATFORMS: Record<Exclude<Platform, "here">, { name: string; short: string; color: string; icon: string; field: "spotify_url" | "apple_url" | "iheart_url" }> = {
  spotify: { name: "Spotify", short: "Spotify", color: "#1DB954", icon: `${ICON}6a4be1bf6d56bf390d106d17.png`, field: "spotify_url" },
  apple: { name: "Apple Podcasts", short: "Apple Podcasts", color: "#A934C4", icon: `${ICON}6a4be1bf6a04624f33e2dafa.png`, field: "apple_url" },
  iheart: { name: "iHeart Podcasts", short: "iHeart", color: "#C6002B", icon: `${ICON}6a4be1bf6d56bf390d106d20.png`, field: "iheart_url" },
};
const SUBTITLE: Record<Platform, string> = {
  spotify: "Tap any episode to open it in Spotify.",
  apple: "Tap any episode to open it in Apple Podcasts.",
  iheart: "Tap any episode to open it in iHeart.",
  here: "Press play on any episode, right here, no app needed.",
};
const libsyn = (id: string) =>
  `https://play.libsyn.com/embed/episode/id/${id}/height/128/theme/modern/size/standard/thumbnail/yes/custom-color/303453/time-start/00:00:00/playlist-height/200/direction/forward/download/yes/font-color/FFFFFF`;

const tileNum = (e: Episode) => (e.is_bonus ? e.badge ?? "B" : String(e.number ?? "").padStart(2, "0"));
const matchKey = (e: Episode, ep: string) => e.key.toLowerCase() === ep.toLowerCase() || String(e.number) === String(Number(ep));

function Podcast() {
  const { org, userId, modules } = useOrg();
  const search = Route.useSearch();
  const access = useMemberAccess(org.id, userId);
  const storeKey = `podcast-platform:${userId}`;
  const [platform, setPlatformState] = useState<Platform>("here");
  const [selected, setSelected] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const scrolled = useRef(false);

  const { data: episodes, isLoading } = useQuery({
    queryKey: ["podcast", org.id],
    queryFn: async () => (await supabase.from("podcast_episodes").select("*").eq("org_id", org.id).eq("published", true).order("position")).data ?? [],
  });

  const sorted = useMemo(() => {
    const list = episodes ?? [];
    return [...list.filter((e) => e.is_bonus), ...list.filter((e) => !e.is_bonus)];
  }, [episodes]);

  useEffect(() => {
    const p = search.platform === "none" ? "here" : search.platform;
    if (p) setPlatformState(p);
    else {
      const saved = window.localStorage.getItem(storeKey) as Platform | null;
      if (saved && ["spotify", "apple", "iheart", "here"].includes(saved)) setPlatformState(saved);
    }
  }, [search.platform, storeKey]);

  useEffect(() => {
    if (!sorted.length) return;
    const fromLink = search.ep !== undefined ? sorted.find((e) => matchKey(e, String(search.ep))) : undefined;
    const first = fromLink ?? sorted[0];
    if (!first) return;
    setSelected((cur) => cur ?? first.id);
    if (fromLink && !scrolled.current) {
      scrolled.current = true;
      setSelected(fromLink.id);
      setMobileOpen(fromLink.id);
      requestAnimationFrame(() => document.querySelectorAll(`[data-ep="${fromLink.id}"]`).forEach((n) => (n as HTMLElement).offsetParent && n.scrollIntoView({ behavior: "smooth", block: "center" })));
    }
  }, [sorted, search.ep]);

  function setPlatform(p: Platform) {
    setPlatformState(p);
    setPlaying(null);
    window.localStorage.setItem(storeKey, p);
  }

  if (!modules.podcast.enabled) return <main className="p-10 text-muted-foreground">The podcast library is not available in this portal.</main>;
  const locked = modules.podcast.requiresEntitlement && access.data && !access.data.podcast && !episodes?.length;
  const current = sorted.find((e) => e.id === selected) ?? sorted[0];

  return (
    <main className="bg-background pb-16">
      <section className="bg-navy px-5 pb-12 pt-12 text-center sm:pt-16">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-light">
            <span className="h-px w-10 bg-gold-light/70" />Your curated playlist<span className="h-px w-10 bg-gold-light/70" />
          </div>
          <h1 className="mt-4 font-display text-4xl font-medium leading-tight text-on-dark sm:text-5xl">Your Roadmap to Rebuilding Trust</h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-on-dark-muted">
            24 essential episodes on healing the hurt, rebuilding trust, and reconnecting, in the exact order we recommend. {SUBTITLE[platform]}
          </p>
          <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.2em] text-on-dark-muted">Listening on</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {(["spotify", "apple", "iheart", "here"] as Platform[]).map((p) => {
              const active = platform === p;
              return (
                <button key={p} type="button" onClick={() => setPlatform(p)} aria-pressed={active}
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition ${active ? "border-on-dark bg-card text-navy" : "border-on-dark/30 text-on-dark hover:border-on-dark/60"}`}>
                  {p === "here" ? <Headphones className="h-4 w-4" /> : <img src={PLATFORMS[p].icon} alt="" className="h-4 w-4 rounded-sm" />}
                  {p === "here" ? "Listen Here" : PLATFORMS[p].name}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <div className="mx-auto mt-8 max-w-[1120px] px-4 sm:px-5">
        {isLoading && <p className="text-muted-foreground">Loading episodes…</p>}
        {locked && (
          <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center">
            <Lock className="mx-auto h-6 w-6 text-navy" />
            <p className="mt-3 font-display text-2xl text-navy">The podcast library is locked</p>
            {access.data?.podcastProduct?.price_text && <p className="mt-2 text-sm font-semibold">{access.data.podcastProduct.price_text}</p>}
            {access.data?.podcastProduct?.purchase_url && <Button asChild className="mt-4"><a href={access.data.podcastProduct.purchase_url} target="_blank" rel="noopener noreferrer">Get access</a></Button>}
          </div>
        )}

        {current && (
          <>
            {/* Desktop */}
            <div className="hidden min-[860px]:grid min-[860px]:grid-cols-[340px_1fr] min-[860px]:gap-[26px]">
              <ol className="max-h-[640px] overflow-y-auto rounded-2xl border border-border bg-card py-2">
                {sorted.map((e) => (
                  <li key={e.id} data-ep={e.id}>
                    <button type="button" onClick={() => { setSelected(e.id); setPlaying(null); }}
                      className={`flex w-full items-center gap-3 border-l-[3px] px-4 py-3 text-left transition ${e.id === current.id ? "border-terracotta bg-row-active" : "border-transparent hover:bg-row-hover"}`}>
                      <Tile e={e} />
                      <span className="min-w-0">
                        {e.is_bonus && <span className="block text-[10px] font-bold uppercase tracking-wider text-cta">{e.label}</span>}
                        <span className="line-clamp-2 text-sm font-medium leading-snug text-navy">{e.title}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
              <div className="rounded-2xl border border-border bg-card p-6">
                <Detail e={current} platform={platform} playing={playing === current.id} onPlay={() => setPlaying(current.id)} />
              </div>
            </div>

            {/* Mobile accordion */}
            <ol className="space-y-3 min-[860px]:hidden">
              {sorted.map((e) => {
                const open = mobileOpen === e.id;
                return (
                  <li key={e.id} data-ep={e.id} className={`overflow-hidden rounded-2xl border bg-card ${open ? "border-terracotta" : "border-border"}`}>
                    <button type="button" aria-expanded={open} onClick={() => { setMobileOpen(open ? null : e.id); setPlaying(null); }} className="flex w-full items-center gap-3 p-3 text-left">
                      <Tile e={e} />
                      <span className="min-w-0 flex-1">
                        {e.is_bonus && <span className="block text-[10px] font-bold uppercase tracking-wider text-cta">{e.label}</span>}
                        <span className="line-clamp-2 text-sm font-medium leading-snug text-navy">{e.title}</span>
                      </span>
                      <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition ${open ? "rotate-180" : ""}`} />
                    </button>
                    {open && <div className="px-3 pb-4"><Detail e={e} platform={platform} playing={playing === e.id} onPlay={() => setPlaying(e.id)} /></div>}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
    </main>
  );
}

function Tile({ e }: { e: Episode }) {
  return (
    <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[10px] font-display text-base font-semibold text-on-dark ${e.is_bonus ? "bg-cta" : "bg-gradient-to-br from-navy-from to-navy-to"}`}>
      {tileNum(e)}
    </span>
  );
}

function Artwork({ e }: { e: Episode }) {
  if (e.artwork_url) return <img src={e.artwork_url} alt="" className="aspect-video w-full rounded-[12px] object-cover" />;
  return (
    <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-[12px] bg-gradient-to-br from-navy-from to-navy-to">
      <span className="absolute left-[30%] top-1/2 h-48 w-48 -translate-y-1/2 rounded-full border border-gold-light/50" />
      <span className="absolute left-[42%] top-1/2 h-48 w-48 -translate-y-1/2 rounded-full border border-gold-light/50" />
      <div className="relative text-center">
        <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-gold-light">Healing Broken Trust · Podcast</p>
        <p className="mt-2 font-display text-6xl text-on-dark">{tileNum(e)}</p>
      </div>
    </div>
  );
}

function PlatformButton({ e, p }: { e: Episode; p: Exclude<Platform, "here"> }) {
  const cfg = PLATFORMS[p];
  const url = e[cfg.field];
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" style={{ backgroundColor: cfg.color }}
      className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-on-dark transition hover:opacity-90">
      <img src={cfg.icon} alt="" className="h-5 w-5 rounded-sm bg-card/90 p-0.5" /> Open in {cfg.short} →
    </a>
  );
}

function Detail({ e, platform, playing, onPlay }: { e: Episode; platform: Platform; playing: boolean; onPlay: () => void }) {
  return (
    <div>
      <Artwork e={e} />
      <p className={`mt-5 font-display text-lg ${e.is_bonus ? "text-cta" : "text-gold-dark"}`}>
        {e.is_bonus ? "Bonus Episode" : `Episode ${String(e.number ?? "").padStart(2, "0")}`}
      </p>
      <h2 className="mt-1 font-display text-2xl font-semibold leading-snug text-navy sm:text-3xl">{e.title}</h2>
      {e.description && <p className="mt-3 leading-relaxed text-muted-foreground">{e.description}</p>}
      <div className="mt-6 flex flex-wrap gap-3">
        {platform !== "here" ? (
          <PlatformButton e={e} p={platform} />
        ) : !e.libsyn_id ? (
          (["spotify", "apple", "iheart"] as const).map((p) => <PlatformButton key={p} e={e} p={p} />)
        ) : playing ? (
          <iframe title={e.title} src={libsyn(e.libsyn_id)} height={128} width="100%" scrolling="no" allowFullScreen style={{ border: "none", borderRadius: 10 }} />
        ) : (
          <button type="button" onClick={onPlay} className="inline-flex items-center gap-2 rounded-full bg-terracotta px-6 py-3 text-sm font-semibold text-on-dark transition hover:bg-terracotta-hover">
            ▶ Play Episode
          </button>
        )}
      </div>
    </div>
  );
}
