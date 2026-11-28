import type {
  ValidatedRoomMetadata,
} from "@/validation/room.schema"

export type RoomMetadata = ValidatedRoomMetadata

export interface RoomUpsert extends RoomMetadata {
  memberIds: string[]
}
