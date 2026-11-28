import { connectToDatabase } from "@/lib/db/mongodb"
import { PupilPlacementModel } from "@/models/pupilPlacement.model"

export interface PupilPlacementMembership {
  Placement__c: string
  Pupil__c: string
}

export async function findPupilPlacementsByPlacementIds(
  placementIds: string[],
): Promise<PupilPlacementMembership[]> {
  if (placementIds.length === 0) {
    return []
  }

  await connectToDatabase()

  return PupilPlacementModel.find({
    Placement__c: { $in: placementIds },
  })
    .select({
      _id: 0,
      Placement__c: 1,
      Pupil__c: 1,
    })
    .lean<PupilPlacementMembership[]>()
    .exec()
}
