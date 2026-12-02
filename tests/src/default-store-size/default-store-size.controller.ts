import { Controller, Get } from '@nestjs/common';

@Controller()
export class DefaultStoreSizeController {
  private calls = 0;

  @Get('items')
  getItems() {
    return { call: this.calls++ };
  }
}
