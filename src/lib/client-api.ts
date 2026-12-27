export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string
  ) {
    super(message);
  }
}

export async function requestApi(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.ok) return response;

  const body = (await response.json().catch(() => null)) as {
    error?: string;
    code?: string;
  } | null;
  throw new ApiError(body?.error ?? "Something went wrong. Try again.", body?.code);
}
