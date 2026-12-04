import { beforeEach, describe, expect, it, vi } from "vitest"

import { upsertUserRooms } from "@/services/roomUpsert.service"

import {
  calculateRoomMemberships,
} from "@/services/roomMembership.service"

import {
  upsertRooms,
} from "@/repositories/room.repository"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

vi.mock("@/services/roomMembership.service")
vi.mock("@/repositories/room.repository")

const mockCalculateMemberships = vi.mocked(
  calculateRoomMemberships,
)

const mockUpsertRooms = vi.mocked(upsertRooms)

const user: AuthenticatedUser = {
  id: "T001",
  firstName: "Test",
  lastName: "Tutor",
  type: "Tutor",
}

const privateRoomId = "T001__P001"
const groupRoomId = "T001__PL001"

describe("upsertUserRooms", () => {
  beforeEach(() => {
    mockCalculateMemberships.mockReset()
    mockUpsertRooms.mockReset()

    mockCalculateMemberships.mockResolvedValue(
      new Map<string, import("@/services/roomMembership.service").RoomMembership>([
        [privateRoomId, { memberIds: ["T001", "P001"], type: "onetoone" }],
        [groupRoomId, { memberIds: ["T001", "P001", "P002"], type: "group" }],
      ]),
    )

    mockUpsertRooms.mockResolvedValue(undefined)
  })

  it("upserts a valid private room", async () => {
    const result = await upsertUserRooms(
      [{ id: privateRoomId }],
      user,
    )

    expect(result).toEqual([privateRoomId])

    expect(mockUpsertRooms).toHaveBeenCalledWith([
      {
        id: privateRoomId,
        memberIds: ["T001", "P001"],
        type: "onetoone",
      },
    ])
  })

  it("upserts a valid group room", async () => {
    await upsertUserRooms(
      [{ id: groupRoomId }],
      user,
    )

    expect(mockUpsertRooms).toHaveBeenCalledWith([
      {
        id: groupRoomId,
        memberIds: ["T001", "P001", "P002"],
        type: "group",
      },
    ])
  })

  it("upserts multiple rooms in a single batch", async () => {
    const result = await upsertUserRooms(
      [
        { id: privateRoomId },
        { id: groupRoomId },
      ],
      user,
    )

    expect(result).toEqual([
      privateRoomId,
      groupRoomId,
    ])

    expect(mockUpsertRooms).toHaveBeenCalledTimes(1)
  })

  it("deduplicates tutor IDs", async () => {
    await upsertUserRooms(
      [
        { id: privateRoomId },
        { id: groupRoomId },
      ],
      user,
    )

    expect(mockCalculateMemberships)
      .toHaveBeenCalledWith(["T001"])
  })

  it("preserves permitted room metadata", async () => {
    await upsertUserRooms(
      [
        {
          id: privateRoomId,
          type: "private",
          isVisible: false,
          membersCount: 0,
        },
      ],
      user,
    )

    expect(mockUpsertRooms).toHaveBeenCalledWith([
      {
        id: privateRoomId,
        isVisible: false,
        membersCount: 0,
        memberIds: ["T001", "P001"],
        type: "onetoone",
      },
    ])
  })

  it("prevents a client changing a group room into a private room", async () => {
    await upsertUserRooms([{ id: groupRoomId, type: "onetoone" }], user)

    expect(mockUpsertRooms).toHaveBeenCalledWith([
      { id: groupRoomId, memberIds: ["T001", "P001", "P002"], type: "group" },
    ])
  })

  it("prevents a client changing a private room into a group room", async () => {
    await upsertUserRooms([{ id: privateRoomId, type: "group" }], user)

    expect(mockUpsertRooms).toHaveBeenCalledWith([
      { id: privateRoomId, memberIds: ["T001", "P001"], type: "onetoone" },
    ])
  })

  it("ignores client-supplied member IDs", async () => {
    await upsertUserRooms(
      [
        {
          id: privateRoomId,
          memberIds: ["UNAUTHORISED_USER"],
        },
      ],
      user,
    )

    expect(mockUpsertRooms).toHaveBeenCalledWith([
      {
        id: privateRoomId,
        memberIds: ["T001", "P001"],
        type: "onetoone",
      },
    ])
  })

  it("strips protected and unknown properties", async () => {
    await upsertUserRooms(
      [
        {
          id: privateRoomId,
          messages: [{ text: "Injected message" }],
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
          _id: "invalid",
          unexpectedProperty: true,
        },
      ],
      user,
    )

    expect(mockUpsertRooms).toHaveBeenCalledWith([
      {
        id: privateRoomId,
        memberIds: ["T001", "P001"],
        type: "onetoone",
      },
    ])
  })

  it("rejects a room without calculated membership", async () => {
    await expect(
      upsertUserRooms(
        [{ id: "T001__P999" }],
        user,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })

    expect(mockUpsertRooms).not.toHaveBeenCalled()
  })

  it("rejects a user who is not a room member", async () => {
    const otherUser: AuthenticatedUser = {
      ...user,
      id: "T999",
    }

    await expect(
      upsertUserRooms(
        [{ id: privateRoomId }],
        otherUser,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })

    expect(mockUpsertRooms).not.toHaveBeenCalled()
  })

  it("rejects the entire batch if one room is forbidden", async () => {
    await expect(
      upsertUserRooms(
        [
          { id: privateRoomId },
          { id: "T001__P999" },
        ],
        user,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })

    expect(mockUpsertRooms).not.toHaveBeenCalled()
  })

  it("allows a pupil to initialise their own room", async () => {
    const pupil: AuthenticatedUser = {
      id: "P001",
      firstName: "Test",
      lastName: "Pupil",
      type: "Pupil",
    }

    const result = await upsertUserRooms(
      [{ id: privateRoomId }],
      pupil,
    )

    expect(result).toEqual([privateRoomId])
  })

  it("prevents a pupil from initialising another pupil's private room", async () => {
    const pupil: AuthenticatedUser = {
      id: "P002",
      firstName: "Test",
      lastName: "Pupil",
      type: "Pupil",
    }

    await expect(
      upsertUserRooms(
        [{ id: privateRoomId }],
        pupil,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })

    expect(mockUpsertRooms).not.toHaveBeenCalled()
  })

  it.each([
    null,
    undefined,
    {},
    [],
    [{ id: "" }],
    [{ id: "invalid-room-id" }],
    [{ id: privateRoomId, membersCount: -1 }],
    [{ id: privateRoomId, isVisible: "true" }],
    [
      { id: privateRoomId },
      { id: privateRoomId },
    ],
  ])("rejects invalid room data: %j", async (data) => {
    await expect(
      upsertUserRooms(data, user),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 400,
    })

    expect(mockCalculateMemberships)
      .not.toHaveBeenCalled()

    expect(mockUpsertRooms).not.toHaveBeenCalled()
  })

  it("rejects batches exceeding the maximum size", async () => {
    const rooms = Array.from(
      { length: 251 },
      (_, index) => ({
        id: `T001__P${index}`,
      }),
    )

    await expect(
      upsertUserRooms(rooms, user),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 400,
    })

    expect(mockCalculateMemberships)
      .not.toHaveBeenCalled()

    expect(mockUpsertRooms).not.toHaveBeenCalled()
  })

  it("propagates membership calculation errors", async () => {
    mockCalculateMemberships.mockRejectedValue(
      new Error("Database unavailable"),
    )

    await expect(
      upsertUserRooms(
        [{ id: privateRoomId }],
        user,
      ),
    ).rejects.toThrow("Database unavailable")

    expect(mockUpsertRooms).not.toHaveBeenCalled()
  })

  it("propagates repository write errors", async () => {
    mockUpsertRooms.mockRejectedValue(
      new Error("Bulk write failed"),
    )

    await expect(
      upsertUserRooms(
        [{ id: privateRoomId }],
        user,
      ),
    ).rejects.toThrow("Bulk write failed")
  })
})
