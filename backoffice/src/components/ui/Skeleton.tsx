import clsx from 'clsx';

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'block rounded-md bg-slate-200 motion-safe:animate-pulse motion-reduce:animate-none',
        className,
      )}
    />
  );
}

export function SkeletonTableRows({
  columns,
  rows = 6,
  rowClassName = 'border-t border-slate-100',
  cellClassName = 'px-3 py-3',
}: {
  columns: readonly string[];
  rows?: number;
  rowClassName?: string;
  cellClassName?: string;
}) {
  return (
    <tbody aria-hidden="true">
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} className={rowClassName}>
          {columns.map((width, column) => (
            <td key={column} className={cellClassName}>
              <Skeleton className={clsx('h-4 max-w-full', width)} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}
