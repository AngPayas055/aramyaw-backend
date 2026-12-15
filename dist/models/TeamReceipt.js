import mongoose, { Schema } from "mongoose";
const receiptSchema = new Schema({
    team: { type: Schema.Types.ObjectId, ref: "Team", required: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    amountCentavos: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    method: { type: String, enum: ["cash", "gcash"], required: true },
    referenceNumber: { type: String, unique: true, sparse: true },
    paidAt: { type: String, required: true },
    remarks: { type: String, maxlength: 500 },
}, { timestamps: true });
receiptSchema.index({ team: 1, paidAt: -1, createdAt: -1 });
export default mongoose.model("TeamReceipt", receiptSchema);
