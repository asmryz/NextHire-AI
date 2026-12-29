// frontend/src/components/ui/SearchSelect.jsx
// A dropdown with a search box, for long lists (cities, universities).
// Only a value from the list can be chosen, so there are no spelling mistakes.
//   <SearchSelect label="City" options={CITIES} value={city} onChange={setCity} error={...} />
import { useEffect, useId, useMemo, useRef, useState } from 'react';

export default function SearchSelect({
  label, value = '', onChange, options = [], placeholder = 'Type to search', error, hint,
  required, disabled, className = '',
}) {
  const id = useId();
  const box = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
  }, [options, query]);

  // Close when clicking outside
  useEffect(() => {
    const onDoc = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const choose = (o) => {
    onChange?.(o);
    setQuery('');
    setOpen(false);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, matches.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && open && matches[active]) { e.preventDefault(); choose(matches[active]); }
    else if (e.key === 'Escape') setOpen(false);
  };

  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div ref={box} className={`flex flex-col gap-1.5 ${className}`}>
      {label && (
        <label htmlFor={id} className="text-[length:var(--label-size,13px)] font-medium text-brown">
          {label}
          {required && <span className="text-danger"> *</span>}
        </label>
      )}
      <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        disabled={disabled}
        placeholder={value || placeholder}
        value={open ? query : value}
        onFocus={() => { setOpen(true); setQuery(''); setActive(0); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={onKeyDown}
        className={`h-[var(--field-h,2.75rem)] w-full rounded-[10px] border bg-white px-3 pr-9 text-sm text-brown placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-amber disabled:bg-paper disabled:text-muted ${
          error ? 'border-[1.5px] border-danger' : 'border-line-strong'
        } ${open && value ? 'placeholder:text-brown' : ''}`}
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">▾</span>
      {open && !disabled && (
        <ul id={`${id}-list`} role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-[10px] border border-line-strong bg-white py-1 text-sm shadow-lg">
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-muted">No match. Try another spelling.</li>
          ) : matches.map((o, i) => (
            <li
              key={o}
              role="option"
              aria-selected={o === value}
              onMouseDown={(e) => { e.preventDefault(); choose(o); }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 ${i === active ? 'bg-cream-soft' : ''} ${o === value ? 'font-semibold' : ''}`}
            >
              {o}
            </li>
          ))}
        </ul>
      )}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-[length:var(--label-size,13px)] text-danger">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[length:var(--label-size,13px)] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}
