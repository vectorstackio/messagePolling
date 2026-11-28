import mongoose, {
  Schema,
  type Model,
  type InferSchemaType,
} from "mongoose";

const MessageSchema = new Schema(
  {
    id: String,
    roomId: String,
    senderId: String,
    senderName: String,
    roomName: String,
    type: String,
    text: String,
    dateTime: Date,
    files: [Schema.Types.Mixed],
    status: String,
    sendStatus: String,
    receivedBy: [String],
    readBy: [String],
    lastFetch: Date,
  },
  {
    timestamps: true,
    collection: "messages",
    autoIndex: false,
    autoCreate: false,
  },
);

export type MessageDocument = InferSchemaType<
  typeof MessageSchema
>;

export const MessageModel: Model<MessageDocument> =
  (mongoose.models.Message as
    | Model<MessageDocument>
    | undefined) ??
  mongoose.model<MessageDocument>(
    "Message",
    MessageSchema,
  );
