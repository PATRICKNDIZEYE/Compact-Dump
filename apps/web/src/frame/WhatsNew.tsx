// What's new: the dated changelog from changelog.ts.
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Eyebrow } from "@/frame/bits"
import { CHANGELOG } from "@/frame/changelog"

const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" })

export function WhatsNew({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80dvh] max-w-[520px] flex-col gap-0 rounded-lg p-0 sm:max-w-[520px]">
        <div className="border-b px-6 py-4">
          <DialogTitle className="text-[15px] font-semibold">What’s new in Compact</DialogTitle>
          <DialogDescription className="sr-only">Recent changes, newest first</DialogDescription>
        </div>
        <div tabIndex={0} aria-label="Changelog" className="min-h-0 flex-1 overflow-y-auto px-6 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          {CHANGELOG.map((e) => (
            <section key={e.date + e.title} className="mb-6 last:mb-0" aria-label={e.title}>
              <Eyebrow>{day(e.date)}</Eyebrow>
              <h3 className="mt-1 mb-2 text-[14px] font-medium tracking-[-0.02em]">{e.title}</h3>
              <ul className="flex list-disc flex-col gap-1.5 ps-4 text-[13px] text-ink-2">{e.items.map((i) => <li key={i}>{i}</li>)}</ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
