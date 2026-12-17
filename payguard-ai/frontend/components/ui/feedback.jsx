import { AlertCircle, CheckCircle2, Info, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

const styles = {
  error: ['border-red-200 bg-red-50 text-red-900', AlertCircle],
  success: ['border-emerald-200 bg-emerald-50 text-emerald-900', CheckCircle2],
  info: ['border-sky-200 bg-sky-50 text-sky-900', Info],
  warn: ['border-amber-200 bg-amber-50 text-amber-900', Info],
};

export function Notice({ kind = 'info', className, children }) {
  const [cls, Icon] = styles[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={cn('flex gap-2.5 rounded-md border p-3 text-sm', cls, className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export const Spinner = ({ className }) => <Loader2 className={cn('h-4 w-4 animate-spin', className)} aria-label="Loading" />;

export function PageLoading({ label = 'Loading…' }) {
  return (
    <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
      <Spinner /> {label}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="rounded-lg border border-dashed p-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions}
    </div>
  );
}
