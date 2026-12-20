const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
const API_BASE_URL = (configuredApiUrl || (process.env.NODE_ENV === "production" ? "" : "http://localhost:3001"))
  .replace(/\/+$/, "");

type RequestOptions = RequestInit;

export async function request<T = unknown>(
  path: string,
  token = "",
  options: RequestOptions = {},
): Promise<T> {
  if (!API_BASE_URL) {
    throw new Error("Hookd API is not configured. Set NEXT_PUBLIC_API_URL in the deployment environment.");
  }

  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", "Bearer " + token);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("Accept", "application/json");

  let response: Response;
  try {
    const requestPath = path.startsWith("/") ? path : "/" + path;
    response = await fetch(API_BASE_URL + requestPath, {
      ...options,
      headers,
      credentials: "include",
    });
  } catch {
    throw new Error("Unable to reach the Hookd API. Check the API service and its URL.");
  }

  if (!response.ok) {
    let message = "Request failed (" + response.status + ").";
    try {
      const payload = await response.json() as { message?: string | string[]; error?: string };
      if (Array.isArray(payload.message)) message = payload.message.join(" ");
      else if (payload.message) message = payload.message;
      else if (payload.error) message = payload.error;
    } catch {
      // Keep the status-based message when the response is not JSON.
    }
    throw new Error(message);
  }

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) return undefined as T;
  return await response.json() as T;
}
