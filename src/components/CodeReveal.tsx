import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/format';
import type { CreatedInviteCode } from '@/lib/api/types';

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" variant="outline" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1800); } catch { /* clipboard blocked: the value is selectable on screen */ } }}>
      {done ? <Check /> : <Copy />}{done ? 'Copied' : label}
    </Button>
  );
}

/** Invite codes are stored hashed: this is the only time the plain code exists. */
export function CodeReveal({ code, onClose }: { code: CreatedInviteCode | null; onClose: () => void }) {
  return (
    <Dialog open={!!code} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite code created</DialogTitle>
          <DialogDescription>Copy it now. For security it is stored hashed and will not be shown again.</DialogDescription>
        </DialogHeader>
        {code && <>
          <p data-invite-code className="select-all rounded-md border bg-muted px-3 py-3 text-center font-mono text-lg tracking-wider">{code.code}</p>
          <p className="text-sm text-muted-foreground">{code.expires_at ? `Expires ${formatDate(code.expires_at)}.` : 'Does not expire.'} One use.</p>
        </>}
        <DialogFooter>{code && <CopyButton value={code.code} label="Copy code" />}<Button onClick={onClose}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
