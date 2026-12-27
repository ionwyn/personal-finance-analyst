import type { AxiosInstance } from "axios";

/**
 * A provider SDK's HTTP error carries the whole request: API keys in the headers,
 * access tokens in the body or the address. Anything that prints the error,
 * including Next.js itself when a route throws, would write those to the logs.
 * This copy keeps only what the app reads.
 */
export class ProviderRequestError extends Error {
  readonly code?: string;
  readonly response?: { status?: number; data?: Record<string, unknown> };

  constructor(error: unknown) {
    const source = (error ?? {}) as {
      message?: string;
      code?: string;
      response?: { status?: number; data?: unknown };
    };
    super(source.message ?? "Provider request failed");
    this.name = "ProviderRequestError";
    this.code = source.code;

    if (source.response) {
      this.response = { status: source.response.status, data: pick(source.response.data) };
    }
  }
}

const SAFE_FIELDS = ["error_code", "error_type", "error_message", "request_id"];

function pick(data: unknown) {
  if (!data || typeof data !== "object") return undefined;
  const source = data as Record<string, unknown>;
  return Object.fromEntries(
    SAFE_FIELDS.filter((field) => field in source).map((field) => [field, source[field]])
  );
}

export function stripRequestFromErrors(client: AxiosInstance) {
  client.interceptors.response.use(undefined, (error: unknown) =>
    Promise.reject(new ProviderRequestError(error))
  );
  return client;
}

/**
 * For SDKs that don't accept an HTTP client. SnapTrade puts the user's secret in
 * the address, and its errors keep the address, so it is cut off on the way out.
 */
export function withSafeErrors<T extends object>(client: T): T {
  return new Proxy(client, {
    get(target, group) {
      const api = Reflect.get(target, group);
      if (!api || typeof api !== "object") return api;

      return new Proxy(api, {
        get(apiTarget, name) {
          const method = Reflect.get(apiTarget, name);
          if (typeof method !== "function") return method;

          return async (...args: unknown[]) => {
            try {
              return await method.apply(apiTarget, args);
            } catch (error) {
              scrubRequest(error);
              throw error;
            }
          };
        },
      });
    },
  });
}

function scrubRequest(error: unknown) {
  if (!error || typeof error !== "object") return;
  const target = error as { url?: unknown; config?: unknown; request?: unknown };
  if (typeof target.url === "string") target.url = target.url.split("?")[0];
  delete target.config;
  delete target.request;
  if ("response" in target) delete target.response;
}
