import { DynamicModule, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CacheInterceptor } from '../../../lib/index.js';
import { DefaultStoreSizeController } from './default-store-size.controller.js';

@Module({})
export class DefaultStoreSizeModule {
  /**
   * @param cacheModule a `CacheModule.register()` or `CacheModule.registerAsync()` import
   */
  static withCacheModule(cacheModule: DynamicModule): DynamicModule {
    return {
      module: DefaultStoreSizeModule,
      imports: [cacheModule],
      controllers: [DefaultStoreSizeController],
      providers: [{ provide: APP_INTERCEPTOR, useClass: CacheInterceptor }],
    };
  }
}
