import * as TabsPrimitive from '@radix-ui/react-tabs';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

export const Tabs = TabsPrimitive.Root;

export function TabsList({ children, className }: { children: ReactNode; className?: string }): JSX.Element {
  return <TabsPrimitive.List className={cn('flex flex-wrap items-center gap-1 border-b border-border/70', className)}>{children}</TabsPrimitive.List>;
}

export function TabsTrigger({ value, children, disabled }: { value: string; children: ReactNode; disabled?: boolean }): JSX.Element {
  return (
    <TabsPrimitive.Trigger
      value={value}
      disabled={disabled}
      className={cn(
        'relative -mb-px border-b-2 border-transparent px-3 py-2 text-xs font-medium text-muted-foreground transition',
        'hover:text-foreground data-[state=active]:border-primary data-[state=active]:text-foreground',
        'disabled:cursor-not-allowed disabled:opacity-50',
      )}
    >
      {children}
    </TabsPrimitive.Trigger>
  );
}

export function TabsContent({ value, children }: { value: string; children: ReactNode }): JSX.Element {
  return (
    <TabsPrimitive.Content value={value} className="animate-fade-in pt-5 focus-visible:outline-none">
      {children}
    </TabsPrimitive.Content>
  );
}
