import mongoose, {
  Schema,
  type Model,
  type InferSchemaType,
} from "mongoose";

const PlacementSchema = new Schema(
  {
    Id: String,
    Tutor__c: String,
    Teacher_Tutor_And_Pupil_Access_Active__c: Boolean,
  },
  {
    timestamps: true,
    collection: "placements",
    autoIndex: false,
    autoCreate: false,
  },
);

export type PlacementDocument = InferSchemaType<
  typeof PlacementSchema
>;

export const PlacementModel: Model<PlacementDocument> =
  (mongoose.models.Placements as
    | Model<PlacementDocument>
    | undefined) ??
  mongoose.model<PlacementDocument>(
    "Placements",
    PlacementSchema,
  );
