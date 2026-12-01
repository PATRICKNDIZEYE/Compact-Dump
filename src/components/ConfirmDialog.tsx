import { useEffect, useId, useState } from 'react';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/Feedback';
import { ApiError } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/hooks';

export type ConfirmSpec = {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** Destructive actions: the operator must type this exact text (e.g. the workspace name). */
  typedConfirmation?: string;
  /** Ask for a free-text reason (sent to onConfirm and kept in the audit log). */
  reason?: { label: string; required?: boolean; placeholder?: string };
  /** Extra fields rendered above the buttons (e.g. a number of days). */
  children?: React.ReactNode;
  canSubmit?: boolean;
  onConfirm: (input: { reason: string }) => Promise<unknown>;
};

/** One confirmation pattern for every operator action: real pending state, server errors shown in place, closes only on success. */
export function ConfirmDialog({ open, onOpenChange, spec }: { open: boolean; onOpenChange: (o: boolean) => void; spec: ConfirmSpec }) {
  const [typed, setTyped] = useState(''); const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false); const [error, setError] = useState<string | null>(null);
  const tid = useId(), rid = useId();
  useEffect(() => { if (open) { setTyped(''); setReason(''); setError(null); setPending(false); } }, [open]);

  const typedOk = !spec.typedConfirmation || typed === spec.typedConfirmation;
  const reasonOk = !spec.reason?.required || reason.trim().length > 0;
  const ready = typedOk && reasonOk && spec.canSubmit !== false && !pending;

  async function run() {
    setPending(true); setError(null);
    try { await spec.onConfirm({ reason: reason.trim() }); onOpenChange(false); }
    catch (e) { setError(e instanceof ApiError || e instanceof Error ? errorMessage(e) : 'Something went wrong.'); setPending(false); }
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!pending) onOpenChange(o); }}>
      <AlertDialogContent className="sm:max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); if (ready) void run(); }} className="contents">
          <AlertDialogHeader>
            <AlertDialogTitle>{spec.title}</AlertDialogTitle>
            <AlertDialogDescription asChild><div>{spec.description}</div></AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-3">
            {spec.children}
            {spec.reason && (
              <div className="grid gap-1.5">
                <Label htmlFor={rid}>{spec.reason.label}{spec.reason.required ? '' : ' (optional)'}</Label>
                <Textarea id={rid} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={spec.reason.placeholder} rows={3} disabled={pending} />
              </div>
            )}
            {spec.typedConfirmation && (
              <div className="grid gap-1.5">
                <Label htmlFor={tid}>Type <span className="rounded bg-secondary px-1 py-0.5 font-mono text-xs">{spec.typedConfirmation}</span> to confirm</Label>
                <Input id={tid} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} disabled={pending} />
              </div>
            )}
            {error && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{error}</p>}
          </div>
          <AlertDialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Cancel</Button>
            <Button type="submit" variant={spec.destructive ? 'destructive' : 'default'} disabled={!ready} aria-busy={pending}>
              {pending && <Spinner />}{pending ? 'Working…' : spec.confirmLabel}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
