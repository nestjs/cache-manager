import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CACHE_MANAGER, Cache, CacheModule } from '../../lib/index.js';
import { DefaultStoreSizeModule } from '../src/default-store-size/default-store-size.module.js';

vi.mock('cache-manager', () => import('cache-manager8'));

describe('Default in-memory store size with cache-manager 8', () => {
  let app: INestApplication;
  let cacheManager: Cache;
  let warn: ReturnType<typeof vi.spyOn>;

  const createApp = async (max?: number) => {
    const module = await Test.createTestingModule({
      imports: [
        DefaultStoreSizeModule.withCacheModule(CacheModule.register({ max })),
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();
    cacheManager = app.get(CACHE_MANAGER);
  };

  // Keyv 6 keeps the `Map` in a memory adapter.
  const storeSize = () =>
    (cacheManager.stores[0].store as { store: Map<string, unknown> }).store
      .size;

  beforeEach(() => {
    warn = vi.spyOn(Logger, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    warn.mockRestore();
    await app?.close();
  });

  it('should keep at most 5000 entries by default', async () => {
    await createApp();

    for (let i = 0; i < 5001; i++) {
      await cacheManager.set(`key-${i}`, i);
    }

    expect(storeSize()).toBe(5000);
    expect(await cacheManager.get('key-0')).toBeUndefined();
    expect(await cacheManager.get('key-5000')).toBe(5000);
    expect(warn).not.toHaveBeenCalled();
  });

  it('should keep at most "max" responses cached by the interceptor', async () => {
    await createApp(10);

    for (let i = 0; i < 25; i++) {
      await request(app.getHttpServer()).get(`/items?page=${i}`).expect(200);
    }

    expect(storeSize()).toBe(10);
  });
});
