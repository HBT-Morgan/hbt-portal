import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { workshopSnippets } from '@/lib/workshop-website/dates';
export function WorkshopWebsiteEmbed({ slug }: { slug: string }) {
  return <section className="space-y-4 border-t pt-6"><h2 className="font-display text-xl">Website embed</h2><p className="text-sm text-muted-foreground">New website visits pick up saved dates within 5 minutes. Open pages reuse their first response.</p>{workshopSnippets(slug).map(s => <div key={s.name} className="space-y-2"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{s.name}</h3><Button variant="outline" size="sm" aria-label={`Copy ${s.name}`} onClick={() => void navigator.clipboard.writeText(s.code).then(() => toast.success('Copied')).catch(() => toast.error('Could not copy'))}><Copy className="h-4 w-4" /> Copy</Button></div><p className="text-xs text-muted-foreground">{s.description}</p><pre className="whitespace-pre-wrap break-all rounded-md border bg-muted p-3 text-xs">{s.code}</pre></div>)}</section>;
}
