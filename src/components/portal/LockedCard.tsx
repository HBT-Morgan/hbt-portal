import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISCOVERY_CALL_URL } from "@/lib/hbt";

/** Shared card for unlocked/locked items. Locked items stay visible with a "Get access" link. */
export function ItemCard({
  title, description, image, locked, priceText, purchaseUrl, action, eyebrow, badge,
}: {
  badge?: ReactNode;
  title: string;
  description?: string | null | undefined;
  image?: ReactNode;
  locked: boolean;
  priceText?: string | null | undefined;
  purchaseUrl?: string | null | undefined;
  action?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border bg-card">
      {image && (
        <div className="relative">
          <div className={locked ? "opacity-70 grayscale-[40%]" : ""}>{image}</div>
          {locked && (
            <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-background/90 px-2.5 py-1 text-xs font-semibold">
              <Lock className="h-3 w-3" /> Locked
            </span>
          )}
        </div>
      )}
      <div className="flex flex-1 flex-col p-5">
        {eyebrow && <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-dark">{eyebrow}</p>}
        <h3 className="mt-1 flex items-center gap-2 text-lg font-semibold">
          {!image && locked && <Lock className="h-4 w-4 shrink-0 text-muted-foreground" />}
          {title}
          {badge}
        </h3>
        {description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{description}</p>}
        <div className="mt-auto pt-5">
          {locked ? (
            <>
              {priceText && <p className="mb-2 text-sm font-semibold">{priceText}</p>}
              {purchaseUrl ? (
                <Button asChild className="w-full bg-cta text-on-dark hover:bg-cta-hover">
                  <a href={purchaseUrl} target="_blank" rel="noopener noreferrer">Get access</a>
                </Button>
              ) : (
                <Button asChild variant="outline" className="w-full">
                  <a href={DISCOVERY_CALL_URL} target="_blank" rel="noopener noreferrer">Book a discovery call</a>
                </Button>
              )}
            </>
          ) : (
            action
          )}
        </div>
      </div>
    </div>
  );
}

export function Cover({ url, label }: { url?: string | null; label: string }) {
  return url ? (
    <img src={url} alt="" className="aspect-video w-full object-cover" />
  ) : (
    <div className="flex aspect-video w-full items-center justify-center bg-gradient-to-br from-navy-from to-navy-to p-4 text-center font-display text-lg text-on-dark">{label}</div>
  );
}
