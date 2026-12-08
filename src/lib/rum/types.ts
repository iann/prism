export type RumEventKind = 'vital' | 'client';

/** One front-end event from a named wall screen. */
export type RumEvent = {
  /** ISO timestamp. */
  at: string;
  kind: RumEventKind;
  /** Web Vital name (LCP, INP, CLS, FCP, TTFB) or client event name. */
  name: string;
  value?: number;
  rating?: string;
  message?: string;
  path?: string;
  displayId?: string;
  version?: string;
  sessionId?: string;
  metrics?: Record<string, unknown>;
};

export type RumSummary = {
  windowHours: number;
  vitals: Record<string, { p75: number; count: number }>;
  counts: {
    pageLoads: number;
    errors: number;
    layoutShrinks: number;
    sessions: number;
  };
  recent: RumEvent[];
};
