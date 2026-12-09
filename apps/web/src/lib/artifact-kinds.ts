// Lists of figures, not drafts: nothing in them waits for approval, so they are never counted as ready for review.
export const FIGURE_KINDS = new Set(["backlink_list"]);
export const isReference = (kind: string, status: string) => status === "pending_review" && FIGURE_KINDS.has(kind);
