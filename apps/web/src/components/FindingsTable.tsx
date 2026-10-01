"use client";

import * as React from "react";
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

type Finding = {
  id: string;
  pillar: string;
  severity: string;
  finding_type: string;
  first_seen_at: Date;
};

const columns: ColumnDef<Finding>[] = [
  {
    accessorKey: "pillar",
    header: "Pillar",
    cell: ({ row }) => <Badge variant="outline">{row.getValue("pillar")}</Badge>,
  },
  {
    accessorKey: "severity",
    header: "Severity",
    cell: ({ row }) => {
      const severity = row.getValue("severity") as string;
      const variant =
        severity === 'critical' || severity === 'error' ? 'destructive' :
        severity === 'high' || severity === 'warning' ? 'secondary' : 'outline';
      return <Badge variant={variant}>{severity}</Badge>;
    },
  },
  {
    accessorKey: "finding_type",
    header: "Finding Type",
    cell: ({ row }) => <span className="font-medium">{row.getValue("finding_type")}</span>,
  },
  {
    accessorKey: "first_seen_at",
    header: "Date",
    cell: ({ row }) => {
      const date = row.getValue("first_seen_at") as Date;
      // toLocaleDateString() with no locale arg uses the runtime's default
      // locale - the server (en-US, "9/30/2026") and a browser set to a
      // different locale (e.g. "30/9/2026") then disagree, which React
      // flags as a hydration mismatch on every page load. Pin an explicit
      // locale so server and client always render the same string.
      return <span className="text-gray-500 text-sm">{new Date(date).toLocaleDateString("en-US")}</span>;
    },
  },
];

interface FindingsTableProps {
  data: Finding[];
}

export function FindingsTable({ data }: FindingsTableProps) {
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                return (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows?.length ? (
            table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() && "selected"}
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={columns.length} className="h-24 text-center text-gray-500">
                No open findings.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
