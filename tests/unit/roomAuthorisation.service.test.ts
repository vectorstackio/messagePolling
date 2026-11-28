import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  authoriseRoom,
  authoriseRooms,
} from "@/services/roomAuthorisation.service"

import {
  findAuthorisedRoomIds,
} from "@/repositories/room.repository"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

vi.mock("@/repositories/room.repository")

const mockFindAuthorisedRoomIds = vi.mocked(
  findAuthorisedRoomIds,
)

const user: AuthenticatedUser = {
  id: "P001",
  firstName: "Test",
  lastName: "Pupil",
  type: "Pupil",
}

const privateRoomId = "T001__P001"
const groupRoomId = "T001__PL001"
const unauthorisedRoomId = "T001__P002"

describe("authoriseRooms", () => {
  beforeEach(() => {
    mockFindAuthorisedRoomIds.mockReset()

    mockFindAuthorisedRoomIds.mockResolvedValue([
      privateRoomId,
      groupRoomId,
    ])
  })

  it("authorises a single permitted room", async () => {
    const result = await authoriseRooms(
      [privateRoomId],
      user,
    )

    expect(result).toEqual([privateRoomId])
  })

  it("authorises multiple permitted rooms", async () => {
    const result = await authoriseRooms(
      [privateRoomId, groupRoomId],
      user,
    )

    expect(result).toEqual([
      privateRoomId,
      groupRoomId,
    ])
  })

  it("rejects an unauthorised room", async () => {
    await expect(
      authoriseRooms([unauthorisedRoomId], user),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })
  })

  it("rejects a mixture of permitted and forbidden rooms", async () => {
    await expect(
      authoriseRooms(
        [privateRoomId, unauthorisedRoomId],
        user,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })
  })

  it("rejects requests when no rooms are authorised", async () => {
    mockFindAuthorisedRoomIds.mockResolvedValue([])

    await expect(
      authoriseRooms([privateRoomId], user),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })
  })

  it("rejects an empty room ID array", async () => {
    await expect(
      authoriseRooms([], user),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      statusCode: 400,
    })

    expect(
      mockFindAuthorisedRoomIds,
    ).not.toHaveBeenCalled()
  })

  it.each(["", " ", "   "])(
    "rejects an invalid room ID: '%s'",
    async (roomId) => {
      await expect(
        authoriseRooms([roomId], user),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        statusCode: 400,
      })

      expect(
        mockFindAuthorisedRoomIds,
      ).not.toHaveBeenCalled()
    },
  )

  it("deduplicates requested room IDs", async () => {
    const result = await authoriseRooms(
      [privateRoomId, privateRoomId, groupRoomId],
      user,
    )

    expect(result).toEqual([
      privateRoomId,
      groupRoomId,
    ])

    expect(
      mockFindAuthorisedRoomIds,
    ).toHaveBeenCalledWith(
      [privateRoomId, groupRoomId],
      user.id,
    )
  })

  it("uses the authenticated user's ID", async () => {
    await authoriseRooms([privateRoomId], user)

    expect(
      mockFindAuthorisedRoomIds,
    ).toHaveBeenCalledWith(
      [privateRoomId],
      user.id,
    )
  })

  it("queries the repository only once", async () => {
    await authoriseRooms(
      [privateRoomId, groupRoomId],
      user,
    )

    expect(
      mockFindAuthorisedRoomIds,
    ).toHaveBeenCalledTimes(1)
  })

  it("does not automatically grant Admin access", async () => {
    const admin: AuthenticatedUser = {
      ...user,
      id: "ADMIN001",
      type: "Admin",
    }

    mockFindAuthorisedRoomIds.mockResolvedValue([])

    await expect(
      authoriseRooms([privateRoomId], admin),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })
  })

  it("propagates database errors", async () => {
    mockFindAuthorisedRoomIds.mockRejectedValue(
      new Error("Database unavailable"),
    )

    await expect(
      authoriseRooms([privateRoomId], user),
    ).rejects.toThrow("Database unavailable")
  })
})

describe("authoriseRoom", () => {
  beforeEach(() => {
    mockFindAuthorisedRoomIds.mockReset()

    mockFindAuthorisedRoomIds.mockResolvedValue([
      privateRoomId,
    ])
  })

  it("authorises a permitted room", async () => {
    await expect(
      authoriseRoom(privateRoomId, user),
    ).resolves.toBeUndefined()
  })

  it("rejects a forbidden room", async () => {
    await expect(
      authoriseRoom(unauthorisedRoomId, user),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      statusCode: 403,
    })
  })
})
