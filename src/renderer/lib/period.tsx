import * as React from 'react';

// App-wide date range (Alt+F2). Shared by Dashboard, Payments, Repayments
// and the Calendar list/events views. ISO yyyy-MM-dd; '' = no bound.
const PeriodContext = React.createContext<{
  from: string;
  to: string;
  setFrom: (iso: string) => void;
  setTo: (iso: string) => void;
} | null>(null);

export const PeriodProvider = ({ children }: { children: React.ReactNode }) => {
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  return (
    <PeriodContext.Provider value={{ from, to, setFrom, setTo }}>{children}</PeriodContext.Provider>
  );
};

export const usePeriod = () => {
  const ctx = React.useContext(PeriodContext);
  if (!ctx) throw new Error('usePeriod must be used inside PeriodProvider');
  return ctx;
};
