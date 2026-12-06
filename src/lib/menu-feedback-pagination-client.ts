import type {
  FeedbackCursor,
  FeedbackPaginationMeta,
  FeedbackSummaryStats,
  MenuFeedback,
} from "@/types/database";

export interface ClientFeedbackFilterState {
  tenantId: string;
  rating: string;
  channel: string;
  period: "all" | "24h" | "7d" | "30d";
  search: string;
}

export function deriveFeedbackTailCursor(
  list: Pick<MenuFeedback, "id" | "created_at">[]
): FeedbackCursor | null {
  if (!Array.isArray(list) || list.length === 0) return null;
  const tail = list[list.length - 1];
  if (!tail?.id || !tail?.created_at) return null;
  return { createdAt: tail.created_at, id: tail.id };
}

export function buildClientFeedbackSearchParams(
  filters: ClientFeedbackFilterState,
  options?: {
    page?: number;
    pageSize?: number;
    cursor?: FeedbackCursor | null;
    cutoffIso?: string | null;
    deleteId?: string;
  }
): URLSearchParams {
  const qs = new URLSearchParams();
  if (options?.deleteId) {
    qs.set("id", options.deleteId);
  }
  if (typeof options?.page === "number") {
    qs.set("page", String(options.page));
  }
  if (typeof options?.pageSize === "number") {
    qs.set("pageSize", String(options.pageSize));
  }
  if (options?.cursor?.createdAt && options?.cursor?.id) {
    qs.set("cursorCreatedAt", options.cursor.createdAt);
    qs.set("cursorId", options.cursor.id);
  }
  if (
    options?.cutoffIso &&
    filters.period !== "all"
  ) {
    qs.set("cutoffIso", options.cutoffIso);
  }
  if (filters.tenantId && filters.tenantId !== "all") {
    qs.set("tenantId", filters.tenantId);
  }
  if (filters.rating && filters.rating !== "all") {
    qs.set("rating", filters.rating);
  }
  if (filters.channel && filters.channel !== "all") {
    qs.set("channel", filters.channel);
  }
  if (filters.period && filters.period !== "all") {
    qs.set("period", filters.period);
  }
  if (filters.search.trim().length > 0) {
    qs.set("q", filters.search.trim());
  }
  return qs;
}

export function applyFetchedFeedbackPageState(params: {
  prevList: MenuFeedback[];
  incomingRows: MenuFeedback[];
  append: boolean;
  requestedPage: number;
  pageSize: number;
  responsePagination?: Partial<FeedbackPaginationMeta> | null;
  responseSummary?: FeedbackSummaryStats | null;
  responseStatsAvailable?: boolean;
}): {
  feedbackList: MenuFeedback[];
  statsAvailable: boolean;
  summary: FeedbackSummaryStats | null;
  pagination: FeedbackPaginationMeta;
} {
  const {
    prevList,
    incomingRows,
    append,
    requestedPage,
    pageSize,
    responsePagination,
    responseSummary,
    responseStatsAvailable,
  } = params;

  let feedbackList: MenuFeedback[];
  if (append) {
    const seen = new Set(prevList.map((item) => item.id));
    feedbackList = [
      ...prevList,
      ...incomingRows.filter((item) => !seen.has(item.id)),
    ];
  } else {
    feedbackList = incomingRows.slice();
  }

  const statsAvailable = Boolean(responseStatsAvailable && responseSummary);
  const summary = statsAvailable ? (responseSummary ?? null) : null;

  const totalCount =
    typeof responsePagination?.totalCount === "number"
      ? responsePagination.totalCount
      : summary
        ? Number(summary.total_count ?? 0)
        : null;

  const hasMore =
    typeof responsePagination?.hasMore === "boolean"
      ? responsePagination.hasMore
      : typeof totalCount === "number"
        ? feedbackList.length < totalCount
        : incomingRows.length === pageSize;

  const tailCursor = deriveFeedbackTailCursor(feedbackList);
  const nextCursor = hasMore
    ? responsePagination?.nextCursor ?? tailCursor
    : null;

  const totalPages =
    typeof totalCount === "number"
      ? Math.max(1, Math.ceil(totalCount / pageSize))
      : null;

  return {
    feedbackList,
    statsAvailable,
    summary,
    pagination: {
      page:
        typeof responsePagination?.page === "number"
          ? responsePagination.page
          : requestedPage,
      pageSize:
        typeof responsePagination?.pageSize === "number"
          ? responsePagination.pageSize
          : pageSize,
      totalCount,
      totalPages,
      hasMore,
      nextCursor,
      cutoffIso: responsePagination?.cutoffIso ?? null,
    },
  };
}

export function applyDeletedFeedbackState(params: {
  prevList: MenuFeedback[];
  deletedId: string;
  prevPagination: FeedbackPaginationMeta;
  deleteResponse?: {
    statsAvailable?: boolean;
    summary?: FeedbackSummaryStats | null;
    totalCount?: number | null;
    hasMore?: boolean | null;
    cutoffIso?: string | null;
  } | null;
}): {
  feedbackList: MenuFeedback[];
  statsAvailable: boolean;
  summary: FeedbackSummaryStats | null;
  pagination: FeedbackPaginationMeta;
  shouldReloadFirstPage: boolean;
} {
  const { prevList, deletedId, prevPagination, deleteResponse } = params;
  const feedbackList = prevList.filter((item) => item.id !== deletedId);

  const statsAvailable = Boolean(
    deleteResponse?.statsAvailable && deleteResponse?.summary
  );
  const summary = statsAvailable ? (deleteResponse?.summary ?? null) : null;

  const nextTotalCount =
    typeof deleteResponse?.totalCount === "number"
      ? deleteResponse.totalCount
      : summary
        ? Number(summary.total_count ?? 0)
        : typeof prevPagination.totalCount === "number"
          ? Math.max(0, prevPagination.totalCount - 1)
          : null;

  const shouldReloadFirstPage =
    feedbackList.length === 0 &&
    (nextTotalCount === null || nextTotalCount > 0);

  const tailCursor = deriveFeedbackTailCursor(feedbackList);
  const hasMore =
    feedbackList.length === 0
      ? false
      : typeof deleteResponse?.hasMore === "boolean"
        ? deleteResponse.hasMore
        : typeof nextTotalCount === "number"
          ? feedbackList.length < nextTotalCount
          : prevPagination.hasMore;

  const totalPages =
    typeof nextTotalCount === "number"
      ? Math.max(1, Math.ceil(nextTotalCount / prevPagination.pageSize))
      : null;

  return {
    feedbackList,
    statsAvailable,
    summary,
    pagination: {
      ...prevPagination,
      totalCount: nextTotalCount,
      totalPages,
      hasMore,
      nextCursor: hasMore ? tailCursor : null,
      cutoffIso:
        deleteResponse?.cutoffIso !== undefined
          ? deleteResponse.cutoffIso
          : prevPagination.cutoffIso ?? null,
    },
    shouldReloadFirstPage,
  };
}
