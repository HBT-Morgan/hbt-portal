const BASE_URL = "https://ai.gateway.lovable.dev/v1";
const RUN_ID_HEADER = "X-Lovable-AIG-Run-ID";

export function createLovableAiGatewayRunIdFetch(initialRunId?: string) {
  let runId = initialRunId?.trim() || undefined;
  return {
    getRunId: () => runId,
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (runId && !headers.has(RUN_ID_HEADER)) headers.set(RUN_ID_HEADER, runId);
      const response = await fetch(input, { ...init, headers });
      runId ??= response.headers.get(RUN_ID_HEADER)?.trim() || undefined;
      return response;
    },
  };
}

export async function embedTexts(input: string[], fetcher: typeof fetch = fetch): Promise<number[][]> {
  const key = process.env['LOVABLE_API_KEY'];
  if (!key) throw new Error("Healing Guide AI is not configured");
  const response = await fetcher(`${BASE_URL}/embeddings`, {
    method: "POST",
    headers: { "content-type": "application/json", Authorization: `Bearer ${key}`, "Lovable-API-Key": key, "X-Lovable-AIG-SDK": "fetch" },
    body: JSON.stringify({ model: "google/gemini-embedding-2", input }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { message?: string; error?: { message?: string } };
    throw new Error(body.message ?? body.error?.message ?? `Embedding failed (${response.status})`);
  }
  const body = await response.json() as { data: { embedding: number[]; index: number }[] };
  return body.data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
}

export const LOVABLE_AI_BASE_URL = BASE_URL;