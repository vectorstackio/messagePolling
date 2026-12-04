import {
  findActivePlacementsByTutorIds,
} from "@/repositories/placement.repository"

import {
  findPupilPlacementsByPlacementIds,
} from "@/repositories/pupilPlacement.repository"

export interface RoomMembership {
  memberIds: string[]
  type: "group" | "onetoone"
}

export type RoomMemberships = Map<string, RoomMembership>

export async function calculateRoomMemberships(
  tutorIds: string[],
): Promise<RoomMemberships> {
  const memberships: RoomMemberships = new Map()

  const uniqueTutorIds = [...new Set(tutorIds)]

  if (uniqueTutorIds.length === 0) {
    return memberships
  }

  const placements = (
    await findActivePlacementsByTutorIds(uniqueTutorIds)
  ).filter(
    (placement) =>
      typeof placement.Id === "string" &&
      placement.Id.length > 0 &&
      typeof placement.Tutor__c === "string" &&
      placement.Tutor__c.length > 0,
  )

  if (placements.length === 0) {
    return memberships
  }

  const placementIds = [
    ...new Set(placements.map((placement) => placement.Id)),
  ]

  const pupilPlacements =
    await findPupilPlacementsByPlacementIds(placementIds)

  const pupilsByPlacement = new Map<string, Set<string>>()

  for (const pupilPlacement of pupilPlacements) {
    const { Placement__c, Pupil__c } = pupilPlacement

    if (
      typeof Placement__c !== "string" ||
      !Placement__c ||
      typeof Pupil__c !== "string" ||
      !Pupil__c
    ) {
      continue
    }

    let pupils = pupilsByPlacement.get(Placement__c)

    if (!pupils) {
      pupils = new Set<string>()
      pupilsByPlacement.set(Placement__c, pupils)
    }

    pupils.add(Pupil__c)
  }

  for (const placement of placements) {
    const tutorId = placement.Tutor__c
    const placementId = placement.Id

    const pupils =
      pupilsByPlacement.get(placementId) ?? new Set<string>()

    const groupRoomId = `${tutorId}__${placementId}`

    memberships.set(groupRoomId, {
      memberIds: [...new Set([tutorId, ...pupils])],
      type: "group",
    })

    for (const pupilId of pupils) {
      const privateRoomId = `${tutorId}__${pupilId}`

      memberships.set(privateRoomId, {
        memberIds: [tutorId, pupilId],
        type: "onetoone",
      })
    }
  }

  return memberships
}
