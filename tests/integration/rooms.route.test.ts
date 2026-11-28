import { describe, expect, it } from "vitest"
import mongoose from "mongoose"

import { POST } from "@/app/api/v01/rooms/route"

import {
  fixtureIds,
  assertTestEnvironment,
} from "../fixtures/messaging.fixture"

function getDatabase() {
  assertTestEnvironment()

  const database = mongoose.connection.db

  if (!database || database.databaseName !== "messaging_test") {
    throw new Error("Invalid integration test database")
  }

  return database
}

async function getToken(userId: string): Promise<string> {
  const session = await getDatabase()
    .collection("apisessions")
    .findOne({
      "user.Id": userId,
    })

  if (!session || typeof session.token !== "string") {
    throw new Error("Test session not found")
  }

  return session.token
}

function createRequest(
  data: unknown,
  token?: string,
): Request {
  const headers = new Headers({
    "Content-Type": "application/json",
  })

  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  return new Request(
    "http://localhost:3000/api/v01/rooms",
    {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    },
  )
}

describe("POST /api/v01/rooms", () => {
  it("rejects unauthenticated requests", async () => {
    const response = await POST(
      createRequest([
        { id: fixtureIds.privateRoom },
      ]),
    )

    expect(response.status).toBe(401)
  })

  it("rejects invalid authentication tokens", async () => {
    const response = await POST(
      createRequest(
        [{ id: fixtureIds.privateRoom }],
        "invalid-token",
      ),
    )

    expect(response.status).toBe(401)
  })

  it("rejects invalid room data", async () => {
    const token = await getToken(fixtureIds.tutor)

    const response = await POST(
      createRequest(
        [{ id: "invalid-room-id" }],
        token,
      ),
    )

    expect(response.status).toBe(400)
  })

  it("rejects malformed JSON", async () => {
    const token = await getToken(fixtureIds.tutor)

    const request = new Request(
      "http://localhost:3000/api/v01/rooms",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: "{invalid-json",
      },
    )

    const response = await POST(request)

    expect(response.status).toBe(400)
  })

  it("allows a tutor to upsert a private room", async () => {
    const token = await getToken(fixtureIds.tutor)

    const response = await POST(
      createRequest(
        [
          {
            id: fixtureIds.privateRoom,
            type: "private",
          },
        ],
        token,
      ),
    )

    expect(response.status).toBe(200)

    expect(await response.json()).toEqual({
      success: true,
      data: {
        roomIds: [fixtureIds.privateRoom],
        count: 1,
      },
    })

    const room = await getDatabase()
      .collection("rooms")
      .findOne({
        id: fixtureIds.privateRoom,
      })

    expect(room?.memberIds).toEqual([
      fixtureIds.tutor,
      fixtureIds.pupil1,
    ])
  })

  it("creates a group room with all authorised members", async () => {
    const token = await getToken(fixtureIds.tutor)

    const response = await POST(
      createRequest(
        [
          {
            id: fixtureIds.groupRoom,
            type: "group",
          },
        ],
        token,
      ),
    )

    expect(response.status).toBe(200)

    const room = await getDatabase()
      .collection("rooms")
      .findOne({
        id: fixtureIds.groupRoom,
      })

    expect(room?.memberIds).toHaveLength(3)

    expect(room?.memberIds).toEqual(
      expect.arrayContaining([
        fixtureIds.tutor,
        fixtureIds.pupil1,
        fixtureIds.pupil2,
      ]),
    )
  })

  it("allows a pupil to initialise their own private room", async () => {
    const token = await getToken(fixtureIds.pupil1)

    const response = await POST(
      createRequest(
        [{ id: fixtureIds.privateRoom }],
        token,
      ),
    )

    expect(response.status).toBe(200)
  })

  it("allows a pupil to initialise a group room", async () => {
    const token = await getToken(fixtureIds.pupil1)

    const response = await POST(
      createRequest(
        [{ id: fixtureIds.groupRoom }],
        token,
      ),
    )

    expect(response.status).toBe(200)

    const room = await getDatabase()
      .collection("rooms")
      .findOne({
        id: fixtureIds.groupRoom,
      })

    expect(room?.memberIds).toHaveLength(3)
  })

  it("prevents access to another pupil's private room", async () => {
    const token = await getToken(fixtureIds.pupil2)

    const response = await POST(
      createRequest(
        [{ id: fixtureIds.privateRoom }],
        token,
      ),
    )

    expect(response.status).toBe(403)
  })

  it("rejects rooms belonging to inactive placements", async () => {
    const token = await getToken(fixtureIds.tutor)

    const response = await POST(
      createRequest(
        [{ id: fixtureIds.inactiveRoom }],
        token,
      ),
    )

    expect(response.status).toBe(403)

    const room = await getDatabase()
      .collection("rooms")
      .findOne({
        id: fixtureIds.inactiveRoom,
      })

    expect(room).toBeNull()
  })

  it("rejects pupils belonging only to inactive placements", async () => {
    const token = await getToken(fixtureIds.pupil3)

    const response = await POST(
      createRequest(
        [
          {
            id: `${fixtureIds.tutor}__${fixtureIds.pupil3}`,
          },
        ],
        token,
      ),
    )

    expect(response.status).toBe(403)
  })

  it("rejects the entire batch before writing if one room is forbidden", async () => {
    const token = await getToken(fixtureIds.tutor)

    const response = await POST(
      createRequest(
        [
          { id: fixtureIds.groupRoom },
          { id: fixtureIds.inactiveRoom },
        ],
        token,
      ),
    )

    expect(response.status).toBe(403)

    const room = await getDatabase()
      .collection("rooms")
      .findOne({
        id: fixtureIds.groupRoom,
      })

    expect(room).toBeNull()
  })

  it("ignores client-supplied membership", async () => {
    const token = await getToken(fixtureIds.tutor)

    const response = await POST(
      createRequest(
        [
          {
            id: fixtureIds.privateRoom,
            memberIds: ["UNAUTHORISED_USER"],
          },
        ],
        token,
      ),
    )

    expect(response.status).toBe(200)

    const room = await getDatabase()
      .collection("rooms")
      .findOne({
        id: fixtureIds.privateRoom,
      })

    expect(room?.memberIds).toEqual([
      fixtureIds.tutor,
      fixtureIds.pupil1,
    ])
  })

  it("preserves historical embedded messages", async () => {
    const token = await getToken(fixtureIds.tutor)

    const collection = getDatabase().collection("rooms")

    const originalRoom = await collection.findOne({
      id: fixtureIds.privateRoom,
    })

    expect(originalRoom?.messages).toHaveLength(1)

    const response = await POST(
      createRequest(
        [
          {
            id: fixtureIds.privateRoom,
            messages: [],
            isVisible: true,
          },
        ],
        token,
      ),
    )

    expect(response.status).toBe(200)

    const updatedRoom = await collection.findOne({
      id: fixtureIds.privateRoom,
    })

    expect(updatedRoom?.messages).toEqual(
      originalRoom?.messages,
    )

    expect(updatedRoom?.isVisible).toBe(true)
  })

  it("preserves metadata omitted from subsequent updates", async () => {
    const token = await getToken(fixtureIds.tutor)

    const firstResponse = await POST(
      createRequest(
        [
          {
            id: fixtureIds.privateRoom,
            isVisible: false,
            membersCount: 0,
          },
        ],
        token,
      ),
    )

    expect(firstResponse.status).toBe(200)

    const secondResponse = await POST(
      createRequest(
        [{ id: fixtureIds.privateRoom }],
        token,
      ),
    )

    expect(secondResponse.status).toBe(200)

    const room = await getDatabase()
      .collection("rooms")
      .findOne({
        id: fixtureIds.privateRoom,
      })

    expect(room?.isVisible).toBe(false)
    expect(room?.membersCount).toBe(0)
  })

  it("does not create duplicate rooms on sequential upserts", async () => {
    const token = await getToken(fixtureIds.tutor)

    for (let index = 0; index < 3; index++) {
      const response = await POST(
        createRequest(
          [{ id: fixtureIds.groupRoom }],
          token,
        ),
      )

      expect(response.status).toBe(200)
    }

    const count = await getDatabase()
      .collection("rooms")
      .countDocuments({
        id: fixtureIds.groupRoom,
      })

    expect(count).toBe(1)
  })

  it("refreshes membership when placement membership changes", async () => {
    const token = await getToken(fixtureIds.tutor)

    const firstResponse = await POST(
      createRequest(
        [{ id: fixtureIds.groupRoom }],
        token,
      ),
    )

    expect(firstResponse.status).toBe(200)

    await getDatabase()
      .collection("pupilplacements")
      .deleteOne({
        Placement__c: fixtureIds.activePlacement,
        Pupil__c: fixtureIds.pupil2,
      })

    const secondResponse = await POST(
      createRequest(
        [{ id: fixtureIds.groupRoom }],
        token,
      ),
    )

    expect(secondResponse.status).toBe(200)

    const room = await getDatabase()
      .collection("rooms")
      .findOne({
        id: fixtureIds.groupRoom,
      })

    expect(room?.memberIds).toHaveLength(2)

    expect(room?.memberIds).toEqual(
      expect.arrayContaining([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ]),
    )

    expect(room?.memberIds).not.toContain(
      fixtureIds.pupil2,
    )
  })
})
