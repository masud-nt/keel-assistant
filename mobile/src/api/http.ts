export class ApiError extends Error {
  constructor(
    /** 0 when the server couldn't be reached. */
    public status: number,
    public code?: string,
  ) {
    super(code ? `${status} ${code}` : `HTTP ${status}`);
    this.name = "ApiError";
  }
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Runs a request that is given up when nothing has happened for `ms`. `alive` starts the clock again. */
export async function patiently<T>(ms: number, signal: AbortSignal | undefined, work: (signal: AbortSignal, alive: () => void) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  const abort = () => stop.abort();
  let timer = setTimeout(abort, ms);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(abort, ms);
  };
  signal?.addEventListener("abort", abort);
  try {
    return await work(stop.signal, alive);
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError(0, "network");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/** Turns an answer that isn't a yes into an error that says why. */
export async function refuse(res: Response): Promise<never> {
  const data = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
  throw new ApiError(res.status, data?.error ?? data?.code);
}
