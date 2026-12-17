import { cn } from '@/lib/utils';

const base =
  'flex w-full rounded-md border bg-card px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';

export const Input = ({ className, ...p }) => <input className={cn(base, 'h-10', className)} {...p} />;
export const Textarea = ({ className, ...p }) => <textarea className={cn(base, 'min-h-[88px]', className)} {...p} />;
export const Select = ({ className, ...p }) => <select className={cn(base, 'h-10', className)} {...p} />;
export const Label = ({ className, ...p }) => <label className={cn('mb-1.5 block text-sm font-medium', className)} {...p} />;
