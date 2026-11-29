"use client";

import { Pagination } from "@mui/material";

export const LIST_PAGE_SIZE = 10;

export default function ListPagination({ page, total, onPage, pageSize = LIST_PAGE_SIZE }: {
  page: number;
  total: number;
  onPage: (page: number) => void;
  pageSize?: number;
}) {
  if (!total) return null;

  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  const range = first === last ? String(first) : `${first}–${last}`;
  return <div className="list-pagination">
    <span className="pagination-range" aria-live="polite">第 {range} 条，共 {total} 条</span>
    <Pagination
      aria-label="列表分页"
      count={Math.ceil(total / pageSize)}
      page={page}
      shape="rounded"
      size="small"
      onChange={(_event, next) => onPage(next)}
      getItemAriaLabel={(type, number, selected) => {
        if (type === "previous") return "上一页";
        if (type === "next") return "下一页";
        return number ? `${selected ? "当前" : "转到"}第 ${number} 页` : "更多页";
      }}
    />
  </div>;
}
