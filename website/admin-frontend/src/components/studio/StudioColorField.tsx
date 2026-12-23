import { useState } from 'react';

type Props = { label: string; value: string; onChange: (hex: string) => void; compact?: boolean };

export function StudioColorField({ label, value, onChange, compact }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const hex = value.toUpperCase();
  function edit(raw: string) {
    const code = raw.trim().replace(/^#/, '').toUpperCase();
    if (/^[0-9A-F]{6}$/.test(code)) {
      setDraft(null);
      if ('#' + code !== hex) onChange('#' + code);
    } else {
      setDraft(raw);
    }
  }

  return <div className={compact ? 'w-28' : 'min-w-0 space-y-1 text-[11px] font-medium text-muted-foreground'}>
    {!compact && <span>{label}</span>}
    <div className="flex items-center gap-1.5 rounded-md border bg-background p-1 focus-within:ring-1 focus-within:ring-primary">
      <input type="color" aria-label={label + ' picker'} value={hex}
        className="h-6 w-7 shrink-0 cursor-pointer rounded bg-transparent p-0"
        onChange={event => edit(event.target.value)} />
      <input type="text" aria-label={label + ' HEX'} aria-invalid={draft !== null}
        className="min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground outline-none"
        spellCheck={false} autoComplete="off" placeholder="#RRGGBB"
        value={draft ?? hex} onFocus={event => event.target.select()}
        onChange={event => edit(event.target.value)} onBlur={() => setDraft(null)}
        onKeyDown={event => {
          if (event.key === 'Escape' || event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }} />
    </div>
    {draft !== null && <span className="block text-[10px] text-destructive">Use 6 digits, e.g. #173A77</span>}
  </div>;
}
