import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, buildQuery, request } from "./http";

const fetchMock = vi.fn();

function jsonResponse(status: number, data: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    statusText: status >= 400 ? "Bad Request" : "OK",
    headers: { get: () => "application/json" },
    json: async () => data,
    text: async () => JSON.stringify(data),
  } as unknown as Response;
}

function textResponse(status: number, text: string) {
  return {
    status,
    ok: status >= 200 && status < 300,
    statusText: "Server Error",
    headers: { get: () => "text/plain" },
    json: async () => {
      throw new Error("not json");
    },
    text: async () => text,
  } as unknown as Response;
}

describe("api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("omits empty query values and escapes the rest", () => {
    expect(buildQuery({ q: "a b", page: 2, skip: null, empty: "", none: undefined })).toBe(
      "?q=a+b&page=2",
    );
  });

  it("uses the versioned base, query string and credentials", async () => {
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(jsonResponse(200, { ok: true })));
    await expect(request("/things", { query: { q: "hello" } })).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/things?q=hello", {
      method: "GET",
      headers: {},
      body: undefined,
      credentials: "include",
      signal: undefined,
    });
  });

  it("sends JSON bodies with a content type", async () => {
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(jsonResponse(201, { id: "1" })));
    await request("/things", { method: "POST", body: { name: "note" } });
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect(options.headers).toEqual({ "Content-Type": "application/json" });
    expect(options.body).toBe('{"name":"note"}');
  });

  it("treats 204 as an empty response", async () => {
    vi.stubGlobal(
      "fetch",
      fetchMock.mockResolvedValue({ status: 204, headers: { get: () => "" } } as unknown as Response),
    );
    await expect(request("/things/1", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("turns validation details into one readable message", async () => {
    vi.stubGlobal(
      "fetch",
      fetchMock.mockResolvedValue(
        jsonResponse(422, {
          detail: [
            { loc: ["body", "email"], msg: "invalid email" },
            { msg: "missing name" },
            "try again",
          ],
        }),
      ),
    );
    await expect(request("/things")).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      message: "email: invalid email; missing name; try again",
    });
  });

  it("uses a plain-text detail when the server is not JSON", async () => {
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(textResponse(500, "db is down")));
    await expect(request("/things")).rejects.toMatchObject({
      status: 500,
      detail: "db is down",
    });
  });

  it("reports network failures and leaves abort errors alone", async () => {
    vi.stubGlobal("fetch", fetchMock.mockRejectedValue(new Error("offline")));
    await expect(request("/things")).rejects.toMatchObject({
      name: "ApiError",
      status: 0,
      message: "Network error. Check your connection and try again.",
    });

    const abort = new DOMException("Aborted", "AbortError");
    fetchMock.mockRejectedValueOnce(abort);
    await expect(request("/things")).rejects.toBe(abort);
  });

  it("exposes status and detail on ApiError", () => {
    const error = new ApiError(404, "Not found");
    expect(error.status).toBe(404);
    expect(error.detail).toBe("Not found");
  });
});
