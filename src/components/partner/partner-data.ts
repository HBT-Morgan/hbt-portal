import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { logEvent } from "@/lib/security.functions";

export type PartnerSession = {
  id: string; starts_at: string; ends_at: string; status: string; session_type: string | null;
  client_name: string | null; client_email: string | null; join_url: string | null; is_test: boolean; paid: boolean; therapist_amount_cents: number | null;
};

export const STATUS_LABEL: Record<string, string> = { booked: "Booked", confirmed: "Confirmed", completed: "Completed", no_show: "No-show", cancelled: "Cancelled" };

/** Partner's own sessions via a minimum-necessary RPC. Logs the list view once per range. */
export function usePartnerSessions(from: Date, to: Date, view: string) {
  const log = useServerFn(logEvent);
  const key = `${from.toISOString().slice(0, 10)}:${to.toISOString().slice(0, 10)}`;
  useEffect(() => { log({ data: { action: "view.session_list", recordType: view } }).catch(() => undefined); }, [key, view, log]);
  return useQuery({
    queryKey: ["partner-sessions", key],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("partner_sessions", { _from: from.toISOString(), _to: to.toISOString() });
      if (error) throw error;
      return (data ?? []) as PartnerSession[];
    },
    refetchInterval: 60_000,
  });
}
