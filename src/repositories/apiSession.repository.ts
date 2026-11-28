import { connectToDatabase } from "@/lib/db/mongodb";
import { ApiSessionModel } from "@/models/apiSession.model";

export async function findSessionByToken(
  token: string,
): Promise<unknown> {
  await connectToDatabase();

  return ApiSessionModel.findOne({ token })
    .select({
      _id: 0,
      type: 1,
      "user.Id": 1,
      "user.firstName": 1,
      "user.lastName": 1,
      "user.active": 1,
    })
    .lean()
    .exec();
}
