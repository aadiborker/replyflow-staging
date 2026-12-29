'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  downloadTextFile,
  printTableAsPdf,
  toCsv,
} from '@/lib/reports/export-table';

type Entry = { id: number; name: string; phone: string; registered_at: string };
type Results = {
  flow: { id: string; name: string };
  entries: Entry[];
  total: number;
  pageSize: number;
};

const columns = ['Full name', 'WhatsApp number', 'Registered at (IST)'];
const registrationTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'medium',
  hourCycle: 'h23',
});

function formatRegistrationTime(timestamp: string) {
  return registrationTime.format(new Date(timestamp));
}

function entryCells(entry: Entry) {
  return [entry.name, entry.phone, formatRegistrationTime(entry.registered_at)];
}

function safeCsvCell(value: string) {
  return /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(value) ? `'${value}` : value;
}

export default function RegistrationsPage() {
  const { id } = useParams<{ id: string }>();
  return <FlowRegistrations key={id} id={id} />;
}

function FlowRegistrations({ id }: { id: string }) {
  const endpoint = `/api/flows/${id}/registrations`;
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ q: search, page: String(page) });
    fetch(`${endpoint}?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load registrations.');
        const data: Results = await response.json();
        if (!controller.signal.aborted) setResults(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [endpoint, page, search]);

  async function exportEntries(format: 'csv' | 'pdf') {
    setExporting(true);
    try {
      const params = new URLSearchParams({ q: search, all: '1' });
      const response = await fetch(`${endpoint}?${params}`);
      if (!response.ok) throw new Error('Could not export registrations.');
      const { flow, entries }: Pick<Results, 'flow' | 'entries'> =
        await response.json();
      const rows = entries.map(entryCells);
      const title = `${flow.name} – Registrations`;
      if (format === 'pdf') {
        if (
          !printTableAsPdf(
            title,
            `${rows.length} confirmed entries`,
            columns,
            rows,
            [{ label: 'Flow ID', value: flow.id }]
          )
        ) {
          throw new Error('Could not open the print dialog.');
        }
      } else {
        const stem = flow.name
          .replace(/[^a-z0-9]+/gi, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 80);
        downloadTextFile(
          `${stem || 'flow'}-${flow.id.slice(0, 8)}-registrations.csv`,
          'text/csv;charset=utf-8',
          toCsv(
            ['Flow', 'Flow ID', ...columns],
            rows.map((row) => [flow.name, flow.id, ...row].map(safeCsvCell))
          )
        );
      }
    } catch {
      toast.error('Could not export registrations.');
    } finally {
      setExporting(false);
    }
  }

  function navigate(nextPage: number, nextSearch: string) {
    if (page === nextPage && search === nextSearch) return;
    setLoading(true);
    setFailed(false);
    setPage(nextPage);
    setSearch(nextSearch);
  }

  const total = results?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / (results?.pageSize ?? 50)));

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6">
      <div>
        <Link
          href={`/flows/${id}`}
          className={buttonVariants({ variant: 'link', size: 'sm' })}
        >
          Back to flow
        </Link>
        <h1 className="text-2xl font-semibold">Registrations</h1>
        {results && (
          <p className="text-muted-foreground mt-1 text-sm">
            {results.flow.name}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            navigate(1, input.trim());
          }}
        >
          <Input
            aria-label="Search by name or phone"
            placeholder="Search by name or phone"
            maxLength={120}
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        <div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={!total || failed || loading || exporting}
              onClick={() => void exportEntries('csv')}
            >
              Export CSV
            </Button>
            <Button
              variant="outline"
              disabled={!total || failed || loading || exporting}
              onClick={() => void exportEntries('pdf')}
            >
              Export PDF
            </Button>
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            Choose Save as PDF in the print dialog.
          </p>
        </div>
      </div>
      {loading ? (
        <p role="status">Loading registrations…</p>
      ) : failed ? (
        <p role="alert" className="text-destructive">
          Could not load registrations.
        </p>
      ) : (
        <>
          <p role="status" className="text-muted-foreground text-sm">
            {total.toLocaleString()} {search ? 'matching' : 'confirmed'}{' '}
            {total === 1 ? 'entry' : 'entries'}
          </p>
          {results?.entries.length ? (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted">
                  <tr>
                    {columns.map((column) => (
                      <th scope="col" className="px-4 py-3" key={column}>
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {results.entries.map((entry) => (
                    <tr key={entry.id} className="border-t">
                      <td className="px-4 py-3 break-words">{entry.name}</td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        +{entry.phone}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        <time dateTime={entry.registered_at}>
                          {formatRegistrationTime(entry.registered_at)}
                        </time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              {search ? 'No matching registrations.' : 'No registrations yet.'}
            </p>
          )}
          {(pages > 1 || page > 1) && (
            <nav
              aria-label="Registration pages"
              className="flex items-center gap-3"
            >
              <Button
                variant="outline"
                disabled={page <= 1}
                onClick={() => navigate(page - 1, search)}
              >
                Previous
              </Button>
              <span className="text-sm">
                Page {page} of {pages}
              </span>
              <Button
                variant="outline"
                disabled={page >= pages}
                onClick={() => navigate(page + 1, search)}
              >
                Next
              </Button>
            </nav>
          )}
        </>
      )}
    </main>
  );
}
