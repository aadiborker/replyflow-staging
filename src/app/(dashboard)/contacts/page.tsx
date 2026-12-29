'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { fetchContactsPage } from '@/lib/contacts/list-page';
import type { Contact, Tag, ContactTag } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Search,
  Plus,
  Upload,
  Download,
  MoreHorizontal,
  Pencil,
  Trash2,
  Loader2,
  Users,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Filter,
  X,
} from 'lucide-react';
import { ContactForm } from '@/components/contacts/contact-form';
import { ContactDetailView } from '@/components/contacts/contact-detail-view';
import { ImportModal } from '@/components/contacts/import-modal';
import { CustomFieldsManager } from '@/components/contacts/custom-fields-manager';
import {
  ContactAddedBy,
} from '@/components/contacts/contact-added-by';
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { downloadBlob, downloadTextFile, printTableAsPdf, toCsv, toXlsxBlob } from '@/lib/reports/export-table';

const PAGE_SIZE = 25;
const EXPORT_FIELDS = ['name', 'phone', 'email', 'company', 'tags', 'createdAt'] as const;
type ExportField = (typeof EXPORT_FIELDS)[number];
type ExportFormat = 'csv' | 'xlsx' | 'pdf';
type ExportPreview = {
  format: ExportFormat;
  headers: string[];
  rows: (string | string[])[][];
};
const EXPORT_PREVIEW_LIMIT = 5;

interface ContactWithTags extends Contact {
  tags?: Tag[];
}

