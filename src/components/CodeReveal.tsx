import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" variant="outline" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1800); } catch { /* clipboard blocked: the value is selectable on screen */ } }}>
      {done ? <Check /> : <Copy />}{done ? 'Copied' : label}
    </Button>
  );
}

export type RevealedCode = { code: string; delivery: string | null; sentTo: string | null };

/** Invite codes are never stored in clear: this is the only time the plain code exists. */
export function CodeReveal({ reveal, onClose, title = 'Invite code created' }: { reveal: RevealedCode | null; onClose: () => void; title?: string }) {
  const mailed = reveal?.sentTo && reveal.delivery === 'sent';
  return (
    <Dialog open={!!reveal} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Copy it now. For security it is stored hashed and will not be shown again.</DialogDescription>
        </DialogHeader>
        {reveal && <>
          <p data-invite-code className="select-all rounded-md border bg-muted px-3 py-3 text-center font-mono text-lg tracking-wider">{reveal.code}</p>
          <p className="text-sm text-muted-foreground">
            One use.{' '}
            {mailed ? `Emailed to ${reveal.sentTo}.` : reveal.sentTo ? `Addressed to ${reveal.sentTo}, but the email was only logged: this environment does not send mail.` : 'Not emailed to anyone.'}
          </p>
        </>}
        <DialogFooter>{reveal && <CopyButton value={reveal.code} label="Copy code" />}<Button onClick={onClose}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
