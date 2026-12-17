import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WORKSHOP_BOOKING_URL } from "@/lib/hbt";

/** Discovery-call booking (GHL booking widget) in a modal. */
export function BookCallDialog({ open, onOpenChange, url = WORKSHOP_BOOKING_URL }: { open: boolean; onOpenChange: (v: boolean) => void; url?: string | null | undefined }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Book a call with our team</DialogTitle>
          <DialogDescription>Pick a time that works for you. It's free.</DialogDescription>
        </DialogHeader>
        {open && <iframe title="Book a call with our team" src={url || WORKSHOP_BOOKING_URL} className="h-[70vh] w-full rounded-lg border" loading="lazy" />}
      </DialogContent>
    </Dialog>
  );
}
