import { CreateCacheOptions } from 'cache-manager';
import { Keyv, KeyvStoreAdapter } from 'keyv';
import type { Cacheable } from 'cacheable';

/**
 * Interface defining Cache Manager configuration options.
 *
 * @publicApi
 */
export interface CacheManagerOptions extends Omit<
  CreateCacheOptions,
  'stores'
> {
  /**
   * Cache storage manager.  Default is `'memory'` (in-memory store).  See
   * [Different stores](https://docs.nestjs.com/techniques/caching#different-stores)
   * for more info.
   */
  stores?: Keyv | KeyvStoreAdapter | Cacheable | (Keyv | KeyvStoreAdapter)[];
  /**
   * Cache storage namespace, default is `keyv`.
   * This is a global configuration that applies to all `KeyvStoreAdapter` instances.
   */
  namespace?: string;
  /**
   * Default time to live in milliseconds.
   * This is the maximum duration an item can remain in the cache before being removed.
   * A numeric string, such as the value of an environment variable, is converted to a
   * number. Any other string is passed on to `stores`, as some of them also read
   * values like `"1h"`. Without `stores`, it logs a warning and is ignored.
   */
  ttl?: number;
  /**
   * Optional. If refreshThreshold is set, the TTL will be checked after retrieving a value from the cache.
   * If the remaining TTL is less than the refreshThreshold, the system will update the value asynchronously.
   */
  refreshThreshold?: number;
  /**
   * Maximum number of entries kept by the default in-memory store, used when
   * `stores` isn't set. When the limit is reached, adding a new entry removes the
   * oldest one. Default is `5000`. Set it to `0` or `Infinity` for no limit. Any
   * other value that isn't a non-negative integer logs a warning and uses the
   * default.
   *
   * Has no effect when `stores` is set: configure the size limit on those stores
   * instead (for example `lruSize` of `KeyvCacheableMemory` from `cacheable`).
   */
  max?: number;
  /**
   * Default is false.
   * If set to true, the system will not block when using multiple stores.
   * For more information on how this affects function types, visit [documentation](https://www.npmjs.com/package/cache-manager#options).
   */
  nonBlocking?: boolean;
}
