import axios, { AxiosInstance, AxiosError } from 'axios';
import { CourierError } from '../CourierAdapter';

// Single internal HTTP client for Boxd. Auth header is `Authorization: Token <token>`
// (literal 'Token', not 'Bearer'). Logs method/path/status/duration — NEVER the token.

const DEFAULT_TIMEOUT_MS = 30_000;

export class BoxdClient {
  private http: AxiosInstance;

  constructor(baseURL: string, private token: string) {
    this.http = axios.create({ baseURL, timeout: DEFAULT_TIMEOUT_MS });
  }

  private headers() {
    return { Authorization: `Token ${this.token}`, 'Content-Type': 'application/json' };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async request<T = any>(method: 'GET' | 'POST', path: string, opts: { params?: unknown; data?: unknown; timeoutMs?: number } = {}): Promise<T> {
    const started = Date.now();
    try {
      const res = await this.http.request<T>({ method, url: path, params: opts.params, data: opts.data, headers: this.headers(), timeout: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS });
      console.log(`[boxd] ${method} ${path} → ${res.status} (${Date.now() - started}ms)`);
      return res.data;
    } catch (err) {
      const ax = err as AxiosError<{ detail?: string }>;
      const status = ax.response?.status ?? null;
      const detail = ax.response?.data?.detail ?? ax.message ?? 'Boxd request failed';
      console.error(`[boxd] ${method} ${path} → ${status ?? 'ERR'} (${Date.now() - started}ms): ${detail}`);
      const retryable = !status || status >= 500 || ax.code === 'ECONNABORTED' || ax.code === 'ETIMEDOUT';
      throw new CourierError(detail, { code: 'BOXD_ERROR', httpStatus: status, retryable, raw: ax.response?.data });
    }
  }

  get<T = unknown>(path: string, params?: unknown) { return this.request<T>('GET', path, { params }); }
  post<T = unknown>(path: string, data?: unknown, timeoutMs?: number) { return this.request<T>('POST', path, { data, timeoutMs }); }
}
