import {
  ApiError,
  createApiClient,
  type ActionName,
  type ActionTransport,
  type ApiClient,
  type ApiResponse,
} from '@shared/index.js';

export type RetryFailureReason = 'network' | 'http_429' | 'http_5xx';

export interface RetryNotice {
  action: string;
  attempt: number;
  maxRetries: number;
  delayMs: number;
  reason: RetryFailureReason;
}

export type RetryListener = (notice: RetryNotice | null) => void;

export interface HttpTransportOptions {
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  delayImpl?: (ms: number) => Promise<void>;
  randomImpl?: () => number;
  onRetryStateChange?: RetryListener;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 400;
const DEFAULT_MAX_DELAY_MS = 4000;

// Actions safe to retry on ambiguous network / HTTP 5xx failures (reads & login).
// Non-idempotent mutations still retry on HTTP 429 (rejected before execution),
// but never blindly retry on ambiguous network/5xx where GAS may have committed.
const NETWORK_AND_5XX_RETRYABLE_ACTIONS = new Set<ActionName>([
  'getSchoolProfile',
  'getSession',
  'listTerms',
  'listStudents',
  'listRoomStudents',
  'listAvailableRooms',
  'listTeachingAssignments',
  'getTeachingAssignmentDetail',
  'getTeachingAssignmentRoster',
  'getAdminDashboard',
  'getConsolidatedExportData',
  'getRoomScoreReport',
  'listAuditLogs',
  'listTeachers',
  'getSignatureDirectory',
  'login',
  'studentLogin',
  'studentGetSession',
  'studentGetScoreView',
  'listStudentAccounts',
]);

interface RetryChannel {
  listeners: Set<RetryListener>;
  activeByInvocation: Map<number, RetryNotice>;
  currentNotice: RetryNotice | null;
}

const retryChannelByClient = new WeakMap<ApiClient, RetryChannel>();

function defaultDelay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function safeNonNegativeNumber(
  value: number | undefined,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, value);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0.5;
  }
  return Math.min(1, Math.max(0, value));
}

function computeBackoffDelayMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  randomImpl: () => number,
): number {
  const capped = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
  const jitterFactor = 0.5 + clamp01(randomImpl()) * 0.5;
  return Math.max(0, Math.round(capped * jitterFactor));
}

function createRetryChannel(externalListener?: RetryListener): RetryChannel {
  const listeners = new Set<RetryListener>();
  if (externalListener) {
    listeners.add(externalListener);
  }
  return {
    listeners,
    activeByInvocation: new Map<number, RetryNotice>(),
    currentNotice: null,
  };
}

function updateChannelState(
  channel: RetryChannel,
  invocationId: number,
  notice: RetryNotice | null,
): void {
  if (notice === null) {
    channel.activeByInvocation.delete(invocationId);
  } else {
    channel.activeByInvocation.set(invocationId, notice);
  }

  let nextNotice: RetryNotice | null = null;
  for (const active of channel.activeByInvocation.values()) {
    nextNotice = active;
  }

  if (nextNotice === null && channel.currentNotice === null) {
    return;
  }
  channel.currentNotice = nextNotice;
  for (const listener of channel.listeners) {
    listener(nextNotice);
  }
}

export function subscribeApiRetry(
  api: ApiClient,
  listener: RetryListener,
): () => void {
  const channel = retryChannelByClient.get(api);
  if (!channel) {
    return () => {};
  }
  channel.listeners.add(listener);
  if (channel.currentNotice !== null) {
    listener(channel.currentNotice);
  }
  return () => {
    channel.listeners.delete(listener);
  };
}

function normalizeOptions(
  fetchOrOptions?: typeof fetch | HttpTransportOptions,
): Required<
  Pick<
    HttpTransportOptions,
    | 'fetchImpl'
    | 'maxRetries'
    | 'baseDelayMs'
    | 'maxDelayMs'
    | 'delayImpl'
    | 'randomImpl'
  >
> & { onRetryStateChange?: RetryListener } {
  const opts: HttpTransportOptions =
    typeof fetchOrOptions === 'function'
      ? { fetchImpl: fetchOrOptions }
      : (fetchOrOptions ?? {});
  return {
    fetchImpl:
      opts.fetchImpl ?? ((input, init) => globalThis.fetch(input, init)),
    maxRetries: Math.floor(
      safeNonNegativeNumber(opts.maxRetries, DEFAULT_MAX_RETRIES),
    ),
    baseDelayMs: safeNonNegativeNumber(opts.baseDelayMs, DEFAULT_BASE_DELAY_MS),
    maxDelayMs: safeNonNegativeNumber(opts.maxDelayMs, DEFAULT_MAX_DELAY_MS),
    delayImpl: opts.delayImpl ?? defaultDelay,
    randomImpl: opts.randomImpl ?? Math.random,
    onRetryStateChange: opts.onRetryStateChange,
  };
}

