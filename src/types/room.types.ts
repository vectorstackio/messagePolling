import type {
  ValidatedRoomMetadata,
} from "@/validation/room.schema"

export type RoomMetadata = ValidatedRoomMetadata

export interface RoomUpsert extends RoomMetadata {
  memberIds: string[]
  type: "group" | "onetoone"
}

export interface AuthorisedRoom {
  id: string
  type?: string
  placementId?: string
  parentId?: string
}
