import { user } from "../db/schema/auth.js";
import type { ActorRole } from "./authorization.js";

export const userAdminDirectorySelection = {
  id: user.id,
  name: user.name,
  email: user.email,
  image: user.image,
  role: user.role,
  createdAt: user.createdAt,
} as const;

export const doctorPublicSelection = {
  id: user.id,
  name: user.name,
  image: user.image,
  role: user.role,
} as const;

export const doctorDirectorySelection = {
  ...doctorPublicSelection,
  createdAt: user.createdAt,
} as const;

export const patientReferenceSelection = {
  id: user.id,
  name: user.name,
  role: user.role,
} as const;

export const selfUserSelection = {
  id: user.id,
  name: user.name,
  email: user.email,
  image: user.image,
  imageCldPubId: user.imageCldPubId,
  role: user.role,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
} as const;

export const resolveUserDirectorySelection = (
  actorRole: ActorRole,
  requestedRole?: ActorRole,
) => {
  if (actorRole === "admin") {
    return userAdminDirectorySelection;
  }

  if (requestedRole === "doctor") {
    return doctorDirectorySelection;
  }

  return patientReferenceSelection;
};
