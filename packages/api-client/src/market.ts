import {
  getMarketLocationsRoute, listMarketListingsRoute, listPublicMarketListingsRoute,
  publishMarketListingRoute, removeMarketListingRoute, revealMarketContactRoute,
} from "@plannearby/api-contract";
import type {
  MarketContact, MarketList, MarketLocations, MarketQuery, MarketReceipt, PublicMarketList, PublicMarketQuery, RouteRequest,
} from "@plannearby/api-contract";
import type { ApiClient, ApiResult, RequestOptions } from "./client";

export interface MarketClient {
  getMarketLocations(countryCode: string, options?: RequestOptions): Promise<ApiResult<MarketLocations>>;
  listPublicMarketListings(query: PublicMarketQuery, options?: RequestOptions): Promise<ApiResult<PublicMarketList>>;
  listMarketListings(query: MarketQuery, options?: RequestOptions): Promise<ApiResult<MarketList>>;
  revealMarketContact(id: string, body: RouteRequest<typeof revealMarketContactRoute.input>["body"], options?: RequestOptions): Promise<ApiResult<MarketContact>>;
  publishMarketListing(body: RouteRequest<typeof publishMarketListingRoute.input>["body"], options?: RequestOptions): Promise<ApiResult<MarketReceipt>>;
  removeMarketListing(id: string, body: RouteRequest<typeof removeMarketListingRoute.input>["body"], options?: RequestOptions): Promise<ApiResult<MarketReceipt>>;
}

export function createMarketClient(api: ApiClient): MarketClient {
  return {
    getMarketLocations: (countryCode, options) => api.request(getMarketLocationsRoute, { params: { countryCode } }, options),
    listPublicMarketListings: (query, options) => api.request(listPublicMarketListingsRoute, { query }, options),
    listMarketListings: (query, options) => api.request(listMarketListingsRoute, { query }, options),
    revealMarketContact: (id, body, options) => api.request(revealMarketContactRoute, { params: { id }, body }, options),
    publishMarketListing: (body, options) => api.request(publishMarketListingRoute, { body }, options),
    removeMarketListing: (id, body, options) => api.request(removeMarketListingRoute, { params: { id }, body }, options),
  };
}
