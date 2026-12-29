'use client';

import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverTitle,
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import type { Campaign } from '@/lib/reports/broadcasts';

type Props = {
  from: string;
  to: string;
  value: Map<string, string>;
  onSelect: (next: Map<string, string>) => void;
};
type Options = {
  items: Pick<
    Campaign,
    'id' | 'name' | 'launch' | 'template_name' | 'status'
  >[];
  more: boolean;
};

export function BroadcastPicker(props: Props) {
  const [open, setOpen] = useState(false);
  const label =
    props.value.size === 0
      ? 'All broadcasts'
      : props.value.size === 1
        ? [...props.value.values()][0]
        : props.value.size + ' broadcasts selected';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        title={label}
        aria-label={'Select broadcast: ' + label}
        className="bg-background flex h-9 min-w-0 items-center justify-between gap-2 rounded-lg border px-3 text-sm"
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-4 shrink-0" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[var(--available-height)] w-96 max-w-[calc(100vw-2rem)]"
      >
        <PopoverTitle className="sr-only">Choose broadcasts</PopoverTitle>
        {open && <Choices {...props} close={() => setOpen(false)} />}
      </PopoverContent>
    </Popover>
  );
}

function Choices({
  from,
  to,
  value,
  onSelect,
  close,
}: Props & { close: () => void }) {
  const [reviewPage, setReviewPage] = useState(0);
  const start = Math.min(
    reviewPage * 20,
    Math.max(0, Math.floor((value.size - 1) / 20) * 20)
  );
  const [review, setReview] = useState(false);
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<Options | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (review) return;
    const controller = new AbortController();
    async function get() {
      setError('');
      setResult(null);
      try {
        const params = new URLSearchParams({
          options: 'broadcasts',
          from,
          to,
          search,
          offset: String(offset),
        });
        const res = await fetch('/api/reports/broadcasts?' + params, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const data = await res.json();
        if (!res.ok)
          throw new Error(data.error || 'Unable to load broadcasts.');
        if (!controller.signal.aborted) setResult(data);
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error ? e.message : 'Unable to load broadcasts.'
          );
      }
    }
    const timer = setTimeout(get, search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [from, to, search, offset, review]);
  function toggle(items: Options['items'], checked: boolean) {
    const next = new Map(value);
    for (const item of items) {
      if (checked) next.set(item.id, item.name);
      else next.delete(item.id);
    }
    onSelect(next);
  }
  const items = result?.items ?? [];
  const all = items.length > 0 && items.every((item) => value.has(item.id));
  const row =
    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left hover:bg-muted focus-visible:bg-muted aria-pressed:bg-muted';
  return (
    <>
      {value.size > 0 && (
        <button
          type="button"
          className="text-left text-xs underline"
          onClick={() => setReview(!review)}
        >
          {review
            ? 'Back to broadcasts'
            : 'Review selected (' + value.size + ')'}
        </button>
      )}
      {review && value.size > 0 ? (
        <div className="max-h-72 overflow-y-auto">
          {[...value].slice(start, start + 20).map(([id, name]) => (
            <button
              key={id}
              type="button"
              className={row}
              onClick={() => {
                const next = new Map(value);
                next.delete(id);
                onSelect(next);
                if (!next.size) setReview(false);
              }}
            >
              <span className="break-all">{name}</span>
              <span className="text-xs underline">Remove</span>
            </button>
          ))}
          {value.size > 20 && (
            <div className="flex justify-between">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!start}
                onClick={() => setReviewPage(start / 20 - 1)}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={start + 20 >= value.size}
                onClick={() => setReviewPage(start / 20 + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          <input
            aria-label="Search broadcasts"
            placeholder="Search broadcasts"
            className="bg-background h-9 shrink-0 rounded-md border px-3 text-sm"
            value={search}
            onChange={(e) => {
              setResult(null);
              setSearch(e.target.value);
              setOffset(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (result?.items.length === 1) {
                  const item = result.items[0];
                  toggle([item], !value.has(item.id));
                }
              }
            }}
          />
          <div className="flex items-center justify-between text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={all}
                disabled={!items.length}
                onChange={() => toggle(items, !all)}
              />
              Select page
            </label>
            <span aria-live="polite">{value.size} selected</span>
            <button
              type="button"
              className="underline"
              onClick={() => onSelect(new Map())}
            >
              Clear all
            </button>
          </div>
          <div
            className="max-h-72 min-h-0 overflow-y-auto border-t"
            key={offset}
          >
            {!result?.items.length && (
              <p role="status" className="text-muted-foreground p-3 text-sm">
                {error ||
                  (result
                    ? 'No broadcasts found in this date range.'
                    : 'Loading broadcasts...')}
              </p>
            )}
            {result?.items.map((item) => (
              <label
                key={item.id}
                className={row + ' has-checked:bg-muted cursor-pointer'}
              >
                <input
                  type="checkbox"
                  checked={value.has(item.id)}
                  onChange={(e) => toggle([item], e.target.checked)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">
                    {item.name}
                  </span>
                  <span className="text-muted-foreground block text-xs break-words">
                    {item.launch.slice(0, 16).replace('T', ' ')} IST /{' '}
                    {item.template_name} / {item.status}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {(offset > 0 || result?.more) && (
            <div className="flex justify-between border-t pt-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!offset}
                onClick={() => {
                  setResult(null);
                  setOffset(offset - 20);
                }}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!result?.more}
                onClick={() => {
                  setResult(null);
                  setOffset(offset + 20);
                }}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
      <Button type="button" size="sm" onClick={close}>
        Done
      </Button>
    </>
  );
}
