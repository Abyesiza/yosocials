import { Global, Module } from '@nestjs/common';
import { JobQueue } from './job-queue.service.js';

/** Global so any service can send job events without importing the job runners. */
@Global()
@Module({
  providers: [JobQueue],
  exports: [JobQueue],
})
export class JobQueueModule {}
