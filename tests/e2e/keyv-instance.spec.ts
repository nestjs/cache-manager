import KeyvRedis from '@keyv/redis';
import Keyv from 'keyv';
import Keyv6, { KeyvMemoryAdapter } from 'keyv6';
import { createCacheManager } from '../../lib/cache.providers';

describe('Keyv instance detection', () => {
  it('should preserve a foreign Keyv-like instance instead of wrapping it again', async () => {
    const foreignKeyv = {
      opts: { store: new Map() },
      hooks: {},
      stats: {},
      get: vi.fn(),
      set: vi.fn(),
      delete: vi.fn(),
      clear: vi.fn(),
      disconnect: vi.fn(),
    };
    const provider = createCacheManager();
    const cacheManager = await provider.useFactory({
      stores: [foreignKeyv as any],
    });

    expect(cacheManager.stores).toEqual([foreignKeyv]);

    await cacheManager.onApplicationShutdown();

    expect(foreignKeyv.disconnect).toHaveBeenCalledTimes(1);
  });

  it('should preserve a Keyv 6 instance instead of wrapping it again', async () => {
    const keyv = new Keyv6();
    const provider = createCacheManager();
    const cacheManager = await provider.useFactory({
      stores: [keyv],
    });

    expect(cacheManager.stores[0]).toBe(keyv);
  });

  it('should wrap a store adapter that has `hooks` and `stats` in a Keyv instance', async () => {
    // Adapters built on hookified >= 3.2 have both, like Keyv 6's memory adapter.
    const adapter = new KeyvMemoryAdapter(new Map());
    const provider = createCacheManager();
    const cacheManager = await provider.useFactory({
      stores: [adapter],
    });

    expect(cacheManager.stores[0]).toBeInstanceOf(Keyv);
    expect(cacheManager.stores[0].store).toBe(adapter);
  });

  it('should apply module namespace to a Keyv instance', async () => {
    const map = new Map();
    const keyv = new Keyv({ store: map });
    const provider = createCacheManager();
    const cacheManager = await provider.useFactory({
      stores: [keyv],
      namespace: 'test-namespace',
    });

    expect(cacheManager.stores[0].namespace).toBe('test-namespace');

    await cacheManager.set('foo', 'bar');

    expect(map.has('test-namespace:foo')).toBe(true);
    expect(await cacheManager.get('foo')).toBe('bar');
  });

  it('should preserve custom namespace if already defined on Keyv instance', async () => {
    const keyv = new Keyv({ namespace: 'custom-ns' });
    const provider = createCacheManager();
    const cacheManager = await provider.useFactory({
      stores: [keyv],
      namespace: 'module-ns',
    });

    expect(cacheManager.stores[0].namespace).toBe('custom-ns');
  });

  it('should keep the namespace of a store adapter when the module has none', async () => {
    const adapter = new KeyvRedis('redis://localhost:6379', {
      namespace: 'orders',
    });
    const provider = createCacheManager();
    const cacheManager = await provider.useFactory({ stores: [adapter] });

    expect(adapter.namespace).toBe('orders');
    expect(cacheManager.stores[0].namespace).toBe('orders');
  });

  it('should apply the module namespace to a store adapter that has its own', async () => {
    const adapter = new KeyvRedis('redis://localhost:6379', {
      namespace: 'orders',
    });
    const provider = createCacheManager();
    const cacheManager = await provider.useFactory({
      stores: [adapter],
      namespace: 'module-ns',
    });

    expect(adapter.namespace).toBe('module-ns');
    expect(cacheManager.stores[0].namespace).toBe('module-ns');
  });

  it('should not share entries between store adapters with different namespaces', async () => {
    const provider = createCacheManager();
    const [orders, users] = await Promise.all(
      ['orders', 'users'].map(namespace =>
        provider.useFactory({
          stores: [new KeyvRedis('redis://localhost:6379', { namespace })],
        }),
      ),
    );

    try {
      await orders.set('1', 'order');

      expect(await users.get('1')).toBeUndefined();

      await users.set('1', 'user');
      await users.clear();

      expect(await orders.get('1')).toBe('order');
    } finally {
      await orders.clear();
      await users.clear();
      await orders.onApplicationShutdown();
      await users.onApplicationShutdown();
    }
  });
});
