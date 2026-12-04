import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  calculateRoomMemberships,
} from "@/services/roomMembership.service"

import {
  findActivePlacementsByTutorIds,
} from "@/repositories/placement.repository"

import {
  findPupilPlacementsByPlacementIds,
} from "@/repositories/pupilPlacement.repository"

vi.mock("@/repositories/placement.repository")
vi.mock("@/repositories/pupilPlacement.repository")

const mockFindPlacements = vi.mocked(
  findActivePlacementsByTutorIds,
)

const mockFindPupilPlacements = vi.mocked(
  findPupilPlacementsByPlacementIds,
)

describe("calculateRoomMemberships", () => {
  beforeEach(() => {
    mockFindPlacements.mockReset()
    mockFindPupilPlacements.mockReset()

    mockFindPlacements.mockResolvedValue([
      { Id: "PL001", Tutor__c: "T001" },
    ])

    mockFindPupilPlacements.mockResolvedValue([
      { Placement__c: "PL001", Pupil__c: "P001" },
      { Placement__c: "PL001", Pupil__c: "P002" },
    ])
  })

  it("returns an empty map when no tutors are supplied", async () => {
    const result = await calculateRoomMemberships([])

    expect(result.size).toBe(0)
    expect(mockFindPlacements).not.toHaveBeenCalled()
    expect(mockFindPupilPlacements).not.toHaveBeenCalled()
  })

  it("returns an empty map when no active placements exist", async () => {
    mockFindPlacements.mockResolvedValue([])

    const result = await calculateRoomMemberships(["T001"])

    expect(result.size).toBe(0)
    expect(mockFindPupilPlacements).not.toHaveBeenCalled()
  })

  it("creates the correct group room membership", async () => {
    const result = await calculateRoomMemberships(["T001"])

    expect(result.get("T001__PL001")).toEqual({
      memberIds: ["T001",
      "P001",
      "P002",],
      type: "group",
    })
  })

  it("creates the correct private room memberships", async () => {
    const result = await calculateRoomMemberships(["T001"])

    expect(result.get("T001__P001")).toEqual({
      memberIds: ["T001",
      "P001",],
      type: "onetoone",
    })

    expect(result.get("T001__P002")).toEqual({
      memberIds: ["T001",
      "P002",],
      type: "onetoone",
    })

    expect(result.size).toBe(3)
  })

  it("deduplicates tutor IDs before querying", async () => {
    await calculateRoomMemberships([
      "T001",
      "T001",
      "T001",
    ])

    expect(mockFindPlacements).toHaveBeenCalledWith([
      "T001",
    ])

    expect(mockFindPlacements).toHaveBeenCalledTimes(1)
  })

  it("deduplicates pupil memberships", async () => {
    mockFindPupilPlacements.mockResolvedValue([
      { Placement__c: "PL001", Pupil__c: "P001" },
      { Placement__c: "PL001", Pupil__c: "P001" },
    ])

    const result = await calculateRoomMemberships(["T001"])

    expect(result.get("T001__PL001")).toEqual({
      memberIds: ["T001",
      "P001",],
      type: "group",
    })

    expect(result.size).toBe(2)
  })

  it("handles multiple placements for the same tutor", async () => {
    mockFindPlacements.mockResolvedValue([
      { Id: "PL001", Tutor__c: "T001" },
      { Id: "PL002", Tutor__c: "T001" },
    ])

    mockFindPupilPlacements.mockResolvedValue([
      { Placement__c: "PL001", Pupil__c: "P001" },
      { Placement__c: "PL002", Pupil__c: "P001" },
      { Placement__c: "PL002", Pupil__c: "P002" },
    ])

    const result = await calculateRoomMemberships(["T001"])

    expect(result.get("T001__PL001")).toEqual({
      memberIds: ["T001",
      "P001",],
      type: "group",
    })

    expect(result.get("T001__PL002")).toEqual({
      memberIds: ["T001",
      "P001",
      "P002",],
      type: "group",
    })

    expect(result.get("T001__P001")).toEqual({
      memberIds: ["T001",
      "P001",],
      type: "onetoone",
    })

    expect(result.size).toBe(4)
  })

  it("keeps memberships separate for different tutors", async () => {
    mockFindPlacements.mockResolvedValue([
      { Id: "PL001", Tutor__c: "T001" },
      { Id: "PL002", Tutor__c: "T002" },
    ])

    mockFindPupilPlacements.mockResolvedValue([
      { Placement__c: "PL001", Pupil__c: "P001" },
      { Placement__c: "PL002", Pupil__c: "P002" },
    ])

    const result = await calculateRoomMemberships([
      "T001",
      "T002",
    ])

    expect(result.get("T001__PL001")).toEqual({
      memberIds: ["T001",
      "P001",],
      type: "group",
    })

    expect(result.get("T002__PL002")).toEqual({
      memberIds: ["T002",
      "P002",],
      type: "group",
    })

    expect(result.has("T001__P002")).toBe(false)
    expect(result.has("T002__P001")).toBe(false)
  })

  it("handles an active placement without pupils", async () => {
    mockFindPupilPlacements.mockResolvedValue([])

    const result = await calculateRoomMemberships(["T001"])

    expect(result.get("T001__PL001")).toEqual({
      memberIds: ["T001"],
      type: "group",
    })
    expect(result.size).toBe(1)
  })

  it("ignores invalid placement identifiers", async () => {
    mockFindPlacements.mockResolvedValue([
      { Id: "", Tutor__c: "T001" },
      { Id: "PL002", Tutor__c: "" },
    ])

    const result = await calculateRoomMemberships(["T001"])

    expect(result.size).toBe(0)
    expect(mockFindPupilPlacements).not.toHaveBeenCalled()
  })

  it("ignores invalid pupil placement identifiers", async () => {
    mockFindPupilPlacements.mockResolvedValue([
      { Placement__c: "", Pupil__c: "P001" },
      { Placement__c: "PL001", Pupil__c: "" },
      { Placement__c: "PL001", Pupil__c: "P002" },
    ])

    const result = await calculateRoomMemberships(["T001"])

    expect(result.get("T001__PL001")).toEqual({
      memberIds: ["T001",
      "P002",],
      type: "group",
    })

    expect(result.size).toBe(2)
  })

  it("ignores pupils belonging to unrelated placements", async () => {
    mockFindPupilPlacements.mockResolvedValue([
      { Placement__c: "PL001", Pupil__c: "P001" },
      { Placement__c: "PL999", Pupil__c: "P999" },
    ])

    const result = await calculateRoomMemberships(["T001"])

    expect(result.has("T001__P999")).toBe(false)
    expect(result.has("T001__PL999")).toBe(false)
  })

  it("retrieves pupil placements in a single batch", async () => {
    mockFindPlacements.mockResolvedValue([
      { Id: "PL001", Tutor__c: "T001" },
      { Id: "PL002", Tutor__c: "T001" },
    ])

    await calculateRoomMemberships(["T001"])

    expect(mockFindPupilPlacements).toHaveBeenCalledTimes(1)

    expect(mockFindPupilPlacements).toHaveBeenCalledWith([
      "PL001",
      "PL002",
    ])
  })

  it("propagates placement repository errors", async () => {
    mockFindPlacements.mockRejectedValue(
      new Error("Database unavailable"),
    )

    await expect(
      calculateRoomMemberships(["T001"]),
    ).rejects.toThrow("Database unavailable")
  })

  it("propagates pupil placement repository errors", async () => {
    mockFindPupilPlacements.mockRejectedValue(
      new Error("Database unavailable"),
    )

    await expect(
      calculateRoomMemberships(["T001"]),
    ).rejects.toThrow("Database unavailable")
  })
})
