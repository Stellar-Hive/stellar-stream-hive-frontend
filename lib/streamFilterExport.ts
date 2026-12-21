import { filterStreams, searchStreams, streamsToCsv, type StreamFilter } from "./streamList";
import type { Stream } from "@/types";

export interface FilteredExportResult {
  csv: string;
  exportedCount: number;
  isPartialDataset: boolean;
  notice: string | null;
}

export function exportVisibleFilteredStreams(
  loadedStreams: readonly Stream[],
  options: { filter: StreamFilter; query: string; totalAvailable?: number }
): FilteredExportResult {
  const byStatus = filterStreams([...loadedStreams], options.filter);
  const visible = searchStreams(byStatus, options.query);
  const isPartialDataset = options.totalAvailable !== undefined && loadedStreams.length < options.totalAvailable;
  const notice = isPartialDataset
    ? `Filtering applies to ${loadedStreams.length} of ${options.totalAvailable} total streams.`
    : null;

  return {
    csv: streamsToCsv(visible),
    exportedCount: visible.length,
    isPartialDataset,
    notice,
  };
}
