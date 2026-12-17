'use client';
import { useState } from 'react';
import { Download } from 'lucide-react';
import { downloadCsv } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/feedback';

export function ExportButton({ path, filename, label = 'Export CSV', onError }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try { await downloadCsv(path, filename); } catch (e) { onError?.(e.message); } finally { setBusy(false); }
      }}
    >
      {busy ? <Spinner /> : <Download className="h-4 w-4" aria-hidden />} {label}
    </Button>
  );
}
