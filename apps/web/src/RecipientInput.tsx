import { forwardRef, useId, useMemo, useState, type KeyboardEvent } from 'react';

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
}

/** Recipient field with an accessible suggestions list (WAI-ARIA combobox pattern). */
export const RecipientInput = forwardRef<HTMLInputElement, Props>(function RecipientInput({ value, onChange, contacts, placeholder, ariaLabel }, ref) {
  const id = useId();
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const { head, token } = splitLast(value);
  const chosen = head.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  const items = useMemo(() => (open ? matchContacts(contacts, token, chosen) : []), [open, contacts, token, chosen.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (c: Contact) => {
    onChange(`${head ? `${head.trimEnd()} ` : ''}${c.email}, `);
    setActive(0);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + items.length) % items.length); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && items[active]) { e.preventDefault(); pick(items[active]!); }
    else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); }
  };

  return (
    <div className="recip">
      <input
        ref={ref}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={items.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={items.length ? `${id}-${active}` : undefined}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={onKey}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onFocus={() => setOpen(true)}
      />
      {items.length > 0 && (
        <ul className="recip-list" role="listbox" id={`${id}-list`} aria-label="Suggestions">
          {items.map((c, i) => (
            <li key={c.email} id={`${id}-${i}`} role="option" aria-selected={i === active} className={i === active ? 'on' : ''}
              onMouseDown={(e) => { e.preventDefault(); pick(c); }} onMouseEnter={() => setActive(i)}>
              <b>{c.name || c.email}</b>{c.name && <span>{c.email}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
