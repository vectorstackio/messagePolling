import mongoose, {
  Schema,
  type Model,
  type InferSchemaType,
} from "mongoose";

const ModerationRecoverySchema = new Schema(
  {
    highlightedText: {
      type: String,
      required: true,
    },

    badWords: {
      type: [String],
      default: [],
    },

    containsNumber: {
      type: Boolean,
      required: true,
    },

    containsEmail: {
      type: Boolean,
      required: true,
    },

    containsLink: {
      type: Boolean,
      required: true,
    },
  },
  {
    _id: false,
  }
)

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
    moderationRecovery: {
      type: ModerationRecoverySchema,
      default: undefined,
      select: false,
    },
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
