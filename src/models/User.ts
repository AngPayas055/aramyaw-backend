import mongoose, { Schema } from "mongoose";
import type { Document, Model } from "mongoose";

export type UserRole = "user" | "admin" | "player";
export type PlayingStatus = "allowed" | "suspended" | "banned";

export interface IUser extends Document {
  firstName: string;
  lastName: string;
  birthDate?: string;
  email: string;
  contactNumber: string;
  password: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  resetPasswordToken?: string;
  resetPasswordExpires?: Date;
  identityVerifiedAt?: Date;
  identityVerifiedBy?: mongoose.Types.ObjectId;
  playingStatus?: PlayingStatus;
  statusReason?: string;
  suspensionUntil?: string;
  statusUpdatedBy?: mongoose.Types.ObjectId;
  statusUpdatedAt?: Date;
}

const userSchema = new Schema<IUser>(
  {
    firstName: {
      type: String,
      required: true,
      trim: true,
    },

    lastName: {
      type: String,
      required: true,
      trim: true,
    },

    birthDate: { 
      type: String, 
      select: false 
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    contactNumber: {
      type: String,
      required: true,
      trim: true,
    },

    password: {
      type: String,
      required: true,
      select: false,
    },

    role: {
      type: String,
      enum: ["user", "admin", "player"],
      default: "user",
    },

    isActive: {
      type: Boolean,
      default: true,
    },
    resetPasswordToken: {
      type: String,
      select: false,
    },
    resetPasswordExpires: {
      type: Date,
      select: false,
    },
    identityVerifiedAt: Date,
    playingStatus: { type: String, enum: ["allowed", "suspended", "banned"] },
    statusReason: { type: String, trim: true, maxlength: 500 },
    suspensionUntil: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    statusUpdatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    statusUpdatedAt: Date,
    identityVerifiedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>("User", userSchema);

export default User;
