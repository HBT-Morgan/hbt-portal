import { createContext, useContext } from "react";

export type PartnerCtx = { therapistId: string; name: string; timezone: string; userId: string; email: string; isAdmin: boolean; isMember: boolean };
export const PartnerContext = createContext<PartnerCtx | null>(null);
export function usePartner() { const c = useContext(PartnerContext); if (!c) throw new Error("usePartner outside partner layout"); return c; }
