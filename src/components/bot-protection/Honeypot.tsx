'use client';
import { HONEYPOT_FIELD } from '@/lib/bot-protection/honeypot';

/**
 * A text field people never see: moved off-screen (not display:none, which bots skip), out of the tab
 * order and hidden from screen readers. Anything typed into it means a bot (src/lib/bot-protection/honeypot.ts).
 */
export default function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', top: 'auto', width: '1px', height: '1px', overflow: 'hidden' }}>
      <label>
        Company website
        <input type="text" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}
