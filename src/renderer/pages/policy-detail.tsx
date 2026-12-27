import { useEffect, useState } from 'react';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Loader2, Trash2, ArrowLeft, CheckCheck } from 'lucide-react';
import { useRouter } from '@/lib/router';
import { toast } from 'sonner';
import { cn, debitAccountLabel, formatCurrencyPaise, formatDate, isoToday, paiseToRupees } from '@/lib/utils';
import { statusLabel, statusVariant } from './policies';
import { PolicyFormPage } from './policy-form';
import { MarkPaidDialog } from './mark-paid-dialog';
import { BulkPayDialog } from './bulk-pay-dialog';

type Policy = any;
type Payment = {
  id: string;
  installmentNo: number;
  dueDate: string;
  expectedAmount: number;
  status: 'pending' | 'paid' | 'overdue';
  paidDate: string | null;
  paidAmount: number | null;
  paymentMethod: string | null;
  paymentSourceName: string | null;
  receiptNo: string | null;
  penaltyAmount: number;
  lateFee: number;
  notes: string | null;
};

// Display-side status: treats any past-due pending row as overdue
// regardless of the stored status. Keeps the timeline honest between
// the SQL auto-flip writes.
const effectiveStatus = (
  status: Payment['status'],
  dueDate: string,
  todayIso: string,
): Payment['status'] =>
  status === 'pending' && dueDate < todayIso ? 'overdue' : status;

const statusBadge = (s: Payment['status']) => {
  switch (s) {
    case 'paid':
      return <Badge variant="success">Paid</Badge>;
    case 'overdue':
      return <Badge variant="danger">Overdue</Badge>;
    case 'pending':
      return <Badge variant="warning">Pending</Badge>;
  }
};

export const MODE_LABEL: Record<string, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  half_yearly: 'Half-yearly',
  yearly: 'Yearly',
};

