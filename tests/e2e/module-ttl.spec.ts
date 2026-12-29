import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { KeyvCacheableMemory } from 'cacheable';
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

  it.each(['5s', '', NaN])(
    'should warn about an invalid ttl (%o) and ignore it',
    async ttl => {
      const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => {});
      const cache = await createCache({ ttl });

      await cache.set('key', 'value');

      expect(await expiresOf(cache, 'key')).toBeUndefined();
      expect(await cache.get('key')).toBe('value');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Invalid "ttl" cache option'),
        'CacheModule',
      );
      warn.mockRestore();
    },
  );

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