function isValidApiEnvelope(value: unknown): value is ApiResponse<unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  if (candidate.ok === true) {
    return true;
  }
  if (candidate.ok === false) {
    const err = candidate.error as Record<string, unknown> | undefined;
    return (
      typeof err === 'object' &&
      err !== null &&
      typeof err.code === 'string' &&
      typeof err.message === 'string'
    );
  }
  return false;
}

function buildExhaustedError(
  reason: RetryFailureReason,
  httpStatus?: number,
): ApiError {
  if (reason === 'http_429') {
    return new ApiError(
      'INTERNAL_ERROR',
      'ขณะนี้มีผู้เข้าใช้งานพร้อมกันจำนวนมาก กรุณารอสักครู่แล้วลองใหม่อีกครั้ง (429)',
    );
  }
  if (reason === 'http_5xx') {
    const suffix =
      httpStatus !== undefined && httpStatus >= 500 ? ` (${httpStatus})` : '';
    return new ApiError(
      'INTERNAL_ERROR',
      `เซิร์ฟเวอร์ขัดข้องชั่วคราว กรุณารอสักครู่แล้วลองใหม่อีกครั้ง${suffix}`,
    );
  }
  return new ApiError(
    'INTERNAL_ERROR',
    'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
  );
}

function canRetryAction(
  action: ActionName,
  reason: RetryFailureReason,
): boolean {
  if (reason === 'http_429') {
    return true;
  }
  return NETWORK_AND_5XX_RETRYABLE_ACTIONS.has(action);
}

function createHttpTransportWithChannel(
  webAppUrl: string,
  fetchOrOptions?: typeof fetch | HttpTransportOptions,
): { transport: ActionTransport; channel: RetryChannel } {
  const {
    fetchImpl,
    maxRetries,
    baseDelayMs,
    maxDelayMs,
    delayImpl,
    randomImpl,
    onRetryStateChange,
  } = normalizeOptions(fetchOrOptions);
  const channel = createRetryChannel(onRetryStateChange);
  let nextInvocationId = 1;

  const transport: ActionTransport = {
    async invoke(action, payload) {
      const invocationId = nextInvocationId;
      nextInvocationId += 1;
      const requestBody = JSON.stringify({ action, payload });

      try {
        for (let attempt = 0; ; attempt += 1) {
          let transientReason: RetryFailureReason | null = null;
          let transientStatus: number | undefined;

          try {
            const response = await fetchImpl(webAppUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'text/plain;charset=utf-8',
              },
              body: requestBody,
            });

            if (!response.ok) {
              if (response.status === 429) {
                transientReason = 'http_429';
                transientStatus = response.status;
              } else if (response.status >= 500) {
                transientReason = 'http_5xx';
                transientStatus = response.status;
              } else {
                throw new ApiError(
                  'INTERNAL_ERROR',
                  `การเชื่อมต่อเซิร์ฟเวอร์ล้มเหลว (${response.status})`,
                );
              }
            } else {
              let parsed: unknown;
              try {
                parsed = await response.json();
              } catch {
                // GAS occasionally responds with an HTML overload/throttle page on HTTP 200.
                transientReason = 'http_5xx';
                transientStatus = undefined;
              }

              if (transientReason === null) {
                if (!isValidApiEnvelope(parsed)) {
                  transientReason = 'http_5xx';
                  transientStatus = undefined;
                } else if (!parsed.ok) {
                  throw new ApiError(parsed.error.code, parsed.error.message);
                } else {
                  return parsed.data as never;
                }
              }
            }
          } catch (error) {
            if (error instanceof ApiError) {
              throw error;
            }
            transientReason = 'network';
          }

          const effectiveReason = transientReason ?? 'network';
          if (
            attempt >= maxRetries ||
            !canRetryAction(action, effectiveReason)
          ) {
            throw buildExhaustedError(effectiveReason, transientStatus);
          }

          const retryAttempt = attempt + 1;
          const delayMs = computeBackoffDelayMs(
            retryAttempt,
            baseDelayMs,
            maxDelayMs,
            randomImpl,
          );
          updateChannelState(channel, invocationId, {
            action: String(action),
            attempt: retryAttempt,
            maxRetries,
            delayMs,
            reason: effectiveReason,
          });
          await delayImpl(delayMs);
        }
      } finally {
        updateChannelState(channel, invocationId, null);
      }
    },
  };

  return { transport, channel };
}

export function createHttpTransport(
  webAppUrl: string,
  fetchOrOptions?: typeof fetch | HttpTransportOptions,
): ActionTransport {
  return createHttpTransportWithChannel(webAppUrl, fetchOrOptions).transport;
}

export function createHttpApiClient(
  webAppUrl: string,
  fetchOrOptions?: typeof fetch | HttpTransportOptions,
): ApiClient {
  const { transport, channel } = createHttpTransportWithChannel(
    webAppUrl,
    fetchOrOptions,
  );
  const client = createApiClient(transport);
  retryChannelByClient.set(client, channel);
  return client;
}
