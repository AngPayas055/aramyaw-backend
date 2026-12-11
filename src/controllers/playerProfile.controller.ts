import type { Request, Response } from "express";
import User, { type IUser, type UserRole } from "../models/User.ts";

type ProfileRequest = Request & {
  user?: { id: string; role: UserRole };
};

const manilaDateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function isValidBirthDate(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    value <= manilaDateFormat.format(new Date())
  );
}

export function playerProfile(req: ProfileRequest, res: Response) {
  return accountProfile(req, res, "player");
}

export function managerProfile(req: ProfileRequest, res: Response) {
  return accountProfile(req, res, "user");
}

async function accountProfile(
  req: ProfileRequest,
  res: Response,
  role: "player" | "user",
): Promise<void> {
  const isPlayer = role === "player";
  if (req.user?.role !== role) {
    res.status(403).json({ message: isPlayer ? "Player access required." : "Manager access required." });
    return;
  }

  const filter = { _id: req.user.id, role };
  const basicFields = "firstName lastName contactNumber +birthDate";
  const fields = isPlayer ? `${basicFields} identityVerifiedAt playingStatus statusReason suspensionUntil` : basicFields;
  let player: IUser | null;

  if (req.method === "PATCH") {
    const { firstName, lastName, birthDate, contactNumber } = req.body ?? {};
    const updates: Partial<Pick<IUser, "firstName" | "lastName" | "birthDate" | "contactNumber">> = {};

    for (const [field, value] of [["firstName", firstName], ["lastName", lastName]] as const) {
      if (value === undefined) continue;
      if (typeof value !== "string" || !value.trim()) {
        res.status(400).json({ message: "Enter a valid first or last name." });
        return;
      }
      updates[field] = value.trim();
    }

    if (birthDate !== undefined) {
      if (!isValidBirthDate(birthDate)) {
        res.status(400).json({
          message: "Enter a valid birthdate in YYYY-MM-DD format that is today or earlier.",
        });
        return;
      }
      updates.birthDate = birthDate;
    }

    if (contactNumber !== undefined) {
      if (typeof contactNumber !== "string" || !/^09\d{9}$/.test(contactNumber.trim())) {
        res.status(400).json({ message: "Enter a valid Philippine mobile number." });
        return;
      }
      updates.contactNumber = contactNumber.trim();
    }

    if (!Object.keys(updates).length) {
      res.status(400).json({
        message: "Provide at least one profile field to update.",
      });
      return;
    }

    const editsPlayerIdentity = isPlayer && (
      updates.firstName !== undefined || updates.lastName !== undefined || updates.birthDate !== undefined
    );
    player = await User.findOneAndUpdate(
      editsPlayerIdentity ? { ...filter, identityVerifiedAt: null } : filter,
      { $set: updates },
      { returnDocument: "after", includeResultMetadata: false },
    ).select(fields);

    if (!player && editsPlayerIdentity &&
      await User.exists({ ...filter, identityVerifiedAt: { $ne: null } })) {
      res.status(403).json({
        message: "Only admins can edit a verified player's name or birthdate.",
      });
      return;
    }
  } else {
    player = await User.findOne(filter).select(fields);
  }

  if (!player) {
    res.status(404).json({ message: isPlayer ? "Player profile not found." : "Manager profile not found." });
    return;
  }

  res.set("Cache-Control", "no-store").json({
    profile: {
      firstName: player.firstName,
      lastName: player.lastName,
      contactNumber: player.contactNumber ?? "",
      birthDate: player.birthDate ?? null,
      ...(isPlayer && {
        identityLocked: Boolean(player.identityVerifiedAt),
        playingStatus: player.playingStatus ?? "allowed",
        statusReason: player.playingStatus === "banned" || player.playingStatus === "suspended"
          ? player.statusReason
          : undefined,
        suspensionUntil: player.playingStatus === "suspended" ? player.suspensionUntil : undefined,
      }),
    },
  });
}
