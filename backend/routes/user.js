console.log("📌 user.js LOADED");
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Note from "../models/Note.js";

const router = express.Router();

/* ------------------------ AUTH MIDDLEWARE ------------------------ */
function auth(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token)
    return res.status(401).json({ message: "No token provided" });

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err)
      return res.status(403).json({ message: "Invalid or expired token" });

    req.userId = decoded.id;
    next();
  });
}

/* ------------------------ GET USER PROFILE ------------------------ */
// GET → /api/user/me
router.get("/me", auth, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("-password");
    if (!user)
      return res.status(404).json({ message: "User not found" });

    res.json(user);
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
});

/* ------------------------ UPDATE NAME / EMAIL / AVATAR ------------------------ */
// PUT → /api/user/me
router.put("/me", auth, async (req, res) => {
  try {
    const { name, email, avatar } = req.body;

    const updates = { name, email };
    if (avatar) updates.avatar = avatar;

    const updated = await User.findByIdAndUpdate(
      req.userId,
      updates,
      { new: true }
    ).select("-password");

    res.json(updated);
  } catch (err) {
    res.status(500).json({ message: "Failed to update profile" });
  }
});

/* ------------------------ CHANGE PASSWORD ------------------------ */
// PUT → /api/user/password
router.put("/password", auth, async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;

    if (!oldPassword || !newPassword)
      return res.status(400).json({ message: "Both fields required" });

    const user = await User.findById(req.userId);
    if (!user)
      return res.status(404).json({ message: "User not found" });

    const valid = await bcrypt.compare(oldPassword, user.password);
    if (!valid)
      return res.status(400).json({ message: "Incorrect current password" });

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    await user.save();

    res.json({ message: "Password changed successfully" });
  } catch (err) {
    res.status(500).json({ message: "Password update failed" });
  }
});

/* ------------------------ DELETE ACCOUNT ------------------------ */
// DELETE → /api/user/me
router.delete("/me", auth, async (req, res) => {
  try {
    await Note.deleteMany({ userId: req.userId });
    await User.findByIdAndDelete(req.userId);

    res.json({ message: "Account deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete account" });
  }
});

export default router;