export default function ContactsPage() {
  const t = useTranslations('Contacts.page');
  const tAddedBy = useTranslations('Contacts.addedBy');
  const supabase = createClient();
  const canEdit = useCan('send-messages');
  const canEditSettings = useCan('edit-settings');

  const [contacts, setContacts] = useState<ContactWithTags[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  // Tag filter — contacts shown must have ANY of these tags (OR).
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  /** Admin-only: user_id → display name for the Added by column. */
  const [creatorNames, setCreatorNames] = useState<Record<string, string>>({});

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [editContactTags, setEditContactTags] = useState<ContactTag[]>([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailContactId, setDetailContactId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [customFieldsOpen, setCustomFieldsOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Bulk selection — page checkboxes, plus optional “select all matching”
  // which loads every id for the current search/tag filters.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [selectingAllMatching, setSelectingAllMatching] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('csv');
  const [exportTagIds, setExportTagIds] = useState<string[]>([]);
  const [exportPreview, setExportPreview] = useState<ExportPreview | null>(null);
  const [exportFields, setExportFields] = useState<ExportField[]>(['name', 'phone', 'email']);

  // All tags for display
  const [tagsMap, setTagsMap] = useState<Record<string, Tag>>({});

  // Guards against out-of-order fetch responses: each fetchContacts run
  // claims a sequence number and only the latest is allowed to commit its
  // results. Without this, rapidly toggling tag filters could let a slower
  // earlier request resolve last and render stale rows.
  const fetchSeq = useRef(0);

  const fetchTags = useCallback(async () => {
    const { data } = await supabase
      .from('tags')
      .select('id, user_id, name, color, created_at');
    if (data) {
      const map: Record<string, Tag> = {};
      data.forEach((t) => (map[t.id] = t));
      setTagsMap(map);
      // Drop any filter selections whose tag no longer exists (e.g. a tag
      // deleted elsewhere) so it can't linger invisibly in the query.
      setSelectedTagIds((prev) => {
        const pruned = prev.filter((id) => map[id]);
        return pruned.length === prev.length ? prev : pruned;
      });
    }
  }, [supabase]);

  const fetchContacts = useCallback(async () => {
    const seq = ++fetchSeq.current;
    setLoading(true);
    // The visible rows are about to change — drop any selection that
    // referred to the old page/search results so the bulk bar can't
    // act on rows the user can no longer see.
    setSelected(new Set());

    const from = page * PAGE_SIZE;
    const term = search.trim();

    let contactRows: Contact[];
    let count: number;

    try {
      const result = await fetchContactsPage(supabase, {
        search: term || null,
        tagIds: selectedTagIds,
        limit: PAGE_SIZE,
        offset: from,
      });
      if (seq !== fetchSeq.current) return;
      contactRows = result.contacts;
      count = result.totalCount;
    } catch (err) {
      if (seq !== fetchSeq.current) return;
      console.error('contacts list', err);
      toast.error(
        err instanceof Error ? err.message : t('toastFailedLoad'),
      );
      setLoading(false);
      return;
    }

    setTotalCount(count);

    if (contactRows.length === 0) {
      setContacts([]);
      setLoading(false);
      return;
    }

    // Fetch tags for these contacts
    const contactIds = contactRows.map((c) => c.id);
    const { data: contactTags } = await supabase
      .from('contact_tags')
      .select('contact_id, tag_id')
      .in('contact_id', contactIds);
    if (seq !== fetchSeq.current) return; // superseded by a newer fetch

    const tagsByContact: Record<string, string[]> = {};
    contactTags?.forEach((ct) => {
      if (!tagsByContact[ct.contact_id]) tagsByContact[ct.contact_id] = [];
      tagsByContact[ct.contact_id].push(ct.tag_id);
    });

    const enriched: ContactWithTags[] = contactRows.map((c) => ({
      ...c,
      tags: (tagsByContact[c.id] ?? [])
        .map((tid) => tagsMap[tid])
        .filter(Boolean),
    }));

    setContacts(enriched);

    // Admin+: resolve who added each contact (batch profile lookup).
    if (canEditSettings) {
      const userIds = [...new Set(enriched.map((c) => c.user_id).filter(Boolean))];
      if (userIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('user_id, full_name, email')
          .in('user_id', userIds);
        if (seq !== fetchSeq.current) return;
        const map: Record<string, string> = {};
        for (const p of profiles ?? []) {
          map[p.user_id] = p.full_name?.trim() || p.email || tAddedBy('unknown');
        }
        setCreatorNames(map);
      } else {
        setCreatorNames({});
      }
    } else {
      setCreatorNames({});
    }

    setLoading(false);
  }, [supabase, page, search, selectedTagIds, tagsMap, t, canEditSettings, tAddedBy]);

  // Load-once-on-mount-ish data fetches. Each setter inside runs
  // inside an async promise completion (Supabase await), not
  // synchronously in the effect body, so the cascade the lint rule
  // warns about doesn't apply here.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchTags();
  }, [fetchTags]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContacts();
  }, [fetchContacts]);

  function openAddForm() {
    setEditContact(null);
    setEditContactTags([]);
    setFormOpen(true);
  }

  async function openEditForm(contact: Contact) {
    const { data } = await supabase
      .from('contact_tags')
      .select('*')
      .eq('contact_id', contact.id);
    setEditContact(contact);
    setEditContactTags(data ?? []);
    setFormOpen(true);
  }

  function openDetail(contactId: string) {
    setDetailContactId(contactId);
    setDetailOpen(true);
  }

  function confirmDelete(contact: Contact) {
    setDeleteTarget(contact);
    setDeleteConfirmOpen(true);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);

    const { error } = await supabase
      .from('contacts')
      .delete()
      .eq('id', deleteTarget.id);

    if (error) {
      toast.error(t('toastFailedDelete'));
    } else {
      toast.success(t('toastDeleted'));
      fetchContacts();
    }

    setDeleting(false);
    setDeleteConfirmOpen(false);
    setDeleteTarget(null);
  }

  const allOnPageSelected =
    contacts.length > 0 && contacts.every((c) => selected.has(c.id));
  const someOnPageSelected = contacts.some((c) => selected.has(c.id));

  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        contacts.forEach((c) => next.delete(c.id));
      } else {
        contacts.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function fetchTaggedContacts(tagIds: string[]): Promise<Contact[]> {
    const matches: Contact[] = [];
    const pageSize = 500;
    let offset = 0;
    for (;;) {
      const { data, error } = await supabase.rpc('filter_contacts_by_all_tags', {
        p_tag_ids: tagIds,
        p_search: search.trim() || null,
        p_limit: pageSize,
        p_offset: offset,
      });
      if (error) throw error;
      const rows = (data ?? []) as { contact: Contact; total_count: number }[];
      if (!rows.length) break;
      matches.push(...rows.map((row) => row.contact));
      if (matches.length >= Number(rows[0].total_count)) break;
      offset += rows.length;
    }
    return matches;
  }

  async function fetchContactsForExport(): Promise<Contact[]> {
    if (exportTagIds.length) return fetchTaggedContacts(exportTagIds);
    const matches: Contact[] = [];
    const term = search.trim();
    let offset = 0;
    const pageSize = 500;
    for (;;) {
      const result = await fetchContactsPage(supabase, {
        search: term || null,
        limit: pageSize,
        offset,
      });
      if (!result.contacts.length) return matches;
      matches.push(...result.contacts);
      if (matches.length >= result.totalCount || result.contacts.length < pageSize) {
        return matches;
      }
      offset += result.contacts.length;
    }
  }

  async function prepareExport(format: ExportFormat) {
    if (exporting || !exportFields.length) return;
    setExporting(true);
    try {
      const matches = await fetchContactsForExport();
      if (!matches.length) {
        toast.info(t('noContactsMatch'));
        return;
      }
      const tagsByContact = new Map<string, string[]>();
      if (exportFields.includes('tags')) {
        for (let index = 0; index < matches.length; index += 100) {
          const ids = matches.slice(index, index + 100).map(({ id }) => id);
          let offset = 0;
          for (;;) {
            const { data, error } = await supabase.from('contact_tags')
              .select('contact_id, tag_id').in('contact_id', ids)
              .order('contact_id').order('tag_id').range(offset, offset + 499);
            if (error) throw error;
            if (!data.length) break;
            for (const { contact_id, tag_id } of data) {
              const tag = tagsMap[tag_id];
              if (tag) {
                const names = tagsByContact.get(contact_id) ?? [];
                names.push(tag.name);
                tagsByContact.set(contact_id, names);
              }
            }
            offset += data.length;
          }
        }
      }
      const fields = EXPORT_FIELDS.filter((field) => exportFields.includes(field));
      const headers = fields.map((field) => t(`tableColumns.${field}`));
      const rows = matches.map((contact) => fields.map((field) => {
        if (field === 'tags') return tagsByContact.get(contact.id) ?? [];
        if (field === 'createdAt') return contact.created_at;
        return contact[field] ?? '';
      }));
      setExportPreview({ format, headers, rows });
    } catch {
      toast.error(t('exportContactsError'));
    } finally {
      setExporting(false);
    }
  }

  function exportContacts() {
    if (!exportPreview) return;
    const { format, headers } = exportPreview;
    const rows = exportPreview.rows.map((row) =>
      row.map((cell) => typeof cell === 'string' ? cell : cell.join(', ')),
    );
    try {
      if (format === 'csv') {
        const safeRows = rows.map((row) => row.map((value) =>
          /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(value) ? `'${value}` : value,
        ));
        downloadTextFile('contacts.csv', 'text/csv;charset=utf-8', toCsv(headers, safeRows));
      } else if (format === 'xlsx') {
        downloadBlob('contacts.xlsx', toXlsxBlob(t('title'), headers, rows));
      } else if (!printTableAsPdf(t('title'), '', headers, rows)) {
        throw new Error('Print preview unavailable');
      }
      setExportOpen(false);
      setExportPreview(null);
    } catch {
      toast.error(t('exportContactsError'));
    }
  }

  /** All contact ids matching the current search + tag filters (paginated). */
  async function fetchAllMatchingIds(): Promise<string[]> {
    const term = search.trim();
    const ids: string[] = [];
    const pageSize = 500;

    if (selectedTagIds.length > 0) {
      return (await fetchTaggedContacts(selectedTagIds)).map((contact) => contact.id);
    }

    let offset = 0;
    for (;;) {
      const result = await fetchContactsPage(supabase, {
        search: term || null,
        limit: pageSize,
        offset,
      });
      if (!result.contacts.length) break;
      ids.push(...result.contacts.map((c) => c.id));
      if (
        ids.length >= result.totalCount ||
        result.contacts.length < pageSize
      ) {
        break;
      }
      offset += result.contacts.length;
    }
    return ids;
  }

  async function handleSelectAllMatching() {
    setSelectingAllMatching(true);
    try {
      const ids = await fetchAllMatchingIds();
      if (ids.length > 5000) {
        toast.warning(t('selectAllLargeWarning', { count: ids.length }));
      }
      setSelected(new Set(ids));
    } catch (err) {
      console.error('[ContactsPage] select all matching:', err);
      toast.error(t('toastFailedLoad'));
    } finally {
      setSelectingAllMatching(false);
    }
  }

  async function handleBulkDelete() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setDeleting(true);

    // PostgREST `.in()` payloads can get large — delete in chunks.
    const chunkSize = 100;
    let deleted = 0;
    let failed = false;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const { error } = await supabase.from('contacts').delete().in('id', chunk);
      if (error) {
        failed = true;
        break;
      }
      deleted += chunk.length;
    }

    if (failed && deleted === 0) {
      toast.error(t('toastBulkFailedDelete'));
    } else if (failed) {
      toast.error(t('toastBulkPartialDelete', { count: deleted }));
      setSelected(new Set());
      fetchContacts();
    } else {
      toast.success(t('toastBulkDeleted', { count: deleted }));
      setSelected(new Set());
      fetchContacts();
    }

    setDeleting(false);
    setBulkDeleteOpen(false);
  }

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const hasNext = page < totalPages - 1;
  const hasPrev = page > 0;

  // Tag filter helpers. Every change resets to page 0 — the result set
  // shrinks/grows so page N may no longer be valid (mirrors the search box).
  const allTags = Object.values(tagsMap).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const hasActiveFilters = search.trim().length > 0 || selectedTagIds.length > 0;

  function toggleTagFilter(tagId: string) {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId]
    );
    setPage(0);
  }

  function clearTagFilters() {
    setSelectedTagIds([]);
    setPage(0);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {totalCount > 0 ? t('subtitle', { count: totalCount }) : t('subtitleZero')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEditSettings && (
            <Button
              variant="outline"
              onClick={() => setCustomFieldsOpen(true)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              <SlidersHorizontal className="size-4" />
              {t('customFieldsBtn')}
            </Button>
          )}
          <GatedButton
            variant="outline"
            canAct={canEdit}
            gateReason="add or import contacts"
            onClick={() => setImportOpen(true)}
            className="border-border text-muted-foreground hover:bg-muted"
          >
            <Upload className="size-4" />
            {t('importBtn')}
          </GatedButton>
          <Button
            variant="outline"
            onClick={() => {
              setExportTagIds(selectedTagIds);
              setExportOpen(true);
            }}
            className="border-border text-muted-foreground hover:bg-muted"
          >
            <Download aria-hidden="true" className="size-4" />
            {t('exportContacts')}
          </Button>
          <GatedButton
            canAct={canEdit}
            gateReason="add or import contacts"
            onClick={openAddForm}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Plus className="size-4" />
            {t('addContactBtn')}
          </GatedButton>
        </div>
      </div>

      {/* Search + tag filter */}
      <div className="space-y-2">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                // Reset pagination when the query changes — the result
                // set shrinks/grows, page N may no longer be valid.
                setPage(0);
              }}
              placeholder={t('searchPlaceholder')}
              className="pl-8 bg-card border-border text-foreground placeholder:text-muted-foreground"
            />
          </div>

          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  className="border-border text-muted-foreground hover:bg-muted shrink-0"
                />
              }
            >
              <Filter className="size-4" />
              {t('filterByTags')}
              {selectedTagIds.length > 0 && (
                <span className="ml-1 inline-flex items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                  {selectedTagIds.length}
                </span>
              )}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-0">
              <div className="flex items-center justify-between px-3 py-2 border-b border-border">
                <span className="text-sm font-medium text-popover-foreground">
                  {t('filterByTags')}
                </span>
                {selectedTagIds.length > 0 && (
                  <button
                    onClick={clearTagFilters}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    {t('clearAll')}
                  </button>
                )}
              </div>
              {allTags.length === 0 ? (
                <p className="px-3 py-4 text-sm text-muted-foreground text-center">
                  {t('noTagsYet')}
                </p>
              ) : (
                <div className="max-h-64 overflow-y-auto py-1">
                  {allTags.map((tag) => (
                    <label
                      key={tag.id}
                      className="flex items-center gap-2.5 px-3 py-1.5 cursor-pointer hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={selectedTagIds.includes(tag.id)}
                        onCheckedChange={() => toggleTagFilter(tag.id)}
                        aria-label={`Filter by ${tag.name}`}
                      />
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: tag.color }}
                      />
                      <span className="text-sm text-popover-foreground truncate">
                        {tag.name}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>
          <Dialog open={exportOpen} onOpenChange={(open) => {
            if (exporting) return;
            setExportOpen(open);
            if (!open) setExportPreview(null);
          }}>
            <DialogContent className={cn('max-h-[90dvh] overflow-y-auto', exportPreview && 'sm:max-w-2xl')}>
              <DialogHeader>
                <DialogTitle>
                  {exportPreview
                    ? t('exportPreviewTitle', { format: t(`exportFormat.${exportPreview.format}`) })
                    : t('exportContacts')}
                </DialogTitle>
                <DialogDescription>
                  {exportPreview
                    ? t('exportPreviewCount', {
                        shown: Math.min(EXPORT_PREVIEW_LIMIT, exportPreview.rows.length),
                        total: exportPreview.rows.length,
                      })
                    : t(search.trim() || exportTagIds.length ? 'exportFiltered' : 'exportAll')}
                </DialogDescription>
              </DialogHeader>
              {exportPreview ? (
                <>
                  <div className="max-h-[45vh] overflow-auto rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {exportPreview.headers.map((header) => (
                            <TableHead key={header} scope="col">{header}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {exportPreview.rows.slice(0, EXPORT_PREVIEW_LIMIT).map((row, index) => (
                          <TableRow key={index}>
                            {row.map((cell, column) => (
                              <TableCell key={column} className="max-w-64 align-top whitespace-normal wrap-anywhere">
                                {typeof cell === 'string' ? cell || '—' : cell.length ? (
                                  <details>
                                    <summary className="cursor-pointer">
                                      {t('exportPreviewTags', { count: cell.length })}
                                    </summary>
                                    <ul className="mt-1 list-disc space-y-1 pl-5">
                                      {cell.map((tag, tagIndex) => <li key={tagIndex}>{tag}</li>)}
                                    </ul>
                                  </details>
                                ) : '—'}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {exportPreview.format === 'pdf' && (
                    <p className="text-xs text-muted-foreground">{t('exportPdfHint')}</p>
                  )}
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setExportPreview(null)}>
                      {t('exportPreviewBack')}
                    </Button>
                    <Button onClick={exportContacts}>
                      <Download aria-hidden="true" className="size-4" />
                      {t('exportContacts')}
                    </Button>
                  </DialogFooter>
                </>
              ) : (
                <>
                  <details className="rounded-lg border p-3">
                    <summary className="cursor-pointer font-medium">
                      {t('exportTagFilter', { count: exportTagIds.length })}
                    </summary>
                    <fieldset disabled={exporting} className="mt-3 max-h-36 space-y-2 overflow-y-auto">
                      <legend className="text-xs text-muted-foreground">{t('exportTagHint')}</legend>
                      {Object.values(tagsMap).length === 0 && (
                        <p className="text-sm text-muted-foreground">{t('noTagsYet')}</p>
                      )}
                      {Object.values(tagsMap).map((tag) => (
                        <label key={tag.id} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={exportTagIds.includes(tag.id)}
                            onCheckedChange={(checked) => setExportTagIds((current) =>
                              checked ? [...current, tag.id] : current.filter((id) => id !== tag.id),
                            )}
                          />
                          {tag.name}
                        </label>
                      ))}
                    </fieldset>
                  </details>
                  <fieldset disabled={exporting} className="grid grid-cols-2 gap-3">
                    <legend className="mb-3 text-sm font-medium">{t('exportColumns')}</legend>
                    {EXPORT_FIELDS.map((field) => (
                      <label key={field} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={exportFields.includes(field)}
                          onCheckedChange={(checked) => setExportFields((current) =>
                            checked ? [...current, field] : current.filter((value) => value !== field),
                          )}
                        />
                        {t(`tableColumns.${field}`)}
                      </label>
                    ))}
                  </fieldset>
                  <fieldset disabled={exporting} className="flex flex-wrap gap-3">
                    <legend className="mb-2 text-sm font-medium">{t('exportFormatLabel')}</legend>
                    {(['csv', 'xlsx', 'pdf'] as const).map((format) => (
                      <label key={format} className="flex items-center gap-1.5 text-sm">
                        <input type="radio" name="contact-export-format" value={format}
                          checked={exportFormat === format} onChange={() => setExportFormat(format)}
                          className="accent-primary" />
                        {t(`exportFormat.${format}`)}
                      </label>
                    ))}
                  </fieldset>
                  <DialogFooter>
                    <Button disabled={exporting || !exportFields.length}
                      onClick={() => void prepareExport(exportFormat)}>
                      {exporting && <Loader2 aria-label={t('exportingContacts')} className="size-4 animate-spin" />}
                      {t('previewAndExport')}
                    </Button>
                  </DialogFooter>
                </>
              )}
            </DialogContent>
          </Dialog>
        </div>

        {/* Active tag-filter chips */}
        {selectedTagIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedTagIds.map((id) => {
              const tag = tagsMap[id];
              if (!tag) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: tag.color + '20',
                    color: tag.color,
                  }}
                >
                  {tag.name}
                  <button
                    onClick={() => toggleTagFilter(id)}
                    aria-label={`Remove ${tag.name} filter`}
                    className="hover:opacity-70"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
            <button
              onClick={clearTagFilters}
              className="text-xs text-muted-foreground hover:text-foreground px-1"
            >
              {t('clearAll')}
            </button>
          </div>
        )}
      </div>

      {/* Bulk action bar */}
      {selected.size > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-2">
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-sm text-foreground">
              {t('selectedCount', { count: selected.size })}
            </p>
            {allOnPageSelected &&
              totalCount > selected.size &&
              !selectingAllMatching && (
                <button
                  type="button"
                  onClick={handleSelectAllMatching}
                  className="text-left text-sm text-primary-text hover:underline"
                >
                  {t('selectAllMatching', { count: totalCount })}
                </button>
              )}
            {selectingAllMatching && (
              <p className="text-sm text-muted-foreground inline-flex items-center gap-1.5">
                <Loader2 className="size-3.5 animate-spin" />
                {t('selectingAllMatching')}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelected(new Set())}
              className="text-muted-foreground hover:text-foreground"
            >
              {t('clearSelection')}
            </Button>
            <GatedButton
              variant="destructive"
              size="sm"
              canAct={canEdit}
              gateReason="delete contacts"
              onClick={() => setBulkDeleteOpen(true)}
              disabled={selectingAllMatching}
            >
              <Trash2 className="size-4" />
              {t('deleteSelected')}
            </GatedButton>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="rounded-lg border border-border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="w-12 pl-3">
                <Checkbox
                  checked={allOnPageSelected}
                  indeterminate={!allOnPageSelected && someOnPageSelected}
                  onCheckedChange={toggleSelectAll}
                  disabled={contacts.length === 0 || selectingAllMatching}
                  aria-label={t('selectAllOnPage')}
                />
              </TableHead>
              <TableHead className="text-muted-foreground">{t('tableColumns.name')}</TableHead>
              <TableHead className="text-muted-foreground">{t('tableColumns.phone')}</TableHead>
              <TableHead className="text-muted-foreground hidden md:table-cell">{t('tableColumns.email')}</TableHead>
              <TableHead className="text-muted-foreground hidden lg:table-cell">{t('tableColumns.company')}</TableHead>
              <TableHead className="text-muted-foreground hidden md:table-cell">{t('tableColumns.tags')}</TableHead>
              {canEditSettings && (
                <TableHead className="text-muted-foreground hidden lg:table-cell">
                  {t('tableColumns.addedBy')}
                </TableHead>
              )}
              <TableHead className="text-muted-foreground hidden lg:table-cell">{t('tableColumns.createdAt')}</TableHead>
              <TableHead className="text-muted-foreground w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow className="border-border">
                <TableCell colSpan={canEditSettings ? 9 : 8} className="text-center py-12">
                  <div className="flex flex-col items-center gap-2">
                    <Loader2 className="size-6 animate-spin text-primary-text" />
                    <p className="text-sm text-muted-foreground">{t('loading')}</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : contacts.length === 0 ? (
              <TableRow className="border-border">
                <TableCell colSpan={canEditSettings ? 9 : 8} className="text-center py-12">
                  <div className="flex flex-col items-center gap-2">
                    <Users className="size-8 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                      {hasActiveFilters
                        ? t('noContactsMatch')
                        : t('noContactsYet')}
                    </p>
                    {!hasActiveFilters && (
                      <GatedButton
                        canAct={canEdit}
                        gateReason="add or import contacts"
                        variant="outline"
                        size="sm"
                        onClick={openAddForm}
                        className="mt-2 border-border text-muted-foreground hover:bg-muted"
                      >
                        <Plus className="size-3.5" />
                        {t('addFirstContact')}
                      </GatedButton>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              contacts.map((contact) => (
                <TableRow
                  key={contact.id}
                  className="border-border hover:bg-muted/50 cursor-pointer"
                  onClick={() => openDetail(contact.id)}
                >
                  <TableCell
                    className="pl-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Checkbox
                      checked={selected.has(contact.id)}
                      onCheckedChange={() => toggleSelect(contact.id)}
                      aria-label={`Select ${contact.name || contact.phone}`}
                    />
                  </TableCell>
                  <TableCell className="text-foreground font-medium">
                    {contact.name || <span className="text-muted-foreground italic">{t('unnamed')}</span>}
                  </TableCell>
                  <TableCell className="text-muted-foreground font-mono text-xs">
                    {contact.phone}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden md:table-cell text-sm">
                    {contact.email || <span className="text-muted-foreground">-</span>}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden lg:table-cell text-sm">
                    {contact.company || <span className="text-muted-foreground">-</span>}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {contact.tags && contact.tags.length > 0 ? (
                        contact.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag.id}
                            className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium"
                            style={{
                              backgroundColor: tag.color + '20',
                              color: tag.color,
                            }}
                          >
                            {tag.name}
                          </span>
                        ))
                      ) : (
                        <span className="text-muted-foreground text-xs">-</span>
                      )}
                      {contact.tags && contact.tags.length > 3 && (
                        <span className="text-[10px] text-muted-foreground">
                          +{contact.tags.length - 3}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  {canEditSettings && (
                    <TableCell className="hidden lg:table-cell">
                      <ContactAddedBy
                        userId={contact.user_id}
                        createdSource={contact.created_source}
                        actorName={creatorNames[contact.user_id] ?? null}
                        compact
                      />
                    </TableCell>
                  )}
                  <TableCell className="text-muted-foreground text-xs hidden lg:table-cell">
                    {new Date(contact.created_at).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-foreground"
                            onClick={(e) => e.stopPropagation()}
                          />
                        }
                      >
                        <MoreHorizontal className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        className="bg-popover border-border"
                      >
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditForm(contact);
                          }}
                          className="text-popover-foreground focus:bg-muted focus:text-foreground"
                        >
                          <Pencil className="size-4" />
                          {t('editAction')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator className="bg-border" />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={(e) => {
                            e.stopPropagation();
                            confirmDelete(contact);
                          }}
                        >
                          <Trash2 className="size-4" />
                          {t('deleteAction')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            {t('showingPagination', {
              start: page * PAGE_SIZE + 1,
              end: Math.min((page + 1) * PAGE_SIZE, totalCount),
              total: totalCount
            })}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!hasPrev}
              onClick={() => setPage((p) => p - 1)}
              className="border-border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="text-xs text-muted-foreground px-2">
              {t('pageCount', { page: page + 1, total: totalPages })}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!hasNext}
              onClick={() => setPage((p) => p + 1)}
              className="border-border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Contact Form Dialog */}
      <ContactForm
        open={formOpen}
        onOpenChange={setFormOpen}
        contact={editContact}
        contactTags={editContactTags}
        onSaved={() => {
          fetchContacts();
          fetchTags();
        }}
        onViewExisting={(id) => {
          setFormOpen(false);
          openDetail(id);
        }}
      />

      {/* Contact Detail Sheet */}
      <ContactDetailView
        open={detailOpen}
        onOpenChange={setDetailOpen}
        contactId={detailContactId}
        onUpdated={fetchContacts}
      />

      {/* Import Modal */}
      <ImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={fetchContacts}
      />

      {/* Custom Fields Manager (admin+) */}
      {canEditSettings && (
        <CustomFieldsManager
          open={customFieldsOpen}
          onOpenChange={setCustomFieldsOpen}
        />
      )}

      {/* Delete Confirmation */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="bg-popover border-border text-popover-foreground sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">{t('deleteContactTitle')}</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {t('deleteContactDesc', { name: deleteTarget?.name || deleteTarget?.phone || '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-popover border-border">
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="size-4 animate-spin" />}
              {t('deleteBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Confirmation */}
      <Dialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <DialogContent className="bg-popover border-border text-popover-foreground sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              {t('deleteBulkTitle')}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {t('deleteBulkDesc', { count: selected.size })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-popover border-border">
            <Button
              variant="outline"
              onClick={() => setBulkDeleteOpen(false)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleBulkDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="size-4 animate-spin" />}
              {t('deleteBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
