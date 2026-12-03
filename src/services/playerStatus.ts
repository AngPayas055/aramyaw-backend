import type { IUser } from "../models/User.ts";

export const accountStatusFields =
  "identityVerifiedAt identityVerifiedBy playingStatus statusReason suspensionUntil statusUpdatedBy statusUpdatedAt";

type AccountStatus = Pick<IUser,
  "identityVerifiedAt" | "identityVerifiedBy" | "playingStatus" |
  "statusReason" | "suspensionUntil" | "statusUpdatedBy" | "statusUpdatedAt"
>;

export function playerAccountStatus(account?: AccountStatus | null) {
  return {
    verificationStatus: account?.identityVerifiedAt
      ? "verified" as const
      : "unverified" as const,
    verifiedAt: account?.identityVerifiedAt,
    verifiedBy: account?.identityVerifiedBy,
    playingStatus: account?.playingStatus ?? "allowed",
    statusReason: account?.statusReason,
    suspensionUntil: account?.suspensionUntil,
    statusUpdatedBy: account?.statusUpdatedBy,
    statusUpdatedAt: account?.statusUpdatedAt,
  };
}

export function parsePlayerStatus(body: Record<string, unknown>) {
  const { verificationStatus, playingStatus } = body;
  if (verificationStatus !== "verified" && verificationStatus !== "unverified") {
    return { error: "Choose a valid verification status." };
  }
  if (playingStatus !== "allowed" && playingStatus !== "suspended" && playingStatus !== "banned") {
    return { error: "Choose a valid playing status." };
  }

  const reason = typeof body.statusReason === "string" ? body.statusReason.trim() : "";
  if (reason.length > 500 || (playingStatus !== "allowed" && !reason)) {
    return { error: "Suspended or banned players need a reason of up to 500 characters." };
  }

  let suspensionUntil: string | undefined;
  const value = body.suspensionUntil;
  if (playingStatus === "suspended" && value != null && value !== "") {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return { error: "Enter a valid suspension end date." };
    }
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      return { error: "Enter a valid suspension end date." };
    }
    suspensionUntil = value;
  }

  return {
    values: {
      verificationStatus,
      playingStatus,
      statusReason: playingStatus === "allowed" ? undefined : reason,
      suspensionUntil,
    },
  } as const;
}

export function ageAt(birthDate: string, cutoff: Date): number {
  const [year, month, day] = birthDate.split("-").map(Number);

  let age = cutoff.getUTCFullYear() - year;

  if (
    cutoff.getUTCMonth() + 1 < month ||
    (cutoff.getUTCMonth() + 1 === month && cutoff.getUTCDate() < day)
  ) {
    age--;
  }

  return age;
}
