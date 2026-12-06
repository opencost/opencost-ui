import client from "./api-client";
import {
  parseAssetsResponse,
  parseCarbonResponse,
  type Asset,
  type CarbonByAsset,
} from "~/lib/assets-api";
import { parseFilters } from "~/lib/legacy-util";

const CACHE_TTL_MS = 30_000;

/**
 * Carbon estimates are optional, so a slow or stalled `/assets/carbon` must not
 * hold back the assets. After this long the assets show without carbon.
 */
export const CARBON_TIMEOUT_MS = 30_000;

export interface AssetFetchOptions {
  accumulate?: boolean;
  includeIdle?: boolean;
  step?: string;
  filters?: { property: string; value: string }[];
}

function buildCacheKey(
  win: string,
  aggregate: string,
  options: AssetFetchOptions,
): string {
  const { accumulate, includeIdle = true, step = "1d", filters } = options;
  const filterKey =
    filters && filters.length > 0
      ? JSON.stringify(
          [...filters].sort(
            (a, b) =>
              a.property.localeCompare(b.property) ||
              a.value.localeCompare(b.value),
          ),
        )
      : "";
  return `${win}|${aggregate}|${accumulate}|${includeIdle}|${step}|${filterKey}`;
}

const cache = new Map<string, { data: Asset[]; timestamp: number }>();
const inFlight = new Map<string, Promise<Asset[]>>();

class AssetsService {
  async fetchAssets(
    win: string,
    aggregate: string,
    options: AssetFetchOptions = {},
  ): Promise<Asset[]> {
    const key = buildCacheKey(win, aggregate, options);

    const cached = cache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    let promise = inFlight.get(key);
    if (promise) return promise;

    promise = this._doFetch(win, aggregate, options);
    inFlight.set(key, promise);

    try {
      const data = await promise;
      cache.set(key, { data, timestamp: Date.now() });
      return data;
    } finally {
      inFlight.delete(key);
    }
  }

  private async _doFetch(
    win: string,
    aggregate: string,
    options: AssetFetchOptions,
  ): Promise<Asset[]> {
    const {
      accumulate = true,
      includeIdle = true,
      step = "1d",
      filters,
    } = options;

    const params: Record<string, any> = {
      window: win,
      aggregate,
      includeIdle,
      accumulate,
      step,
    };

    if (filters && filters.length > 0) {
      params.filter = parseFilters(filters);
    }

    const [resp, carbon] = await Promise.all([
      client.get("/assets", { params }),
      this._fetchCarbon(win, params.filter),
    ]);
    return parseAssetsResponse(resp.data, carbon);
  }

  /**
   * Fetches carbon estimates for the same window and filter. `/assets/carbon`
   * only exists when OpenCost runs with CARBON_ESTIMATES_ENABLED=true, so any
   * failure, including a timeout, means "no carbon data" rather than an error
   * for the assets.
   */
  private async _fetchCarbon(
    win: string,
    filter: string | undefined,
  ): Promise<CarbonByAsset | null> {
    try {
      const resp = await client.get("/assets/carbon", {
        params: { window: win, filter },
        timeout: CARBON_TIMEOUT_MS,
      });
      return parseCarbonResponse(resp.data);
    } catch {
      return null;
    }
  }
}

export default new AssetsService();
