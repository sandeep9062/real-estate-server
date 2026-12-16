import mongoose from "mongoose";

const chatLeadSchema = new mongoose.Schema(
  {
    // Guest (or logged-in) visitor's phone number
    phone: { type: String, required: true, trim: true },
    // Visitor's full name (guests only; logged-in users have it on their profile)
    name: { type: String, trim: true },
    // Linked property (for visit requests)
    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property",
      index: true,
    },
    // Linked Booking when a logged-in user booked a visit via the chat widget
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      index: true,
    },
    // Preferred visit date/time, stored as YYYY-MM-DDTHH:MM (IST)
    date: { type: String, trim: true },
    status: {
      type: String,
      enum: ["Pending", "Confirmed", "Completed", "Cancelled"],
      default: "Pending",
      index: true,
    },
  },
  { timestamps: true },
);

chatLeadSchema.index({ phone: 1, createdAt: -1 });
chatLeadSchema.index({ status: 1, createdAt: -1 });

const ChatLead = mongoose.model("ChatLead", chatLeadSchema);

export default ChatLead;