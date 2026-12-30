import { Module } from "@nestjs/common";
import { WorkTrackerController } from "./work-tracker.controller";
import { WorkTrackerService } from "./work-tracker.service";

@Module({
  controllers: [WorkTrackerController],
  providers: [WorkTrackerService],
  exports: [WorkTrackerService],
})
export class WorkTrackerModule {}
