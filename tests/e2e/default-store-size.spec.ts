import { DynamicModule, INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Server } from 'net';
import request from 'supertest';
import { CACHE_MANAGER, Cache, CacheModule } from '../../lib/index.js';
import { DefaultStoreSizeModule } from '../src/default-store-size/default-store-size.module.js';

describe('Default in-memory store size', () => {
  let app: INestApplication;
  let server: Server;
  let cacheManager: Cache;

  const createApp = async (cacheModule: DynamicModule) => {
    const module = await Test.createTestingModule({
      imports: [DefaultStoreSizeModule.withCacheModule(cacheModule)],
    }).compile();

    app = module.createNestApplication();
    server = app.getHttpServer();
    await app.init();
    cacheManager = app.get(CACHE_MANAGER);
  };

  const storeSize = () =>
    (cacheManager.stores[0].store as Map<string, unknown>).size;

  const requestUniqueUrls = async (count: number) => {
    for (let i = 0; i < count; i++) {
      await request(server).get(`/items?page=${i}`).expect(200);
    }
  };

  afterEach(async () => {
    await app?.close();
  });

  it('should keep at most 5000 entries by default', async () => {
    await createApp(CacheModule.register());

    for (let i = 0; i < 5001; i++) {
      await cacheManager.set(`key-${i}`, i);
    }

    expect(storeSize()).toBe(5000);
    expect(await cacheManager.get('key-0')).toBeUndefined();
    expect(await cacheManager.get('key-1')).toBe(1);
    expect(await cacheManager.get('key-5000')).toBe(5000);
  });

  it('should keep at most "max" responses cached by the interceptor', async () => {
    await createApp(CacheModule.register({ max: 10 }));

    await requestUniqueUrls(25);

    expect(storeSize()).toBe(10);
    await request(server).get('/items?page=24').expect('X-Cache', 'HIT');
    await request(server).get('/items?page=0').expect('X-Cache', 'MISS');
  });

  it('should keep at most "max" entries when ttl is set and entries have expired', async () => {
    await createApp(CacheModule.register({ max: 10, ttl: 50 }));

    await requestUniqueUrls(25);
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(storeSize()).toBe(10);
  });

  it('should apply "max" with registerAsync()', async () => {
    await createApp(
      CacheModule.registerAsync({
        useFactory: () => ({ max: 10 }),
      }),
    );

    await requestUniqueUrls(25);

    expect(storeSize()).toBe(10);
  });

  it.each([0, Infinity])(
    'should not limit the store when "max" is %s',
    async max => {
      await createApp(CacheModule.register({ max }));

      await requestUniqueUrls(25);

      expect(storeSize()).toBe(25);
    },
  );

  it('should keep values as they were stored', async () => {
    await createApp(CacheModule.register({ max: 10 }));
    class Value {
      constructor(public readonly date: Date) {}
    }

    await cacheManager.set('value', new Value(new Date(0)));
    const value = await cacheManager.get<Value>('value');

    expect(value).toBeInstanceOf(Value);
    expect(value?.date).toBeInstanceOf(Date);
  });

  it('should limit the default store when "stores" is an empty array', async () => {
    await createApp(CacheModule.register({ stores: [], max: 10 }));

    await requestUniqueUrls(25);

    expect(storeSize()).toBe(10);
  });

  it.each([-1, 1.5, NaN, '100'])(
    'should warn and use the default limit for an invalid "max" (%s)',
    async max => {
      const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => {});
      await createApp(CacheModule.register({ max: max as number }));

      for (let i = 0; i < 5001; i++) {
        await cacheManager.set(`key-${i}`, i);
      }

      expect(storeSize()).toBe(5000);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Invalid "max" cache option'),
        'CacheModule',
      );
      warn.mockRestore();
    },
  );
});
