export function chunks(text: string) {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const size = 800, overlap = 120, out: string[] = [];
  for (let i = 0; i < words.length; i += size - overlap) { out.push(words.slice(i, i + size).join(" ")); if (i + size >= words.length) break; }
  return out;
}

export async function indexSource(admin: any, orgId: string, sourceId: string, content: string) {
  try {
    const rows = chunks(content);
    const { embedTexts } = await import("@/lib/mend/gateway.server");
    const vectors: number[][] = [];
    for (let i = 0; i < rows.length; i += 100) vectors.push(...await embedTexts(rows.slice(i, i + 100)));
    await admin.from("mend_chunks").delete().eq("source_id", sourceId);
    const { error } = await admin.from("mend_chunks").insert(rows.map((text, i) => ({ org_id: orgId, source_id: sourceId, chunk_index: i, content: text, embedding: JSON.stringify(vectors[i]), token_count: Math.ceil(text.length / 4) })));
    if (error) throw error;
    await admin.from("mend_sources").update({ status: "indexed", error: null, chunk_count: rows.length, updated_at: new Date().toISOString() }).eq("id", sourceId);
  } catch (error) {
    await admin.from("mend_sources").update({ status: "failed", error: error instanceof Error ? error.message.slice(0, 500) : "Indexing failed", updated_at: new Date().toISOString() }).eq("id", sourceId);
    throw error;
  }
}