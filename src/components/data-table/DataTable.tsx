import { cn, formatDate, formatNumber } from "@/lib/utils";
import type { LogicalDType, Row } from "@/types/contracts";

/**
 * Tableau de résultats : rendu typé (nombres, dates, booléens, null).
 * Volontairement simple (jeux de résultats bornés par le moteur, 10 000 lignes max).
 */
export function DataTable({
  columns,
  columnTypes,
  rows,
  className,
  compact,
}: {
  columns: string[];
  columnTypes?: Record<string, LogicalDType>;
  rows: Row[];
  className?: string;
  compact?: boolean;
}) {
  if (rows.length === 0) {
    return (
      <p className={cn("px-3 py-6 text-center text-xs text-muted", className)}>
        Aucune ligne pour ce résultat.
      </p>
    );
  }

  const renderCell = (row: Row, column: string) => {
    const value = row[column];
    const type = columnTypes?.[column];
    if (value === null || value === undefined) return <span className="text-muted/60">—</span>;
    if (type === "datetime" || (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)))
      return formatDate(value);
    if (typeof value === "number") return formatNumber(value);
    if (typeof value === "boolean") return value ? "oui" : "non";
    return String(value);
  };

  return (
    <div className={cn("overflow-auto rounded-lg border border-border", className)}>
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-surface-2">
          <tr>
            {columns.map((column) => (
              <th
                key={column}
                className="border-b border-border px-3 py-2 text-left font-semibold text-foreground whitespace-nowrap"
              >
                {column}
                {columnTypes?.[column] ? (
                  <span className="ml-1.5 font-normal text-muted">{columnTypes[column]}</span>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="hover:bg-surface-2/60">
              {columns.map((column) => (
                <td
                  key={column}
                  className={cn(
                    "border-b border-border/60 px-3 whitespace-nowrap",
                    compact ? "py-1" : "py-1.5",
                    typeof row[column] === "number" && "tabular-nums",
                  )}
                >
                  {renderCell(row, column)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
