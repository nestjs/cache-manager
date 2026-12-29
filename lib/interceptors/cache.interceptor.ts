import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  NestInterceptor,
  Optional,
  StreamableFile,
} from '@nestjs/common';
import { SSE_METADATA } from '@nestjs/common/constants.js';
import { HttpAdapterHost, Reflector } from '@nestjs/core';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import {
  CACHE_KEY_METADATA,
  CACHE_MANAGER,
  CACHE_TTL_METADATA,
} from '../cache.constants.js';
import { CacheKeyFactory, CacheTTLFactory } from '../decorators/index.js';

const isCacheKeyFactory = (
  value: string | CacheKeyFactory | undefined,
): value is CacheKeyFactory => typeof value === 'function';

const isCacheTTLFactory = (
  value: number | CacheTTLFactory | null,
): value is CacheTTLFactory => typeof value === 'function';

const isNil = (value: unknown): value is null | undefined => value == null;

/**
 * Whether the router streams this value instead of serializing it: a web
 * `Response`, or an async iterable that is not also a thenable. It can only be
 * read once, so a cached one has nothing left to send.
 */
const isStreamingBody = (value: any): boolean =>
  (typeof value?.[Symbol.asyncIterator] === 'function' &&
    typeof value.then !== 'function') ||
  Object.prototype.toString.call(value) === '[object Response]';

/**
 * @see [Caching](https://docs.nestjs.com/techniques/caching)
 *
 * @publicApi
 */
@Injectable()
export class CacheInterceptor implements NestInterceptor {
  @Optional()
  @Inject()
  protected readonly httpAdapterHost!: HttpAdapterHost;

  protected allowedMethods = ['GET'];

  constructor(
    @Inject(CACHE_MANAGER) protected readonly cacheManager: any,
    protected readonly reflector: Reflector,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    if (this.reflector.get(SSE_METADATA, context.getHandler())) {
      return next.handle();
    }
    const key = await this.trackBy(context);
    const ttlValueOrFactory: number | CacheTTLFactory | null =
      this.reflector.get(CACHE_TTL_METADATA, context.getHandler()) ??
      this.reflector.get(CACHE_TTL_METADATA, context.getClass()) ??
      null;

    if (!key) {
      return next.handle();
    }
    try {
      const value = await this.cacheManager.get(key);
      this.setHeadersWhenHttp(context, value);

      if (!isNil(value)) {
        return of(value);
      }
      const ttl = isCacheTTLFactory(ttlValueOrFactory)
        ? await ttlValueOrFactory(context)
        : ttlValueOrFactory;

      return next.handle().pipe(
        tap(async response => {
          if (response instanceof StreamableFile || isStreamingBody(response)) {
            return;
          }

          const args = [key, response];
          if (!isNil(ttl)) {
            args.push(ttl);
          }

          try {
            await this.cacheManager.set(...args);
          } catch (err) {
            Logger.error(
              `An error has occurred when inserting "key: ${key}", "value: ${response}"`,
              (err as Error).stack,
              'CacheInterceptor',
            );
          }
        }),
      );
    } catch {
      return next.handle();
    }
  }

  protected trackBy(
    context: ExecutionContext,
  ): Promise<string | undefined | null> | string | undefined | null {
    const httpAdapter = this.httpAdapterHost.httpAdapter;
    // An HTTP app can also run handlers of other contexts (GraphQL, microservices,
    // gateways), which have no HTTP request to build a key from.
    const isHttpContext =
      context.getType() === 'http' &&
      httpAdapter &&
      !!httpAdapter.getRequestMethod;
    const cacheMetadataOrFactory: string | CacheKeyFactory | undefined =
      this.reflector.get(CACHE_KEY_METADATA, context.getHandler()) ?? undefined;

    if (!isHttpContext || cacheMetadataOrFactory) {
      if (isCacheKeyFactory(cacheMetadataOrFactory)) {
        const cacheKey = cacheMetadataOrFactory(context);
        return cacheKey;
      } else {
        return cacheMetadataOrFactory;
      }
    }

    const request = context.getArgByIndex(0);
    if (!this.isRequestCacheable(context)) {
      return undefined;
    }
    return httpAdapter.getRequestUrl(request);
  }

  protected isRequestCacheable(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    return this.allowedMethods.includes(req.method);
  }

  protected setHeadersWhenHttp(context: ExecutionContext, value: any): void {
    if (context.getType() !== 'http' || !this.httpAdapterHost) {
      return;
    }
    const { httpAdapter } = this.httpAdapterHost;
    if (!httpAdapter) {
      return;
    }
    const response = context.switchToHttp().getResponse();
    httpAdapter.setHeader(response, 'X-Cache', isNil(value) ? 'MISS' : 'HIT');
  }
}
