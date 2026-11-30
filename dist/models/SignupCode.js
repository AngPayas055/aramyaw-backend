import mongoose, { Schema } from "mongoose";
const signupCodeSchema = new Schema({
    _id: { type: String, required: true },
    digest: { type: String, required: true },
    attempts: { type: Number, required: true },
    resendAfter: { type: Date, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
});
export default mongoose.model("SignupCode", signupCodeSchema);
