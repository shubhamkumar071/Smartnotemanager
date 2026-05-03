import express from "express";
import mongoose from "mongoose";
import dotenv from "dotenv";
import cors from "cors";

dotenv.config();
const app = express();

// Middlewares
app.use(cors());
app.use(express.json());

// ROUTES
import authRoutes from "./routes/auth.js";
import noteRoutes from "./routes/notes.js";
import userRoutes from "./routes/user.js";

// Register routes
app.use("/api/auth", authRoutes);
app.use("/api/notes", noteRoutes);
app.use("/api/user", userRoutes);
// temporary quick test endpoint — add this for debugging
app.get("/api/user/test", (req, res) => {
  res.json({ ok: true, msg: "user route reachable" });
});


console.log("📌 All routes registered");


// Root test
app.get("/", (req, res) => {
  res.send("Smart Note Manager Backend is Running 🚀");
});

// Connect DB
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("✅ MongoDB Connected Successfully"))
  .catch((err) => console.error("❌ MongoDB Error:", err));

// Start server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`✅ Server running on port ${PORT}`));
