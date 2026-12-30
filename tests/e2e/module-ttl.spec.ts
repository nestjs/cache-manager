import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Cacheable, KeyvCacheableMemory } from 'cacheable';
import { Keyv } from 'keyv';
import { Keyv as Keyv6 } from 'keyv6';
import {
  CACHE_MANAGER,
  Cache,
  CacheModule,
  CacheOptions,
} from '../../lib/index.js';

describe('Module TTL', () => {
  let module: TestingModule;

  const createCache = async (options: Record<string, unknown>) => {
    module = await Test.createTestingModule({
      imports: [
        CacheModule.registerAsync({
          useFactory: () => options as CacheOptions,
        }),
      ],
    }).compile();
    return module.get<Cache>(CACHE_MANAGER);
  };

  const expiresOf = async (cache: Cache, key: string) =>
    (await cache.stores[0].getRaw(key))?.expires;

  afterEach(async () => {
    vi.useRealTimers();
    await module?.close();
  });

  describe.each([
    ['the default store', () => undefined],
    ['a Keyv instance', () => [new Keyv()]],
    ['a Keyv 6 instance', () => [new Keyv6()]],
    ['a store adapter', () => [new KeyvCacheableMemory()]],
  ])('with %s', (_, createStores) => {
    it.each([60_000, '60000'])(
      'should let entries expire after a ttl of %o',
      async ttl => {
        const cache = await createCache({ ttl, stores: createStores() });
        const now = Date.now();

        await cache.set('key', 'value');

        const expires = await expiresOf(cache, 'key');
        expect(expires).toBeGreaterThanOrEqual(now + 60_000);
        expect(expires).toBeLessThan(now + 70_000);
      },
    );
  });

  it.each([
    ['a Cacheable instance', () => new Cacheable()],
    ['a cacheable adapter', () => new KeyvCacheableMemory()],
  ])('should keep a ttl such as "1h" for %s', async (_, createStore) => {
    vi.useFakeTimers({ toFake: ['Date'], now: 0 });
    const cache = await createCache({ ttl: '1h', stores: [createStore()] });

    await cache.set('key', 'value');

    vi.setSystemTime(59 * 60_000);
    expect(await cache.get('key')).toBe('value');
    vi.setSystemTime(61 * 60_000);
    expect(await cache.get('key')).toBeUndefined();
  });

  it('should read options from getters', async () => {
    const store = new Keyv();
    class Options {
      get ttl() {
        return '60000';
      }
      get stores() {
        return [store];
      }
    }
    const cache = await createCache(new Options() as Record<string, any>);

    await cache.set('key', 'value');

    expect(await store.get('key')).toBe('value');
    expect(await expiresOf(cache, 'key')).toBeDefined();
  });

  it.each([
    ['5s', 'no stores', undefined],
    ['5s', 'an empty stores array', []],
    ['', 'no stores', undefined],
    ['', 'a store', [new Keyv()]],
    [NaN, 'no stores', undefined],
  ])('should warn about a ttl of %o with %s', async (ttl, _, stores) => {
    const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => {});
    const cache = await createCache({ ttl, stores });

    await cache.set('key', 'value');

    expect(await expiresOf(cache, 'key')).toBeUndefined();
    expect(await cache.get('key')).toBe('value');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Invalid "ttl" cache option'),
      'CacheModule',
    );
    warn.mockRestore();
  });

  it.each([undefined, 0, Infinity])(
    'should not warn when the ttl is %o',
    async ttl => {
      const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => {});
      const cache = await createCache({ ttl });

      await cache.set('key', 'value');

      expect(await cache.get('key')).toBe('value');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    },
  );
});
