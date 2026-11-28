import mongoose, {
  Schema,
  type Model,
  type InferSchemaType,
} from "mongoose";

const RoomSchema = new Schema(
  {
    id: String,
    membersCount: Number,
    type: String,
    isParentNode: Boolean,
    isVisible: Boolean,
    placementId: String,
    parentId: String,
    isSelected: Boolean,
    isStandalone: Boolean,

    memberIds: {
      type: [String],
      default: undefined,
    },
  },
  {
    timestamps: true,
    collection: "rooms",
    autoIndex: false,
    autoCreate: false,
  },
);

export type RoomDocument = InferSchemaType<
  typeof RoomSchema
>;

export const RoomModel: Model<RoomDocument> =
  (mongoose.models.Room as
    | Model<RoomDocument>
    | undefined) ??
  mongoose.model<RoomDocument>(
    "Room",
    RoomSchema,
  );
