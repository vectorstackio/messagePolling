export type UserType = "Tutor" | "Pupil" | "Admin";

export interface AuthenticatedUser {
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly type: UserType;
}
