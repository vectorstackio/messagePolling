import mongoose, {
  Schema,
  type Model,
  type InferSchemaType,
} from "mongoose";

const ApiSessionSchema = new Schema(
  {
    token: String,
    type: String,
    user: Schema.Types.Mixed,
    authData: [Schema.Types.Mixed],
  },
  {
    timestamps: true,
    collection: "apisessions",
    autoIndex: false,
    autoCreate: false,
  },
);

export type ApiSessionDocument = InferSchemaType<
  typeof ApiSessionSchema
>;

export const ApiSessionModel: Model<ApiSessionDocument> =
  (mongoose.models.ApiSession as
    | Model<ApiSessionDocument>
    | undefined) ??
  mongoose.model<ApiSessionDocument>(
    "ApiSession",
    ApiSessionSchema,
  );
