import * as React from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useOperator } from '@/lib/auth';
import { whyNot, type Permission } from '@/lib/permissions';
import { cn } from '@/lib/utils';

/** `{ allowed, reason }` for the signed-in role. `reason` is the sentence shown on a disabled control. */
export function useCan(p: Permission): { allowed: boolean; reason: string | null } {
  const { role, permissions } = useOperator();
  return permissions.includes(p) ? { allowed: true, reason: null } : { allowed: false, reason: whyNot(role, p) };
}

/**
 * A button the current role may not use stays visible but inert, and explains why on hover and focus.
 * It uses aria-disabled (not `disabled`) so keyboard users can still reach it and hear the reason.
 */
export function GatedButton({ perm, extraReason, onClick, className, children, ...props }: React.ComponentProps<typeof Button> & { perm: Permission; /** Another reason it is unavailable (e.g. the server lacks the feature), shown when the role is fine. */ extraReason?: string | null }) {
  const { allowed, reason } = useCan(perm);
  const why = !allowed ? reason : extraReason ?? null;
  if (!why) return <Button className={className} onClick={onClick} {...props}>{children}</Button>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button {...props} aria-disabled="true" data-gated="true" className={cn('cursor-not-allowed opacity-50 hover:bg-background', className)} onClick={(e) => e.preventDefault()}>{children}<span className="sr-only"> (unavailable: {why})</span></Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{why}</TooltipContent>
    </Tooltip>
  );
}

export function GatedMenuItem({ perm, extraReason, onSelect, children, ...props }: React.ComponentProps<typeof DropdownMenuItem> & { perm: Permission; extraReason?: string | null }) {
  const { allowed, reason } = useCan(perm);
  const why = !allowed ? reason : extraReason ?? null;
  if (!why) return <DropdownMenuItem onSelect={onSelect} {...props}>{children}</DropdownMenuItem>;
  return (
    <Tooltip>
      <TooltipTrigger asChild><span className="block" data-gated="true"><DropdownMenuItem {...props} disabled onSelect={(e) => e.preventDefault()}>{children}<span className="sr-only"> (unavailable: {why})</span></DropdownMenuItem></span></TooltipTrigger>
      <TooltipContent side="left" className="max-w-xs">{why}</TooltipContent>
    </Tooltip>
  );
}

/** Hides children entirely when the role lacks the permission (use for things that would only be noise). */
export function Can({ perm, children }: { perm: Permission; children: React.ReactNode }) {
  return useCan(perm).allowed ? <>{children}</> : null;
}
