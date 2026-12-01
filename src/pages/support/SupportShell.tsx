import { LifeBuoy } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';

/** Support has no Operator API yet. The in-house assistant will be built later and will live in this section; until then the pages say so plainly. */
export function SupportShell({ title, description, what, later }: { title: string; description: string; what: string; later: string }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <div data-state="unavailable" className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-6 py-16 text-center">
        <LifeBuoy className="size-5 text-ink-4" aria-hidden />
        <p className="font-medium">{what} are not available yet</p>
        <p className="max-w-md text-sm text-muted-foreground">{later} Until then, customer questions are handled outside the console, and anything that needs a record goes in an organization&apos;s internal notes.</p>
      </div>
    </>
  );
}