export const PolicyDetailPage = ({ id }: { id: string }) => {
  const { navigate, back } = useRouter();
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [markPaymentId, setMarkPaymentId] = useState<string | null>(null);
  const [markDefault, setMarkDefault] = useState(0);
  const [bulkOpen, setBulkOpen] = useState(false);

  // silent: refresh in place, so recording a payment keeps the form's open
  // tab and unsaved edits instead of remounting the page.
  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [p, pays] = await Promise.all([
        window.policyhub.policies.get(id),
        window.policyhub.payments.listByPolicy(id),
      ]);
      setPolicy(p);
      setPayments(pays as Payment[]);
    } catch (err) {
      toast.error('Failed to load', { description: (err as Error).message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const onDelete = async () => {
    try {
      await window.policyhub.policies.remove(id);
      toast.success('Policy moved to Recycle Bin');
      navigate('/policies');
    } catch (err) {
      toast.error('Delete failed', { description: (err as Error).message });
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!policy) {
    return (
      <Card>
        <CardContent className="p-10 text-center">
          <p className="text-sm text-muted-foreground">Policy not found.</p>
          <Button className="mt-4" onClick={() => navigate('/policies')}>
            Back to policies
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Build the form initial values from DB record (paise → rupees).
  const initial = {
    id,
    policyNo: policy.policyNo,
    policyHolder: policy.policyHolder,
    holderEmail: policy.holderEmail ?? undefined,
    holderPhone: policy.holderPhone ?? undefined,
    companyName: policy.companyName,
    planName: policy.planName,
    premiumAmount: paiseToRupees(policy.premiumAmount),
    yearlyTotalPremium: paiseToRupees(policy.yearlyTotalPremium),
    paymentMode: policy.paymentMode,
    sumAssured: paiseToRupees(policy.sumAssured),
    nomineeName: policy.nomineeName,
    nomineeRelation: policy.nomineeRelation ?? undefined,
    commencementDate: policy.commencementDate,
    maturityDate: policy.maturityDate,
    policyTermMonths: policy.policyTermMonths,
    premiumPaymentTermMonths: policy.premiumPaymentTermMonths,
    branchName: policy.branchName ?? undefined,
    agentName: policy.agentName ?? undefined,
    agentContact: policy.agentContact ?? undefined,
    status: policy.status,
    maturityType: policy.maturityType ?? 'lumpsum',
    maturityFrequency: policy.maturityFrequency ?? undefined,
    maturityAccountDetails: policy.maturityAccountDetails ?? undefined,
    maturityBankName: policy.maturityBankName ?? undefined,
    maturityAccountNo: policy.maturityAccountNo ?? undefined,
    maturityIfsc: policy.maturityIfsc ?? undefined,
    maturityBranchName: policy.maturityBranchName ?? undefined,
    maturityAccountHolder: policy.maturityAccountHolder ?? undefined,
    debitBankName: policy.debitBankName ?? undefined,
    debitAccountNo: policy.debitAccountNo ?? undefined,
    debitIfsc: policy.debitIfsc ?? undefined,
    debitAccountHolder: policy.debitAccountHolder ?? undefined,
    debitBranchName: policy.debitBranchName ?? undefined,
    notes: policy.notes ?? undefined,
  };

  // Pre-fill the next auto-debit with the account used last time.
  const lastDebitAccount = [...payments]
    .reverse()
    .find((p) => p.paymentMethod === 'Auto-debit' && p.paymentSourceName)?.paymentSourceName;

  const debitAccount = debitAccountLabel(policy); // one-time setup on the policy
  const todayIso = isoToday();
  const paid = payments.filter((p) => p.status === 'paid');
  const unpaid = payments.filter((p) => p.status !== 'paid');
  const overdue = unpaid.filter((p) => p.dueDate < todayIso);
  const nextDue = unpaid.find((p) => p.dueDate >= todayIso);
  const sumExpected = (rows: Payment[]) => rows.reduce((s, p) => s + p.expectedAmount, 0);
  const facts: { label: string; value: string; sub: string; danger?: boolean }[] = [
    {
      label: 'Premium',
      value: formatCurrencyPaise(policy.premiumAmount),
      sub: MODE_LABEL[policy.paymentMode] ?? policy.paymentMode,
    },
    {
      label: 'Sum assured',
      value: formatCurrencyPaise(policy.sumAssured),
      sub: `Matures ${formatDate(policy.maturityDate)}`,
    },
    {
      label: 'Next due',
      value: nextDue ? formatDate(nextDue.dueDate) : '—',
      sub: nextDue ? formatCurrencyPaise(nextDue.expectedAmount) : 'No upcoming premium',
    },
    {
      label: 'Overdue',
      value: formatCurrencyPaise(sumExpected(overdue)),
      sub: `${overdue.length} installment(s)`,
      danger: overdue.length > 0,
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="outline" size="icon" aria-label="Back" title="Back (Esc)" onClick={back}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-lg font-semibold leading-tight">{policy.policyNo}</h2>
                <Badge variant={statusVariant(policy.status)}>{statusLabel(policy.status)}</Badge>
              </div>
              <p className="truncate text-sm text-muted-foreground">
                {[policy.policyHolder, policy.companyName, policy.planName].join(' · ')}
              </p>
            </div>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
                Delete policy
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this policy?</AlertDialogTitle>
                <AlertDialogDescription>
                  The policy and its payments move to the Recycle Bin. You can restore them for 90
                  days; after that they are permanently erased.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={onDelete} className="bg-destructive hover:bg-destructive/90">
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t px-4 py-3 lg:grid-cols-4">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {f.label}
              </dt>
              <dd
                className={cn(
                  'mt-0.5 text-lg font-semibold tabular-nums',
                  f.danger && 'text-destructive',
                )}
              >
                {f.value}
              </dd>
              <dd className="truncate text-xs text-muted-foreground tabular-nums">{f.sub}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
        <PolicyFormPage
          mode="edit"
          initial={initial}
          onSaved={() => {
            navigate(`/policies/${id}`); // same page: resets the unsaved-changes flag
            load();
          }}
        />

        {/* Stays in view while the form scrolls. */}
        <Card className="flex max-h-[calc(100vh-6.5rem)] flex-col self-start overflow-hidden lg:sticky lg:top-0">
          <div className="space-y-2.5 border-b px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm">Payment timeline</CardTitle>
              <Button
                variant="outline"
                size="sm"
                className="h-7"
                onClick={() => setBulkOpen(true)}
                disabled={unpaid.length === 0}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark paid up to…
              </Button>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${payments.length ? (paid.length / payments.length) * 100 : 0}%` }}
              />
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {paid.length} of {payments.length} installments paid
            </div>
            {debitAccount && (
              <div className="break-words text-xs">
                <span className="text-muted-foreground">Auto-debit from </span>
                <span className="font-medium">{debitAccount}</span>
              </div>
            )}
          </div>
          <Table wrapperClassName="min-h-0 flex-1" className="[&_td]:px-2 [&_td]:py-2">
            <TableHeader className="sr-only">
              <TableRow>
                <TableHead>Installment</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => {
                const status = effectiveStatus(p.status, p.dueDate, todayIso);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="!pl-4">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium tabular-nums">
                        <span className="whitespace-nowrap">{formatDate(p.dueDate)}</span>
                        {statusBadge(status)}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        #{p.installmentNo}
                        {status === 'paid' &&
                          ` · Paid ${formatDate(p.paidDate)} · ${p.paymentMethod ?? '—'}`}
                      </div>
                      {p.paymentSourceName && (
                        <div className="break-words text-xs font-medium">{p.paymentSourceName}</div>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                      {formatCurrencyPaise(p.expectedAmount)}
                    </TableCell>
                    <TableCell className="w-px !pr-4 text-right">
                      {status !== 'paid' && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2"
                          onClick={() => {
                            setMarkDefault(p.expectedAmount / 100);
                            setMarkPaymentId(p.id);
                          }}
                        >
                          Mark paid
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      </div>

      <MarkPaidDialog
        paymentId={markPaymentId}
        defaultAmount={markDefault}
        defaultDebitAccount={debitAccount ?? lastDebitAccount}
        autoDebit={Boolean(debitAccount)}
        onClose={() => setMarkPaymentId(null)}
        onSaved={() => load(true)}
      />

      <BulkPayDialog
        open={bulkOpen}
        policyId={id}
        pending={payments as any}
        defaultDebitAccount={debitAccount ?? lastDebitAccount}
        autoDebit={Boolean(debitAccount)}
        onClose={() => setBulkOpen(false)}
        onSaved={() => load(true)}
      />
    </div>
  );
};
