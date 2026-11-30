import { X } from 'lucide-react';
import { forwardRef, useId, useMemo, useState, type KeyboardEvent } from 'react';

import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { PersonAvatar } from '@/frame/bits';

export interface Contact { name: string; email: string }

/** Split "a@x.com, Grace Uw" into the committed part and the token being typed. */
function splitLast(v: string): { head: string; token: string } {
  const i = Math.max(v.lastIndexOf(','), v.lastIndexOf(';'));
  return i < 0 ? { head: '', token: v } : { head: v.slice(0, i + 1), token: v.slice(i + 1) };
}

export function matchContacts(contacts: Contact[], token: string, exclude: string[], max = 6): Contact[] {
  const q = token.trim().toLowerCase();
  if (!q) return [];
  const ex = new Set(exclude.map((e) => e.toLowerCase()));
  const starts = (s: string) => s.toLowerCase().split(/[\s.@_-]+/).some((w) => w.startsWith(q)) || s.toLowerCase().startsWith(q);
  return contacts.filter((c) => !ex.has(c.email.toLowerCase()) && (starts(c.name) || starts(c.email))).slice(0, max);
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  contacts: Contact[];
  placeholder?: string;
  ariaLabel: string;
  id?: string;
}

/** Recipient field: committed addresses become chips, the last token is typed text. Accessible suggestions list (WAI-ARIA combobox). */
export const RecipientInput = forwardRef<HTMLInputElement, Props>(function RecipientInput({ value, onChange, contacts, placeholder, ariaLabel, id: idProp }, ref) {
  const id = useId();
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const { head, token } = splitLast(value);
  const chosen = head.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  const items = useMemo(() => (open ? matchContacts(contacts, token, chosen) : []), [open, contacts, token, chosen.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const join = (list: string[], tail: string) => `${list.length ? `${list.join(', ')}, ` : ''}${tail}`;
  const pick = (c: Contact) => {
    onChange(`${head ? `${head.trimEnd()} ` : ''}${c.email}, `);
    setActive(0);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && token === '' && chosen.length) {
      e.preventDefault();
      onChange(join(chosen.slice(0, -1), ''));
      return;
    }
    if (!items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + items.length) % items.length); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && items[active]) { e.preventDefault(); pick(items[active]!); }
    else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); }
  };

  return (
    <div className="recip relative flex min-w-0 flex-1 flex-wrap items-center gap-1">
      {chosen.map((email, i) => (
        <Badge key={`${email}-${i}`} variant="secondary" className="h-6 pointer-coarse:h-11 max-w-full gap-1 pe-1">
          <span className="truncate">{email}</span>
          <button
            type="button"
            className="inline-flex size-4 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            aria-label={`Remove ${email}`}
            onClick={() => onChange(join(chosen.filter((_, j) => j !== i), token.trimStart()))}
          >
            <X aria-hidden="true" />
          </button>
        </Badge>
      ))}
      <Input
        id={idProp}
        ref={ref}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={items.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={items.length ? `${id}-${active}` : undefined}
        className={cn('h-7 pointer-coarse:h-11 min-w-32 flex-1 rounded-none border-0 bg-transparent px-1 shadow-none focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent')}
        value={head ? token.trimStart() : token}
        placeholder={chosen.length ? undefined : placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => { onChange(`${head ? `${head.trimEnd()} ` : ''}${e.target.value}`); setOpen(true); setActive(0); }}
        onKeyDown={onKey}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onFocus={() => setOpen(true)}
      />
      {items.length > 0 && (
        <ul className="recip-list absolute inset-x-0 top-full z-50 mt-1 max-h-60 overflow-auto rounded-lg border bg-card p-1 text-popover-foreground" role="listbox" id={`${id}-list`} aria-label="Suggestions">
          {items.map((c, i) => (
            <li key={c.email} id={`${id}-${i}`} role="option" aria-selected={i === active}
              className={cn('flex h-10 cursor-default items-center gap-2.5 rounded-md px-2 text-[13px]', i === active && 'bg-panel')}
              onMouseDown={(e) => { e.preventDefault(); pick(c); }} onMouseEnter={() => setActive(i)}>
              <PersonAvatar name={c.name || c.email} email={c.email} size={24} />
              <span className="grid min-w-0"><b className="truncate font-medium">{c.name || c.email}</b>{c.name && <span className="truncate text-xs text-muted-foreground">{c.email}</span>}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
