import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { DateInputDMY } from '@/components/ui/date-input-dmy';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableEmpty } from '@/components/ui/table';
import { Download, FileDown, FileUp, Loader2, Pencil, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { debitAccountLabel, formatCurrencyPaise, formatDate } from '@/lib/utils';
import { toast } from 'sonner';
import { MarkPaidDialog } from './mark-paid-dialog';
import { EditPaymentDialog, type EditablePayment } from './edit-payment-dialog';
import { useRouter } from '@/lib/router';
import { usePeriod } from '@/lib/period';
import { MultiSelectFilter } from '@/components/multi-select-filter';

type Row = {
  id: string;
  policyId: string;
  installmentNo: number;
  dueDate: string;
  expectedAmount: number;
  status: 'pending' | 'paid' | 'overdue';
  paidDate: string | null;
  paidAmount: number | null;
  paymentMethod: string | null;
  paymentSource: string | null;
  paymentSourceName: string | null;
  receiptNo: string | null;
  notes?: string | null;
  penaltyAmount: number;
  lateFee: number;
};

type MfRow = {
  id: string;
  mutualFundId: string;
  installmentNo: number;
  dueDate: string;
  expectedAmount: number;
  status: 'pending' | 'paid' | 'overdue';
  paidDate: string | null;
  paidAmount: number | null;
  paymentMethod: string | null;
  paymentSource: string | null;
  paymentSourceName: string | null;
  receiptNo: string | null;
  notes?: string | null;
  folioNo: string;
  accountHolder: string;
  provider: string;
  schemeName: string;
  debitBankName: string | null;
  debitAccountNo: string | null;
};

// Discriminated union we display in the unified table.
type UnifiedRow =
  | ({ kind: 'policy' } & Row)
  | ({ kind: 'mutual_fund' } & MfRow);

type PolicyLite = { id: string; policyNo: string; policyHolder: string; companyName: string; debitBankName: string | null; debitAccountNo: string | null };

const statusBadge = (s: 'pending' | 'paid' | 'overdue') =>
  s === 'paid' ? (
    <Badge variant="success">Paid</Badge>
  ) : s === 'overdue' ? (
    <Badge variant="danger">Overdue</Badge>
  ) : (
    <Badge variant="warning">Pending</Badge>
  );

// Drawing every installment at once made each filter click take ~1s.
const PAGE_SIZE = 100;

const dash = <span className="text-muted-foreground/50">—</span>;

export const PaymentsPage = () => {
  const { navigate } = useRouter();
  // Filters are persisted in sessionStorage under this key so that
  // navigating to a row's detail page and coming back doesn't reset
  // the view. Cleared by the "Clear filters" button.
  //
  // Each filter is a string[] — empty array means "no filter" (every
  // row passes); a populated array means "only these values pass".
  // This lets the user multi-select via checkboxes per dropdown.
  const FILTERS_KEY = 'payments.filters';
  type StoredFilters = {
    statuses?: string[];
    types?: string[];
    companies?: string[];
    holders?: string[];
    policyIds?: string[];
  };
  const readStored = (): StoredFilters => {
    try {
      const raw = sessionStorage.getItem(FILTERS_KEY);
      return raw ? (JSON.parse(raw) as StoredFilters) : {};
    } catch {
      return {};
    }
  };
  const stored = readStored();

  const [rows, setRows] = useState<Row[]>([]);
  const [mfRows, setMfRows] = useState<MfRow[]>([]);
  const [policies, setPolicies] = useState<PolicyLite[]>([]);
  const [statuses, setStatuses] = useState<string[]>(stored.statuses ?? []);
  const [types, setTypes] = useState<string[]>(stored.types ?? []);
  const [companiesSel, setCompaniesSel] = useState<string[]>(stored.companies ?? []);
  const [holdersSel, setHoldersSel] = useState<string[]>(stored.holders ?? []);
  const [policyIds, setPolicyIds] = useState<string[]>(stored.policyIds ?? []);
  const { from, to, setFrom, setTo } = usePeriod();
  const [page, setPage] = useState(0);
  useEffect(() => {
    setPage(0);
  }, [statuses, types, companiesSel, holdersSel, policyIds, from, to]);

  // Snapshot every filter change back to sessionStorage. Only the
  // filter inputs are persisted — the data itself is always reloaded
  // from disk on mount.
  useEffect(() => {
    try {
      sessionStorage.setItem(
        FILTERS_KEY,
        JSON.stringify({
          statuses,
          types,
          companies: companiesSel,
          holders: holdersSel,
          policyIds,
        }),
      );
    } catch {
      /* ignore */
    }
  }, [statuses, types, companiesSel, holdersSel, policyIds]);
  const [markId, setMarkId] = useState<string | null>(null);
  const [markKind, setMarkKind] = useState<'policy' | 'mutual_fund'>('policy');
  const [markDefault, setMarkDefault] = useState(0);
  const [markPolicyDebit, setMarkPolicyDebit] = useState<string | null>(null);
  const [markDebit, setMarkDebit] = useState<{
    bank: string | null;
    accountNo: string | null;
  }>({ bank: null, accountNo: null });
  const [editRow, setEditRow] = useState<EditablePayment | null>(null);
  // Tracks whether the row currently being edited is a policy or MF
  // installment so the dialog routes to the right IPC + hides
  // GST/late-fee fields when MF.
  const [editKind, setEditKind] = useState<'policy' | 'mutual_fund'>('policy');
  const [downloading, setDownloading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    file?: string;
    totalRows: number;
    updated: number;
    skipped: number;
    errors: { row: number; reason: string; policyNo?: string; installmentNo?: number }[];
  } | null>(null);

  const load = async () => {
    try {
      // Fetch the full dataset (no server-side filters). All narrowing
      // happens client-side so every dropdown can see every dimension
      // when it computes its available options — Excel-style.
      const [p, mfp, pol]: any = await Promise.all([
        window.policyhub.payments.listAll({}),
        window.policyhub.mfPayments.listAll({}),
        window.policyhub.policies.list(),
      ]);
      setRows(p as Row[]);
      setMfRows(mfp as MfRow[]);
      setPolicies(
        (pol as any[]).map((r) => ({
          id: r.id,
          policyNo: r.policyNo,
          policyHolder: r.policyHolder,
          companyName: r.companyName,
          debitBankName: r.debitBankName,
          debitAccountNo: r.debitAccountNo,
        })),
      );
    } catch (err) {
      toast.error('Failed to load payments', { description: (err as Error).message });
    }
  };

  useEffect(() => {
    load();
    // Filters are pure client-side now; load only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-refresh on window focus so the tab catches schedule changes
  // made elsewhere (policy edit / MF edit / bulk template upload /
  // imported DB / reinstall).
  useEffect(() => {
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const policyMap = useMemo(() => new Map(policies.map((p) => [p.id, p])), [policies]);

  // Excel-style multi-filtering: each dropdown shows only values that
  // exist in the row set AFTER applying every OTHER active filter.
  // Pick Status=Overdue, the Company dropdown narrows to only the
  // companies that have overdue rows; pick that company and the
  // Holder list narrows again; and so on. The single source of truth
  // is the unified `filterRows` array below.
  type FilterRow = {
    status: 'pending' | 'paid' | 'overdue';
    kind: 'policy' | 'mutual_fund';
    company: string;
    holder: string;
    policyId: string | null;
    dueDate: string;
  };
  const filterRows = useMemo<FilterRow[]>(() => {
    const out: FilterRow[] = [];
    for (const r of rows) {
      const p = policyMap.get(r.policyId);
      out.push({
        status: r.status,
        kind: 'policy',
        company: p?.companyName ?? '',
        holder: p?.policyHolder ?? '',
        policyId: r.policyId,
        dueDate: r.dueDate,
      });
    }
    for (const m of mfRows) {
      out.push({
        status: m.status,
        kind: 'mutual_fund',
        company: m.provider,
        holder: m.accountHolder,
        policyId: null,
        dueDate: m.dueDate,
      });
    }
    return out;
  }, [rows, mfRows, policyMap]);

  // Dimension names used by `matches` to skip the filter being computed.
  type FilterDim =
    | 'company'
    | 'holder'
    | 'policyId'
    | 'dates';

  // Each filter is now a string[] (multi-select). Empty array = no
  // filter applied. matches() returns true if the row passes every
  // filter EXCEPT the one named in `except` — used to compute the
  // option list each dropdown should show (Excel-style narrowing).
  const matches = (r: FilterRow, except: FilterDim | null): boolean => {
    if (statuses.length > 0 && !statuses.includes(r.status))
      return false;
    if (types.length > 0 && !types.includes(r.kind))
      return false;
    if (
      except !== 'company' &&
      companiesSel.length > 0 &&
      !companiesSel.includes(r.company)
    )
      return false;
    if (
      except !== 'holder' &&
      holdersSel.length > 0 &&
      !holdersSel.includes(r.holder)
    )
      return false;
    if (
      except !== 'policyId' &&
      policyIds.length > 0 &&
      (!r.policyId || !policyIds.includes(r.policyId))
    )
      return false;
    if (except !== 'dates') {
      if (from && r.dueDate < from) return false;
      if (to && r.dueDate > to) return false;
    }
    return true;
  };

  const uniq = (xs: string[]): string[] =>
    Array.from(new Set(xs.filter((x) => x !== ''))).sort();

  // Each dropdown's available values: filterRows narrowed by every
  // OTHER active filter, then collected. Used as the option set the
  // checkbox dropdown shows. Selected values always stay listed, even when
  // another filter leaves them with no rows, so they can be unticked.
  const companies = useMemo(
    () =>
      uniq([
        ...companiesSel,
        ...filterRows.filter((r) => matches(r, 'company')).map((r) => r.company),
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterRows, statuses, types, companiesSel, holdersSel, policyIds, from, to],
  );
  const holders = useMemo(
    () =>
      uniq([
        ...holdersSel,
        ...filterRows.filter((r) => matches(r, 'holder')).map((r) => r.holder),
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterRows, statuses, types, companiesSel, holdersSel, policyIds, from, to],
  );
  // Visible policies for the Policy dropdown — narrowed by every other
  // active filter. MF rows have policyId=null so they're naturally
  // excluded from this set.
  const policyOptionIds = useMemo(
    () =>
      new Set(
        filterRows
          .filter((r) => r.policyId && matches(r, 'policyId'))
          .map((r) => r.policyId as string),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterRows, statuses, types, companiesSel, holdersSel, from, to],
  );

  // Unified list with kind discriminator. Filters apply across both
  // sources. Sort by due date ASC so the oldest installment is at the
  // top — matches the "next thing to deal with" reading order.
  //
  // Defensive display-side overdue flip: a row that's still marked
  // 'pending' but whose due date is already in the past gets shown as
  // 'overdue' in the UI. The backend's markOverdueInstallments runs on
  // every list call (v0.4.7+), but this client-side fallback keeps the
  // status honest even between writes.
  const todayIso = new Date().toISOString().slice(0, 10);
  // All filtering happens here now — server returns the full dataset
  // and we apply status/type/company/holder/policy/date narrowing on
  // top of the defensive overdue-flip. Each filter is a string[];
  // empty array means "no filter — everything passes".
  const filtered = useMemo<UnifiedRow[]>(() => {
    const out: UnifiedRow[] = [];
    const dateMatches = (due: string): boolean =>
      (!from || due >= from) && (!to || due <= to);
    const wantPolicy = types.length === 0 || types.includes('policy');
    const wantMf = types.length === 0 || types.includes('mutual_fund');

    if (wantPolicy) {
      for (const r of rows) {
        const p = policyMap.get(r.policyId);
        if (
          companiesSel.length > 0 &&
          (!p || !companiesSel.includes(p.companyName))
        )
          continue;
        if (
          holdersSel.length > 0 &&
          (!p || !holdersSel.includes(p.policyHolder))
        )
          continue;
        if (policyIds.length > 0 && !policyIds.includes(r.policyId)) continue;
        if (!dateMatches(r.dueDate)) continue;
        const effStatus =
          r.status === 'pending' && r.dueDate < todayIso ? 'overdue' : r.status;
        if (statuses.length > 0 && !statuses.includes(effStatus)) continue;
        out.push({ kind: 'policy', ...r, status: effStatus });
      }
    }
    if (wantMf) {
      // A specific policyId selection excludes all MF rows (they have
      // no policyId).
      const policySelected = policyIds.length > 0;
      if (!policySelected) {
        for (const m of mfRows) {
          if (companiesSel.length > 0 && !companiesSel.includes(m.provider))
            continue;
          if (holdersSel.length > 0 && !holdersSel.includes(m.accountHolder))
            continue;
          if (!dateMatches(m.dueDate)) continue;
          const effStatus =
            m.status === 'pending' && m.dueDate < todayIso ? 'overdue' : m.status;
          if (statuses.length > 0 && !statuses.includes(effStatus)) continue;
          out.push({ kind: 'mutual_fund', ...m, status: effStatus });
        }
      }
    }
    out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return out;
  }, [
    rows,
    mfRows,
    policyMap,
    statuses,
    types,
    companiesSel,
    holdersSel,
    policyIds,
    from,
    to,
    todayIso,
  ]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageStart = safePage * PAGE_SIZE;

  const mfOnly = types.length === 1 && types[0] === 'mutual_fund';

  const anyFilterActive =
    statuses.length > 0 ||
    types.length > 0 ||
    companiesSel.length > 0 ||
    holdersSel.length > 0 ||
    policyIds.length > 0 ||
    Boolean(from) ||
    Boolean(to);

  const clearFilters = () => {
    setStatuses([]);
    setTypes([]);
    setCompaniesSel([]);
    setHoldersSel([]);
    setPolicyIds([]);
    setFrom('');
    setTo('');
    try {
      sessionStorage.removeItem(FILTERS_KEY);
    } catch {
      /* ignore */
    }
  };

  // Filter-aware summary tiles. Counts and totals across whatever the user
  // is currently seeing (policy premiums + MF SIPs combined).
  //
  // Money definitions:
  //   • paidPremium — sum of `paidAmount` (the premium portion only)
  //   • paidGst     — sum of `penaltyAmount` (GST). Only policy rows have this.
  //   • paidLateFee — sum of `lateFee`. Only policy rows have this.
  //   • paidTotal   — premium + GST + late fee = the full money paid.
  // MF SIP installments don't carry GST/late fee, so those contribute
  // only to paidPremium.
  const summary = useMemo(() => {
    let dueCount = 0;
    let dueAmount = 0;
    let overdueCount = 0;
    let overdueAmount = 0;
    let paidCount = 0;
    let paidPremium = 0;
    let paidGst = 0;
    let paidLateFee = 0;
    let expectedAmount = 0;
    for (const r of filtered) {
      expectedAmount += r.expectedAmount;
      if (r.status === 'pending') {
        dueCount += 1;
        dueAmount += r.expectedAmount;
      } else if (r.status === 'overdue') {
        overdueCount += 1;
        overdueAmount += r.expectedAmount;
      } else if (r.status === 'paid') {
        paidCount += 1;
        paidPremium += r.paidAmount ?? r.expectedAmount;
        if (r.kind === 'policy') {
          paidGst += r.penaltyAmount ?? 0;
          paidLateFee += r.lateFee ?? 0;
        }
      }
    }
    return {
      total: filtered.length,
      expectedAmount,
      dueCount,
      dueAmount,
      overdueCount,
      overdueAmount,
      paidCount,
      paidPremium,
      paidGst,
      paidLateFee,
      paidTotal: paidPremium + paidGst + paidLateFee,
      paidFees: paidGst + paidLateFee,
      outstandingCount: dueCount + overdueCount,
      outstandingAmount: dueAmount + overdueAmount,
    };
  }, [filtered]);

  const downloadTemplate = async () => {
    setDownloading(true);
    try {
      // The bulk template is policy-only. If a filter is active, scope to
      // the visible *policy* rows; ignore MF rows (they're not part of the
      // bulk-update flow).
      const opts = anyFilterActive
        ? {
            paymentIds: filtered
              .filter((r) => r.kind === 'policy')
              .map((r) => r.id),
          }
        : undefined;
      const res: any = await window.policyhub.bulk.downloadTemplate(opts);
      if (res?.saved) {
        toast.success('Template saved', {
          description: `${res.rowCount ?? 0} installment(s) — ${res.path}`,
        });
      }
    } catch (err) {
      toast.error('Could not generate template', { description: (err as Error).message });
    } finally {
      setDownloading(false);
    }
  };

  const uploadTemplate = async () => {
    setImporting(true);
    try {
      const res = await window.policyhub.bulk.importTemplate();
      if (!res.picked) return;
      setImportResult({
        file: res.file,
        totalRows: res.totalRows,
        updated: res.updated,
        skipped: res.skipped,
        errors: res.errors,
      });
      await load();
    } catch (err) {
      toast.error('Import failed', { description: (err as Error).message });
    } finally {
      setImporting(false);
    }
  };

  const [exportingXlsx, setExportingXlsx] = useState(false);

  const exportXlsx = async () => {
    setExportingXlsx(true);
    try {
      // Pass the visible rows split by kind so the workbook honors
      // every active filter. When no filter is active, pass nothing
      // and let the main process export every live row.
      const opts = anyFilterActive
        ? {
            paymentIds: filtered
              .filter((r) => r.kind === 'policy')
              .map((r) => r.id),
            mfPaymentIds: filtered
              .filter((r) => r.kind === 'mutual_fund')
              .map((r) => r.id),
          }
        : undefined;
      const res = await window.policyhub.paymentsExportWorkbook(opts);
      if (res?.saved) {
        const policyCount = res.sheets?.['Policy Payments'] ?? 0;
        const mfCount = res.sheets?.['MF Payments'] ?? 0;
        toast.success(
          `Exported ${policyCount} policy + ${mfCount} MF installment(s)`,
          { description: res.path },
        );
      }
    } catch (err) {
      toast.error('Export failed', { description: (err as Error).message });
    } finally {
      setExportingXlsx(false);
    }
  };

  const exportButtons = [
    { label: 'Download template', icon: FileDown, busy: downloading, onClick: downloadTemplate },
    { label: 'Upload filled template', icon: FileUp, busy: importing, onClick: uploadTemplate },
    { label: 'Export to Excel', icon: Download, busy: exportingXlsx, onClick: exportXlsx },
  ];

  return (
    // Fills the window (minus the 3.5rem topbar + 3rem page padding) so only
    // the table scrolls; short windows fall back to scrolling the page.
    <div className="flex h-[calc(100vh-6.5rem)] min-h-[34rem] flex-col gap-3">
      <Card className="shrink-0">
        <CardContent className="flex flex-wrap items-center gap-2 p-3">
          <MultiSelectFilter
            title="Status"
            emptyLabel="All status"
            triggerClassName="w-32"
            options={[
              { value: 'pending', label: 'Pending' },
              { value: 'overdue', label: 'Overdue' },
              { value: 'paid', label: 'Paid' },
            ]}
            selected={statuses}
            onChange={setStatuses}
          />
          <MultiSelectFilter
            title="Type"
            emptyLabel="Policy + MF"
            triggerClassName="w-36"
            options={[
              { value: 'policy', label: 'Policy' },
              { value: 'mutual_fund', label: 'Mutual fund' },
            ]}
            selected={types}
            onChange={setTypes}
          />
          <MultiSelectFilter
            title={mfOnly ? 'Provider' : 'Company / Provider'}
            emptyLabel={mfOnly ? 'All providers' : 'All companies'}
            triggerClassName="w-44"
            options={companies.map((c) => ({ value: c, label: c }))}
            selected={companiesSel}
            onChange={setCompaniesSel}
          />
          <MultiSelectFilter
            title="Holder"
            emptyLabel="All holders"
            triggerClassName="w-44"
            options={holders.map((h) => ({ value: h, label: h }))}
            selected={holdersSel}
            onChange={setHoldersSel}
          />
          {/* Policies don't apply when only mutual funds are shown. */}
          {!mfOnly && (
            <MultiSelectFilter
              title="Policy"
              emptyLabel="All policies"
              triggerClassName="w-52"
              options={policies
                .filter((p) => policyOptionIds.has(p.id) || policyIds.includes(p.id))
                .map((p) => ({
                  value: p.id,
                  label: `${p.policyNo} — ${p.policyHolder}`,
                }))}
              selected={policyIds}
              onChange={setPolicyIds}
            />
          )}
          <DateInputDMY
            value={from}
            onChange={setFrom}
            className="w-36"
            placeholder="From date"
            aria-label="From date"
          />
          <DateInputDMY
            value={to}
            onChange={setTo}
            className="w-36"
            placeholder="To date"
            aria-label="To date"
          />
          {anyFilterActive && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="h-3.5 w-3.5" />
              Clear filters
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Filter-aware totals — combined policy premium + MF SIP installments. */}
      <div className="grid shrink-0 grid-cols-3 gap-3 lg:grid-cols-5">
        <SummaryTile
          label="Expected"
          value={formatCurrencyPaise(summary.expectedAmount)}
          sub={`${summary.total} installment(s)`}
        />
        <SummaryTile
          label="Overdue"
          value={formatCurrencyPaise(summary.overdueAmount)}
          sub={`${summary.overdueCount} installment(s)`}
          tone="danger"
        />
        <SummaryTile
          label="Pending"
          value={formatCurrencyPaise(summary.dueAmount)}
          sub={`${summary.dueCount} installment(s)`}
          tone="warning"
        />
        <SummaryTile
          label="Paid incl. fees"
          value={formatCurrencyPaise(summary.paidTotal)}
          sub={
            summary.paidFees > 0
              ? `${summary.paidCount} installment(s) · Premium ${formatCurrencyPaise(summary.paidPremium)}`
              : `${summary.paidCount} installment(s)`
          }
          tone="success"
        />
        <SummaryTile
          label="GST + Late fee"
          value={formatCurrencyPaise(summary.paidFees)}
          sub={
            summary.paidFees > 0
              ? `GST ${formatCurrencyPaise(summary.paidGst)} · Late ${formatCurrencyPaise(summary.paidLateFee)}`
              : 'No fees collected'
          }
        />
      </div>

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
          <div className="text-sm font-semibold">
            Installments
            <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
              {filtered.length === 0
                ? 'None'
                : `${pageStart + 1}–${Math.min(pageStart + PAGE_SIZE, filtered.length)} of ${filtered.length}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {exportButtons.map(({ label, icon: Icon, busy, onClick }) => (
              <Button key={label} variant="outline" size="sm" onClick={onClick} disabled={busy}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" />}
                {label}
              </Button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <TableEmpty>No payments match these filters.</TableEmpty>
        ) : (
          // key: each page starts scrolled to the top.
          <Table
            key={safePage}
            wrapperClassName="min-h-0 flex-1"
            className="whitespace-nowrap [&_td]:px-3 [&_td]:py-2 [&_th]:h-9 [&_th]:px-3"
          >
            <TableHeader className="sticky top-0 z-20 bg-muted shadow-[0_1px_0_hsl(var(--border))]">
              <TableRow className="hover:bg-transparent">
                <TableHead>Policy / Folio</TableHead>
                <TableHead>Holder</TableHead>
                <TableHead className="text-right">Inst.</TableHead>
                <TableHead>Due date</TableHead>
                <TableHead className="text-right">Expected</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead>Paid from</TableHead>
                <TableHead className="text-right">GST + late fee</TableHead>
                <TableHead className="sticky right-0 bg-muted">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.slice(pageStart, pageStart + PAGE_SIZE).map((r) => {
                const isPolicy = r.kind === 'policy';
                const p = isPolicy ? policyMap.get(r.policyId) : undefined;
                const fees = isPolicy ? r.penaltyAmount + r.lateFee : 0;
                const paidFrom = r.paymentSource ?? r.paymentMethod;
                return (
                  <TableRow
                    key={`${r.kind}-${r.id}`}
                    className="group cursor-pointer hover:bg-muted"
                    onClick={() =>
                      navigate(
                        isPolicy ? `/policies/${r.policyId}` : `/mutual-funds/${r.mutualFundId}`,
                      )
                    }
                  >
                    <TableCell>
                      <div className="flex items-center gap-2 font-medium">
                        {isPolicy ? p?.policyNo ?? '—' : r.folioNo}
                        {!isPolicy && (
                          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                            MF
                          </Badge>
                        )}
                      </div>
                      <div
                        className="max-w-[16rem] truncate text-xs text-muted-foreground"
                        title={isPolicy ? p?.companyName : `${r.provider} · ${r.schemeName}`}
                      >
                        {isPolicy ? p?.companyName ?? '—' : `${r.provider} · ${r.schemeName}`}
                      </div>
                    </TableCell>
                    <TableCell>{isPolicy ? p?.policyHolder ?? '—' : r.accountHolder}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {r.installmentNo}
                    </TableCell>
                    <TableCell className="tabular-nums">{formatDate(r.dueDate)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatCurrencyPaise(r.expectedAmount)}
                    </TableCell>
                    <TableCell>{statusBadge(r.status)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {r.paidAmount === null && !r.paidDate ? (
                        dash
                      ) : (
                        <>
                          <div className="font-medium">{formatCurrencyPaise(r.paidAmount)}</div>
                          <div className="text-xs text-muted-foreground">{formatDate(r.paidDate)}</div>
                        </>
                      )}
                    </TableCell>
                    <TableCell>
                      {!paidFrom && !r.paymentSourceName && !r.receiptNo ? (
                        dash
                      ) : (
                        <>
                          <div>{[paidFrom, r.paymentSourceName].filter(Boolean).join(' · ')}</div>
                          {r.receiptNo && (
                            <div className="text-xs text-muted-foreground">Ref {r.receiptNo}</div>
                          )}
                        </>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {fees > 0 ? formatCurrencyPaise(fees) : dash}
                    </TableCell>
                    <TableCell className="sticky right-0 z-10 bg-card shadow-[-6px_0_8px_-4px_rgba(0,0,0,0.12)] dark:shadow-[-6px_0_8px_-4px_rgba(0,0,0,0.5)] group-hover:bg-muted">
                      <div className="flex items-center justify-end gap-1">
                        {r.status !== 'paid' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMarkKind(r.kind);
                              setMarkDefault(r.expectedAmount / 100);
                              setMarkPolicyDebit(debitAccountLabel(p));
                              if (!isPolicy) {
                                setMarkDebit({ bank: r.debitBankName, accountNo: r.debitAccountNo });
                              }
                              setMarkId(r.id);
                            }}
                          >
                            Mark paid
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          title="Edit payment"
                          aria-label="Edit payment"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditKind(r.kind);
                            setEditRow({
                              id: r.id,
                              installmentNo: r.installmentNo,
                              dueDate: r.dueDate,
                              expectedAmount: r.expectedAmount,
                              status: r.status,
                              paidDate: r.paidDate,
                              paidAmount: r.paidAmount,
                              paymentMethod: r.paymentMethod,
                              paymentSource: r.paymentSource,
                              paymentSourceName: r.paymentSourceName,
                              receiptNo: r.receiptNo,
                              // MF rows don't carry GST / late fee.
                              penaltyAmount: isPolicy ? r.penaltyAmount : 0,
                              lateFee: isPolicy ? r.lateFee : 0,
                              notes: r.notes ?? null,
                            });
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {pageCount > 1 && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
            <span className="tabular-nums">
              Page {safePage + 1} of {pageCount}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7"
              disabled={safePage === 0}
              onClick={() => setPage(safePage - 1)}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7"
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage(safePage + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </Card>

      <MarkPaidDialog
        paymentId={markId}
        defaultAmount={markDefault}
        kind={markKind}
        defaultDebitBank={markDebit.bank}
        defaultDebitAccountNo={markDebit.accountNo}
        defaultDebitAccount={markPolicyDebit}
        autoDebit={Boolean(markPolicyDebit)}
        onClose={() => setMarkId(null)}
        onSaved={() => load()}
      />
      <EditPaymentDialog
        payment={editRow}
        kind={editKind}
        onClose={() => setEditRow(null)}
        onSaved={() => load()}
      />

      <Dialog open={Boolean(importResult)} onOpenChange={(o) => !o && setImportResult(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bulk update result</DialogTitle>
            <DialogDescription>
              {importResult?.file ? <span className="break-all">{importResult.file}</span> : null}
            </DialogDescription>
          </DialogHeader>
          {importResult && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-3">
                <Summary label="Updated" value={importResult.updated} color="text-emerald-600" />
                <Summary label="Skipped" value={importResult.skipped} color="text-muted-foreground" />
                <Summary label="Errors" value={importResult.errors.length} color="text-destructive" />
              </div>
              {importResult.errors.length > 0 && (
                <div className="max-h-64 overflow-auto rounded-md border p-3 text-xs">
                  {importResult.errors.map((e, i) => (
                    <div key={i} className="border-b py-1 last:border-0">
                      <span className="font-medium">Row {e.row}</span>
                      {e.policyNo && <> · {e.policyNo}</>}
                      {e.installmentNo !== undefined && <> · #{e.installmentNo}</>}
                      <span className="text-destructive"> — {e.reason}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setImportResult(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const Summary = ({ label, value, color }: { label: string; value: number; color: string }) => (
  <div className="rounded-md border p-3 text-center">
    <div className={`text-2xl font-semibold ${color}`}>{value}</div>
    <div className="text-xs text-muted-foreground">{label}</div>
  </div>
);

const SummaryTile = ({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'warning' | 'danger' | 'success';
}) => {
  const valueColor =
    tone === 'warning'
      ? 'text-amber-600 dark:text-amber-400'
      : tone === 'danger'
        ? 'text-destructive'
        : tone === 'success'
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-foreground';
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className={`mt-0.5 text-xl font-semibold tabular-nums ${valueColor}`}>
        {value}
      </div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums" title={sub}>
        {sub}
      </div>
    </div>
  );
};
