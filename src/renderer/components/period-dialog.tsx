import { useEffect, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { DateInputDMY } from './ui/date-input-dmy';
import { Label } from './ui/label';
import { usePeriod } from '@/lib/period';
import { formatDate } from '@/lib/utils';
import { toast } from 'sonner';

// Topbar button + Alt+F2 shortcut for the app-wide period.
export const PeriodDialog = () => {
  const { from, to, setFrom, setTo } = usePeriod();
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState('');
  const [draftTo, setDraftTo] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.key !== 'F2') return;
      e.preventDefault();
      if (document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    setDraftFrom(from);
    setDraftTo(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const apply = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom);
    setTo(nextTo);
    setOpen(false);
  };

  return (
    <>
      <Button size="sm" variant="outline" title="Change period (Alt+F2)" onClick={() => setOpen(true)}>
        <CalendarRange className="h-4 w-4" />
        {from || to
          ? `${from ? formatDate(from) : 'Start'} – ${to ? formatDate(to) : 'End'}`
          : 'All dates'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Change period</DialogTitle>
            <DialogDescription>
              Applies to Dashboard, Payments, Repayments and the Calendar list and events views.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draftFrom || !draftTo) return toast.error('Enter both dates');
              if (draftFrom > draftTo) return toast.error('From date must be before To date');
              apply(draftFrom, draftTo);
            }}
          >
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="period-from">From</Label>
                <DateInputDMY id="period-from" value={draftFrom} onChange={setDraftFrom} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="period-to">To</Label>
                <DateInputDMY id="period-to" value={draftTo} onChange={setDraftTo} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => apply('', '')}>
                All dates
              </Button>
              <Button type="submit">Apply</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};
