import type { ReactNode } from 'react';

export function Card({ title, aside, children, className = '' }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-card ${className}`}>
      {title && (
        <header className="flex items-center justify-between gap-3 px-5 pt-4">
          <h2 className="text-sm font-semibold">{title}</h2>
          {aside}
        </header>
      )}
      <div className="p-5 pt-3">{children}</div>
    </section>
  );
}

export function LiveDot({ live = true, label }: { live?: boolean; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`inline-block size-2 rounded-full ${live ? 'live-dot bg-lime-deep' : 'bg-line'}`} />
      {label && <span>{label}</span>}
    </span>
  );
}

export function StatePill({ state }: { state: 'live' | 'ended' | 'upcoming' }) {
  const styles = { live: 'bg-lime text-ink', ended: 'bg-ink/8 text-muted', upcoming: 'bg-ink/8 text-muted' }[state];
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles}`}>{state === 'live' ? <LiveDot label="Live" /> : state === 'ended' ? 'Ended' : 'Upcoming'}</span>;
}

export function Button({ variant = 'primary', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) {
  const styles = {
    primary: 'bg-ink text-white hover:bg-black',
    secondary: 'border border-line bg-white hover:border-ink/40',
    ghost: 'text-muted hover:bg-black/5 hover:text-ink',
    danger: 'border border-bad/30 bg-white text-bad hover:bg-bad/5',
  }[variant];
  return <button {...props} className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${props.className ?? ''}`} />;
}
