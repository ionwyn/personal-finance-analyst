export function getPlaidErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;

  const response = "response" in error ? error.response : undefined;
  if (response && typeof response === "object" && "data" in response) {
    const data = response.data;
    if (data && typeof data === "object" && "error_code" in data) {
      return String(data.error_code);
    }
  }

  if ("error_code" in error) {
    return String(error.error_code);
  }

  return undefined;
}

/** What Plaid says when only the person can fix it, by signing in to their bank again. */
const NEEDS_SIGN_IN = new Set([
  "ACCESS_NOT_GRANTED",
  "INSUFFICIENT_CREDENTIALS",
  "INVALID_CREDENTIALS",
  "INVALID_MFA",
  "ITEM_LOCKED",
  "ITEM_LOGIN_REQUIRED",
  "PASSWORD_RESET_REQUIRED",
  "USER_SETUP_REQUIRED",
]);
export const needsNewSignIn = (code: string | null | undefined) =>
  Boolean(code) && NEEDS_SIGN_IN.has(code!);

export function getPlaidRequestId(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const response = "response" in error ? error.response : undefined;
  if (response && typeof response === "object" && "data" in response) {
    const data = response.data;
    if (data && typeof data === "object" && "request_id" in data) {
      return String(data.request_id);
    }
  }
  return undefined;
}

export function isTransactionsMutationDuringPagination(error: unknown) {
  return getPlaidErrorCode(error) === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION";
}

export function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return String(error);
}
