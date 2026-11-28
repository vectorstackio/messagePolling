import mongoose, {
  Schema,
  type Model,
  type InferSchemaType,
} from "mongoose";

const BlockedMessageSchema = new Schema(
  {
    id: String,
    roomId: String,
    senderId: String,
    senderName: String,
    roomName: String,
    type: String,
    position: Number,
    text: String,
    moderatedBy: String,
    status: String,
    previousStatus: String,
    sendStatus: String,
    updatedBy: String,
    badWords: [Schema.Types.Mixed],
    containsNumber: Boolean,
    containsEmail: Boolean,
    containsLink: Boolean,
  },
  {
    timestamps: true,
    collection: "blockedmessages",
    autoIndex: false,
    autoCreate: false,
  },
);

export type BlockedMessageDocument = InferSchemaType<
  typeof BlockedMessageSchema
>;

export const BlockedMessageModel: Model<BlockedMessageDocument> =
  (mongoose.models.BlockedMessage as
    | Model<BlockedMessageDocument>
    | undefined) ??
  mongoose.model<BlockedMessageDocument>(
    "BlockedMessage",
    BlockedMessageSchema,
  );
