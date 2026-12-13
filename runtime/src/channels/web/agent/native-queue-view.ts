/** UI projection of the public SDK inbox. Never persisted as a host queue. */
export interface NativeQueueItem {
  /** SDK submission ID for queue controls. */
  row_id: number;
  /** Stored timeline row ID, when the public source is still available. */
  source_row_id?: number;
  /** Steering is placed after the current tool round; a follow-up when the run answers. */
  mode: "steer" | "followUp";
  content: string;
  timestamp: string;
  thread_id: number | null;
  source?: string;
  queued_by?: Record<string, string>;
}
