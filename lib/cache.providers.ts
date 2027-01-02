import { Logger, Provider } from '@nestjs/common';
import { createCache } from 'cache-manager';
import type { Cacheable } from 'cacheable';
import Keyv, { type KeyvStoreAdapter } from 'keyv';
import { CACHE_MANAGER } from './cache.constants.js';
import { MODULE_OPTIONS_TOKEN } from './cache.module-definition.js';
import { CacheManagerOptions } from './interfaces/cache-manager.interface.js';
import { BoundedMap } from './stores/bounded-map.js';

/**
 * Default maximum number of entries in the default in-memory store.
 */
const DEFAULT_MAX_SIZE = 5000;

function isCacheable(store: any): store is Cacheable {
  return (
    store &&
    typeof store === 'object' &&
    'primary' in store &&
    'secondary' in store &&
    'nonBlocking' in store
  );
}

function isKeyvInstance(store: unknown): store is Keyv {
  // Store adapters built on hookified >= 3.2 (such as the @keyv/* 6.2 adapters)
  // have `hooks` and `stats` too, so also check for `ttl`, which only Keyv
  // instances have. Keyv 5.0 and 5.1 have no `ttl` but keep their store in
  // `opts.store`; Keyv 6 instances have no `opts`.
  return (
    !!store &&
    typeof store === 'object' &&
    'hooks' in store &&
    'stats' in store &&
    ('ttl' in store || 'store' in Object((store as { opts?: unknown }).opts)) &&
    typeof (store as Keyv).get === 'function' &&
    typeof (store as Keyv).set === 'function' &&
    typeof (store as Keyv).delete === 'function' &&
    typeof (store as Keyv).clear === 'function' &&
    typeof (store as Keyv).disconnect === 'function'
  );
}

function resolveMaxSize(max: number | undefined): number {
  if (max === undefined) {
    return DEFAULT_MAX_SIZE;
  }
  if (max === Infinity || (Number.isInteger(max) && max >= 0)) {
    return max === 0 ? Infinity : max;
  }
  Logger.warn(
    `Invalid "max" cache option: ${String(max)}. Use a non-negative integer, or 0 or Infinity for no limit. ` +
      `Using the default of ${DEFAULT_MAX_SIZE} entries.`,
    'CacheModule',
  );
  return DEFAULT_MAX_SIZE;
}

/**
 * A TTL from an environment variable is a string. Keyv ignores a TTL that isn't
 * a number, so entries would never expire.
 */
function resolveTtl(
  ttl: number | string | undefined,
  hasStores: boolean,
): number | undefined {
  const value = typeof ttl === 'string' ? Number(ttl.trim() || NaN) : ttl;
  if (!Number.isNaN(value)) {
    return value;
  }
  if (hasStores && typeof ttl === 'string' && ttl.trim()) {
    // Stores such as the ones from "cacheable" also read strings like "1h".
    return ttl as unknown as number;
  }
  Logger.warn(
    `Invalid "ttl" cache option: "${ttl}". Use a number of milliseconds. ` +
      'Entries stored without a ttl of their own will never expire.',
    'CacheModule',
  );
  return undefined;
}

/**
 * Replaces the `Map` behind cache-manager's default Keyv store with a
 * `BoundedMap`. The Keyv instance itself (and so how values are stored) stays
 * the same.
 */
function limitDefaultStoreSize(
  cacheManager: ReturnType<typeof createCache>,
  max: number | undefined,
) {
  const maxSize = resolveMaxSize(max);
  if (maxSize === Infinity) {
    return;
  }
  const keyv = (cacheManager as { stores?: Keyv[] }).stores?.[0];
  // Keyv 6, used by cache-manager 8, keeps the `Map` in a memory adapter.
  const defaultStore = keyv?.store instanceof Map ? keyv : keyv?.store;
  if (defaultStore?.store instanceof Map && defaultStore.store.size === 0) {
    const boundedMap = new BoundedMap(maxSize);
    defaultStore.store = boundedMap;
    if (defaultStore.store === boundedMap) {
      return;
    }
  }
  Logger.warn(
    'Could not limit the size of the default in-memory cache store with this version of "cache-manager". ' +
      'Pass a store with a size limit in the "stores" option instead.',
    'CacheModule',
  );
}

/**
 * Creates a CacheManager Provider.
 *
 * @publicApi
 */
export function createCacheManager(): Provider {
  return {
    provide: CACHE_MANAGER,
    useFactory: async (options: CacheManagerOptions) => {
      // With no stores (or an empty array), cache-manager uses its own default store.
      const hasStores = Array.isArray(options.stores)
        ? options.stores.length > 0
        : !!options.stores;
      const ttl = resolveTtl(options.ttl, hasStores);
      const cachingFactory = async (
        store: Keyv | KeyvStoreAdapter | Cacheable,
        options: Omit<CacheManagerOptions, 'stores'>,
      ): Promise<Keyv | Cacheable> => {
        // If it's a Cacheable instance, return it directly to preserve nonBlocking mode
        if (isCacheable(store)) {
          return store;
        }
        if (isKeyvInstance(store)) {
          // Apply the module namespace unless the instance has a custom one
          // ("keyv" is Keyv's default, so it is treated as not set).
          // TTL is not applied here as cache-manager already passes the module ttl on every write.
          if (
            options.namespace &&
            (!store.namespace || store.namespace === 'keyv')
          ) {
            store.namespace = options.namespace;
          }
          return store;
        }
        const keyv = new Keyv({
          store,
          ttl,
          // Keyv overwrites the namespace of the adapter with its own, even with
          // `undefined`, so pass the one the adapter was created with.
          namespace: options.namespace || store.namespace,
        });
        return keyv;
      };

      const stores = Array.isArray(options.stores)
        ? await Promise.all(
            options.stores.map(store => cachingFactory(store, options)),
          )
        : options.stores
          ? [await cachingFactory(options.stores, options)]
          : undefined;

      const cacheManager = stores
        ? createCache({
            ...options,
            ttl,
            stores: stores as Keyv[],
          })
        : createCache({
            ttl,
            refreshThreshold: options.refreshThreshold,
            nonBlocking: options.nonBlocking,
            cacheId: options.cacheId,
          });

      if (!hasStores) {
        limitDefaultStoreSize(cacheManager, options.max);
      }

      // Disconnect in `onApplicationShutdown`, after the HTTP server has closed
      // and after the `onModuleDestroy` phase, where workers drain: work still
      // in flight before that may use the cache.
      (cacheManager as any).onApplicationShutdown = async () => {
        if (!stores) {
          return;
        }
        await Promise.all(stores.map(async store => store.disconnect()));
      };
      return cacheManager;
    },
    inject: [MODULE_OPTIONS_TOKEN],
  };
}
