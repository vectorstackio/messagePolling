import { connectToDatabase } from "@/lib/db/mongodb"
import { PlacementModel } from "@/models/placement.model"

export interface ActivePlacement {
  Id: string
  Tutor__c: string
}

export async function findActivePlacementsByTutorIds(
  tutorIds: string[],
): Promise<ActivePlacement[]> {
  if (tutorIds.length === 0) {
    return []
  }

  await connectToDatabase()

  return PlacementModel.find({
    Tutor__c: { $in: tutorIds },
    Teacher_Tutor_And_Pupil_Access_Active__c: true,
  })
    .select({
      _id: 0,
      Id: 1,
      Tutor__c: 1,
    })
    .lean<ActivePlacement[]>()
    .exec()
}
