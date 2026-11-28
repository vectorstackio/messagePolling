import mongoose, {
  Schema,
  type Model,
  type InferSchemaType,
} from "mongoose";

const PupilPlacementSchema = new Schema(
  {
    Id: String,
    Placement__c: String,
    Pupil__c: String,
  },
  {
    timestamps: true,
    collection: "pupilplacements",
    autoIndex: false,
    autoCreate: false,
  },
);

export type PupilPlacementDocument = InferSchemaType<
  typeof PupilPlacementSchema
>;

export const PupilPlacementModel: Model<PupilPlacementDocument> =
  (mongoose.models.PupilPlacements as
    | Model<PupilPlacementDocument>
    | undefined) ??
  mongoose.model<PupilPlacementDocument>(
    "PupilPlacements",
    PupilPlacementSchema,
  );
