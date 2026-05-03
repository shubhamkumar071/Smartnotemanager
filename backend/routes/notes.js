import express from "express";
import Note from "../models/Note.js";
import jwt from "jsonwebtoken";
import multer from "multer";

// pdf-parse v1.1.1 is CommonJS — use createRequire to load it in ESM context
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse");

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });


/* ----------------------------------------------------
   AUTH MIDDLEWARE
---------------------------------------------------- */
function auth(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ message: "No token provided" });

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).json({ message: "Invalid token" });
    req.userId = decoded.id;
    next();
  });
}

/* ----------------------------------------------------
   ADD NOTE
---------------------------------------------------- */
router.post("/", auth, async (req, res) => {
  try {
    const { title, content, category } = req.body;

    const note = new Note({
      userId: req.userId,
      title,
      content,
      category: category || "Other",
    });

    await note.save();
    res.json({ message: "Note added" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/* ----------------------------------------------------
   GET ALL NOTES
---------------------------------------------------- */
router.get("/", auth, async (req, res) => {
  try {
    const notes = await Note.find({ userId: req.userId });
    res.json(notes);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/* ----------------------------------------------------
   DELETE NOTE
---------------------------------------------------- */
router.delete("/:id", auth, async (req, res) => {
  try {
    await Note.deleteOne({ _id: req.params.id, userId: req.userId });
    res.json({ message: "Note deleted" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/* ----------------------------------------------------
   UPDATE NOTE
---------------------------------------------------- */
router.put("/:id", auth, async (req, res) => {
  try {
    const { title, content, category } = req.body;

    await Note.updateOne(
      { _id: req.params.id, userId: req.userId },
      { $set: { title, content, category } }
    );

    res.json({ message: "Note updated" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/* ----------------------------------------------------
   UPLOAD PDF + AUTO SUMMARY (FREE AI)
---------------------------------------------------- */

// Helper: call HuggingFace with one automatic retry on cold-start
async function callHuggingFace(text) {
  const HF_URL = "https://api-inference.huggingface.co/models/facebook/bart-large-cnn";
  const payload = { inputs: text.slice(0, 5000) };

  const tryFetch = () =>
    fetch(HF_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

  let response = await tryFetch();
  let result   = await response.json();

  // HF returns {"error":"Model is currently loading","estimated_time":20} on cold start
  if (result?.error && result.error.toLowerCase().includes("loading")) {
    const wait = Math.min((result.estimated_time || 20) * 1000, 25000);
    console.log(`⏳ HuggingFace model loading, retrying in ${wait / 1000}s…`);
    await new Promise(r => setTimeout(r, wait));
    response = await tryFetch();
    result   = await response.json();
  }

  return result?.[0]?.summary_text || null;
}

// Extractive fallback: pick top sentences by length + position score
function extractiveSummary(text, keepRatio = 0.35) {
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
  const keep = Math.max(3, Math.ceil(sentences.length * keepRatio));
  const scored = sentences.map((s, i) => ({
    s,
    score: s.split(" ").length * 0.5 + (i < 3 ? 4 : 0) + (i === sentences.length - 1 ? 2 : 0),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, keep).map(x => x.s.trim()).join(" ");
}

router.post("/upload", auth, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: "No PDF uploaded" });

    // Extract text from PDF
    const pdfData = await pdfParse(req.file.buffer);
    const extractedText = pdfData.text?.trim();

    if (!extractedText) {
      return res.status(400).json({ message: "Could not read text from PDF. Is it a scanned/image PDF?" });
    }

    // Try HuggingFace AI summary (with retry on cold start)
    let summary = null;
    try {
      summary = await callHuggingFace(extractedText);
    } catch (hfErr) {
      console.warn("⚠️ HuggingFace failed, using extractive fallback:", hfErr.message);
    }

    // Fall back to extractive summary if HF fails
    if (!summary) {
      summary = extractiveSummary(extractedText);
      console.log("ℹ️ Used extractive summary fallback.");
    }

    res.json({ extracted: extractedText, summary });

  } catch (err) {
    console.error("PDF upload error:", err);
    res.status(500).json({ message: "Processing failed: " + err.message });
  }
});

export default router;
