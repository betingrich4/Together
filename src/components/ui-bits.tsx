import type { ReactNode } from "react";
import type * as React from "react";

export function Icon({
  name,
  className = "",
  style,
}: {
  name: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return <i className={`fa-solid ${name} ${className}`} style={style} aria-hidden="true" />;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`shimmer rounded-xl ${className}`} aria-hidden="true" />;
}

export function SkeletonGrid({ count = 12 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8"
      role="status"
      aria-label="Loading"
    >
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="aspect-[2/3]" />
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, hint }: { icon: string; title: string; hint?: string | undefined }) {
  return (
    <div className="glass flex flex-col items-center gap-2 px-6 py-10 text-center">
      <Icon name={icon} className="text-2xl text-muted-foreground" />
      <p className="font-medium">{title}</p>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function SectionTitle({ icon, children, right }: { icon: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <Icon name={icon} className="text-primary" />
        {children}
      </h2>
      {right}
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <EmptyState icon="fa-triangle-exclamation" title="Something went wrong" hint={message} />;
}

export function Avatar({ name }: { name: string }) {
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
      {initial}
    </span>
  );
}
