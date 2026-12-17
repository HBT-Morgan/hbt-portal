import { FileText } from 'lucide-react';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { openMendFile } from '@/lib/mend/mend.functions';
import { Button } from '@/components/ui/button';
export type GuideCitation = { sourceId: string; title: string; type?: string; mime?: string|null; openable?: boolean; url?: string|null; locked?: boolean };
export function DocumentSources({ sources }: { sources: GuideCitation[] }) {
  const open = useServerFn(openMendFile);
  const files = [...new Map(sources.filter(s => s.openable && !s.locked).map(s => [s.sourceId, s])).values()].slice(0,3);
  if (!files.length) return null;
  return <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>From:</span>{files.map(s => <Button key={s.sourceId} variant="outline" size="sm" className="h-auto max-w-full whitespace-normal text-left" onClick={async () => {
    const tab = window.open('about:blank', '_blank');
    if(tab) tab.opener = null;
    try { const result = await open({ data: { id:s.sourceId } }); if(tab) tab.location.href=result.url; else toast.error('Allow a new tab to open this file'); } catch { tab?.close(); toast.error('This file is not available'); }
  }}><FileText className="h-4 w-4 shrink-0"/><span className="min-w-0 break-words">{s.title}</span><span className="shrink-0 text-muted-foreground">{s.mime?.includes('pdf')?'PDF':s.mime?.includes('word')?'DOC':'TXT'}</span></Button>)}</div>;
}