import { useEffect, useRef, useState } from 'react';
import { RouterProvider, useRouter } from './lib/router';
import { PeriodProvider } from './lib/period';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './components/ui/alert-dialog';
import { Sidebar } from './components/sidebar';
import { Topbar } from './components/topbar';
import { SetupWizard } from './pages/setup-wizard';
import { DashboardPage } from './pages/dashboard';
import { PoliciesPage } from './pages/policies';
import { PolicyFormPage } from './pages/policy-form';
import { PolicyDetailPage } from './pages/policy-detail';
import { PaymentsPage } from './pages/payments';
import { RemindersPage } from './pages/reminders';
import { ValuationPage } from './pages/valuation';
import { RepaymentsPage } from './pages/repayments';
import { MutualFundsPage } from './pages/mutual-funds';
import { MutualFundFormPage } from './pages/mutual-fund-form';
import { MutualFundDetailPage } from './pages/mutual-fund-detail';
import { CalendarPage } from './pages/calendar';
import { CalendarFormPage } from './pages/calendar-form';
import { CalendarDetailPage } from './pages/calendar-detail';
import { SettingsPage } from './pages/settings';
import { Loader2 } from 'lucide-react';

const PageSwitch = () => {
  const { route } = useRouter();
  switch (route.name) {
    case 'dashboard':
      return <DashboardPage />;
    case 'policies':
      return <PoliciesPage />;
    case 'policy-new':
      return <PolicyFormPage mode="create" />;
    case 'policy-detail':
      return <PolicyDetailPage id={route.id} />;
    case 'mutual-funds':
      return <MutualFundsPage />;
    case 'mutual-fund-new':
      return <MutualFundFormPage mode="create" />;
    case 'mutual-fund-detail':
      return <MutualFundDetailPage id={route.id} />;
    case 'calendar':
      return <CalendarPage />;
    case 'calendar-new':
      return <CalendarFormPage mode="create" />;
    case 'calendar-detail':
      return <CalendarDetailPage id={route.id} />;
    case 'payments':
      return <PaymentsPage />;
    case 'reminders':
      return <RemindersPage />;
    case 'valuation':
      return <ValuationPage />;
    case 'repayments':
      return <RepaymentsPage />;
    case 'settings':
      return <SettingsPage />;
  }
};

const SIDEBAR_COLLAPSED_KEY = 'policyhub.sidebarCollapsed';

const Shell = ({ onSetupComplete }: { onSetupComplete: () => void }) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Esc on a detail / form page goes back to the list it was opened from.
  const { route, canGoBack, back } = useRouter();
  const mainRef = useRef<HTMLElement>(null);
  const edited = useRef(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  useEffect(() => {
    edited.current = false;
    const main = mainRef.current;
    if (!main) return;
    const markEdited = () => {
      edited.current = true;
    };
    // Selects, switches and the date picker don't fire native input events.
    const onClick = (e: MouseEvent) => {
      if (
        (e.target as Element).closest(
          '[role="combobox"],[role="switch"],[aria-label="Open calendar"]',
        )
      )
        markEdited();
    };
    main.addEventListener('input', markEdited);
    main.addEventListener('click', onClick, true);
    return () => {
      main.removeEventListener('input', markEdited);
      main.removeEventListener('click', onClick, true);
    };
  }, [route]);

  useEffect(() => {
    if (!canGoBack) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat || e.defaultPrevented) return;
      // An open dialog / dropdown owns Esc.
      if (
        document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="listbox"],[data-radix-popper-content-wrapper]',
        )
      )
        return;
      if (edited.current) setConfirmLeave(true);
      else back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canGoBack, back]);

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <Sidebar collapsed={collapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar sidebarCollapsed={collapsed} onToggleSidebar={toggle} />
        <main ref={mainRef} className="flex-1 overflow-auto bg-background">
          {/* Full-width content. The previous max-w-7xl (1280px) cap
              made wide tables (Payments, Policies, MFs) look cramped
              on big monitors. Removed; pages now fill the available
              viewport between the sidebar and the right edge. */}
          <div className="mx-auto w-full p-6">
            <PageSwitch />
          </div>
        </main>
      </div>
      <AlertDialog open={confirmLeave} onOpenChange={setConfirmLeave}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave this page?</AlertDialogTitle>
            <AlertDialogDescription>
              Changes you haven't saved will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay</AlertDialogCancel>
            <AlertDialogAction onClick={back}>Leave</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* onSetupComplete is unused here but kept for future re-checks */}
      <div className="hidden">{onSetupComplete.name}</div>
    </div>
  );
};

export const App = () => {
  const [setupChecked, setSetupChecked] = useState(false);
  const [setupComplete, setSetupComplete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s: any = await window.policyhub.settings.get();
        if (cancelled) return;
        setSetupComplete(Boolean(s?.setupComplete));
      } catch {
        // ignore; show wizard
      } finally {
        if (!cancelled) setSetupChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!setupChecked) {
    return (
      <div className="flex h-screen w-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!setupComplete) {
    return <SetupWizard onDone={() => setSetupComplete(true)} />;
  }

  return (
    <RouterProvider>
      <PeriodProvider>
        <Shell onSetupComplete={() => setSetupComplete(true)} />
      </PeriodProvider>
    </RouterProvider>
  );
};
