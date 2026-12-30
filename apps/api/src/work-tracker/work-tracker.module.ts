import { Module } from "@nestjs/common";
import { WorkTrackerController } from "./work-tracker.controller";
import { WorkTrackerService } from "./work-tracker.service";
import { FieldVisitController } from "./field-visit.controller";
import { FieldVisitService } from "./field-visit.service";

@Module({
  controllers: [WorkTrackerController, FieldVisitController],
  providers: [WorkTrackerService, FieldVisitService],
  exports: [WorkTrackerService, FieldVisitService],
})
export class WorkTrackerModule {}
