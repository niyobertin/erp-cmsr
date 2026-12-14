import clsx from 'clsx';

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'block rounded bg-slate-200 motion-safe:animate-pulse motion-reduce:animate-none',
        className,
      )}
    />
  );
}

export function SkeletonTableRows({
  columns,
  rows = 6,
  rowClassName = '',
  cellClassName = '',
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
              <Skeleton className={clsx('h-3.5 max-w-full', width)} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}
