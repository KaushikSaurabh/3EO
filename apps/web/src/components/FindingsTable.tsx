"use client";

import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";

type Finding = {
  id: string;
  finding_type: string;
  severity: string;
  pillar: "SEO" | "AEO" | "GEO" | "Cross";
  entity_url: string | null;
  first_seen_at: Date;
};

const columnHelper = createColumnHelper<Finding>();

const columns = [
  columnHelper.accessor("severity", {
    header: "Severity",
    cell: (info) => {
      const val = info.getValue();
      let badgeClass = "bg-gray-100 text-gray-800";
      if (val === "critical") badgeClass = "bg-red-100 text-red-800";
      if (val === "high") badgeClass = "bg-orange-100 text-orange-800";
      if (val === "error") badgeClass = "bg-red-100 text-red-800";
      if (val === "warning") badgeClass = "bg-yellow-100 text-yellow-800";
      if (val === "info") badgeClass = "bg-blue-100 text-blue-800";

      return (
        <span className={`px-2 py-1 rounded text-xs font-medium uppercase ${badgeClass}`}>
          {val}
        </span>
      );
    },
  }),
  columnHelper.accessor("pillar", {
    header: "Pillar",
    cell: (info) => <span className="font-semibold">{info.getValue()}</span>,
  }),
  columnHelper.accessor("finding_type", {
    header: "Type",
    cell: (info) => info.getValue(),
  }),
  columnHelper.accessor("entity_url", {
    header: "Entity URL",
    cell: (info) => {
      const val = info.getValue();
      return val ? (
        <div className="max-w-[200px] truncate text-sm" title={val}>
          {val}
        </div>
      ) : (
        <span className="text-gray-400">-</span>
      );
    },
  }),
  columnHelper.accessor("first_seen_at", {
    header: "First Seen",
    cell: (info) => new Date(info.getValue()).toLocaleDateString(),
  }),
];

export function FindingsTable({ data }: { data: Finding[] }) {
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="w-full overflow-x-auto border rounded-md">
      <table className="w-full text-sm text-left">
        <thead className="text-xs text-muted-foreground uppercase bg-muted/50 border-b">
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <th key={header.id} className="px-4 py-3 font-medium">
                  {header.isPlaceholder
                    ? null
                    : flexRender(
                        header.column.columnDef.header,
                        header.getContext()
                      )}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y">
          {table.getRowModel().rows.length ? (
            table.getRowModel().rows.map((row) => (
              <tr key={row.id} className="hover:bg-muted/30 transition-colors">
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-4 py-3">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-muted-foreground">
                No open findings found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}