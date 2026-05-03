/* ================================================================
   SMART NOTE MANAGER — PREMIUM SCRIPT
   Features: JWT Auth, Notes CRUD, AI Summarize/Rewrite/Tags/Title,
             Voice Notes, PDF Drag-Drop, Toast System, Dark Mode,
             Stats Dashboard, Related Notes, Graph View, FAB
================================================================ */

// ── CONFIG ──────────────────────────────────────────────────────
const AUTH_API  = "http://localhost:5000/api/auth";
const NOTES_API = "http://localhost:5000/api/notes";
const USER_API  = "http://localhost:5000/api/user";

// ── STATE ───────────────────────────────────────────────────────
let token       = localStorage.getItem("token") || null;
let currentUser = null;
let notesCache  = [];
let isEditing   = false;
let editId      = null;

// Active rewrite context
let rewriteTargetField = null;  // the textarea to apply rewrite into

// ================================================================
//  UTILITIES
// ================================================================
function authHeaders(json = true) {
  const h = {};
  if (json) h["Content-Type"] = "application/json";
  if (token) h["Authorization"] = "Bearer " + token;
  return h;
}

function escapeHtml(s) {
  if (!s) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// ================================================================
//  TOAST SYSTEM
// ================================================================
const toastContainer = document.getElementById("toastContainer");

function showToast(message, type = "info", duration = 3200) {
  const icons = { success: "✅", error: "❌", info: "💡", warning: "⚠️" };
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${icons[type] || "💡"}</span>
    <span class="toast-text">${message}</span>
  `;
  toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("exit");
    toast.addEventListener("animationend", () => toast.remove());
  }, duration);
}

// ================================================================
//  LOADING OVERLAY
// ================================================================
const loadingOverlay = document.getElementById("loadingOverlay");
const loadingText    = document.getElementById("loadingText");

function showLoading(msg = "Loading…") {
  loadingText.textContent = msg;
  loadingOverlay.classList.add("show");
}

function hideLoading() {
  loadingOverlay.classList.remove("show");
}

// ================================================================
//  DARK MODE
// ================================================================
const themeToggle = document.getElementById("themeToggle");
const settingsDarkToggle = document.getElementById("settingsDarkToggle");

function applyTheme(dark) {
  document.body.classList.toggle("dark", dark);
  themeToggle.textContent = dark ? "☀️" : "🌙";
  localStorage.setItem("darkMode", dark ? "1" : "0");
}

// Init from saved pref or system pref
const savedDark = localStorage.getItem("darkMode");
if (savedDark === "1" || (savedDark === null && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
  applyTheme(true);
}

themeToggle.addEventListener("click", () => applyTheme(!document.body.classList.contains("dark")));
settingsDarkToggle?.addEventListener("click", () => applyTheme(!document.body.classList.contains("dark")));

// ================================================================
//  VIEW SWITCHING
// ================================================================
const views = {
  home:          document.getElementById("view-home"),
  dashboard:     document.getElementById("view-dashboard"),
  graph:         document.getElementById("view-graph"),
  profile:       document.getElementById("view-profile"),
  settings:      document.getElementById("view-settings"),
  authRequired:  document.getElementById("view-auth-required"),
};

const navItems = document.querySelectorAll(".nav-item");

function showView(name) {
  const needsAuth = ["dashboard", "graph", "profile", "settings"];

  if (needsAuth.includes(name) && !token) {
    Object.values(views).forEach(v => v.classList.remove("active"));
    views.authRequired.classList.add("active");
    setActiveNav(null);
    return;
  }

  Object.entries(views).forEach(([key, el]) => {
    el.classList.toggle("active", key === name);
  });

  setActiveNav(name);

  // Side effects when switching to a view
  if (name === "dashboard" && token) { fetchNotes(); updateDashboardHeader(); }
  if (name === "profile"   && token) { renderProfile(); }
  if (name === "settings"  && token) { loadSettingsForm(); }
  if (name === "graph"     && token) { renderGraph(); }
}

function setActiveNav(view) {
  navItems.forEach(btn => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
}

navItems.forEach(btn => {
  btn.addEventListener("click", () => showView(btn.dataset.view));
});

// ================================================================
//  AUTH UI
// ================================================================
const authArea   = document.getElementById("authArea");

function updateAuthUI() {
  authArea.innerHTML = "";

  const sidebarUser   = document.getElementById("sidebarUser");
  const sidebarAvatar = document.getElementById("sidebarAvatar");
  const sidebarName   = document.getElementById("sidebarName");

  if (!token || !currentUser) {
    sidebarUser && (sidebarUser.style.display = "none");

    const loginBtn  = document.createElement("button");
    loginBtn.className = "auth-btn";
    loginBtn.textContent = "Login";
    loginBtn.onclick = () => openAuthModal("login");

    const signupBtn = document.createElement("button");
    signupBtn.className = "auth-btn primary";
    signupBtn.textContent = "Sign up free";
    signupBtn.onclick = () => openAuthModal("signup");

    authArea.appendChild(loginBtn);
    authArea.appendChild(signupBtn);
  } else {
    const pill    = document.createElement("div");
    pill.className = "user-pill";

    const initials = currentUser.avatar
      || (currentUser.name || "U").split(" ").map(x => x[0]).join("").toUpperCase();

    pill.innerHTML = `
      <div class="avatar">${initials}</div>
      <span>${currentUser.name?.split(" ")[0] || "User"}</span>
    `;
    pill.onclick = () => showView("profile");
    authArea.appendChild(pill);

    // Sidebar user card
    if (sidebarUser) {
      sidebarUser.style.display = "flex";
      sidebarAvatar.textContent = initials;
      sidebarName.textContent   = currentUser.name;
    }
  }
}

function logout() {
  token = null;
  currentUser = null;
  notesCache = [];
  localStorage.removeItem("token");
  updateAuthUI();
  showView("home");
  showToast("You've been logged out.", "info");
}

document.getElementById("logoutBtn") && (document.getElementById("logoutBtn").onclick = logout);

// ================================================================
//  AUTH MODAL
// ================================================================
let authMode = "login";

const authModalBackdrop = document.getElementById("authModalBackdrop");
const authModalTitle    = document.getElementById("authModalTitle");
const authModalSubtitle = document.getElementById("authModalSubtitle");
const authModalClose    = document.getElementById("authModalClose");
const authNameRow       = document.getElementById("authNameRow");
const authNameInput     = document.getElementById("authName");
const authEmailInput    = document.getElementById("authEmail");
const authPasswordInput = document.getElementById("authPassword");
const authSubmitBtn     = document.getElementById("authSubmitBtn");
const authMsg           = document.getElementById("authMsg");
const switchToSignup    = document.getElementById("switchToSignup");
const switchToLogin     = document.getElementById("switchToLogin");

function openAuthModal(mode) {
  authMode = mode;
  authMsg.textContent = "";
  if (authNameInput) authNameInput.value = "";
  authEmailInput.value = "";
  authPasswordInput.value = "";

  if (mode === "login") {
    authNameRow.style.display   = "none";
    authModalTitle.textContent  = "Welcome back 👋";
    authModalSubtitle.textContent = "Login to access your notes";
    authSubmitBtn.textContent   = "Login";
    switchToSignup.style.display = "inline";
    switchToLogin.style.display  = "none";
  } else {
    authNameRow.style.display   = "block";
    authModalTitle.textContent  = "Create Account";
    authModalSubtitle.textContent = "Join thousands of smart note takers";
    authSubmitBtn.textContent   = "Sign up";
    switchToSignup.style.display = "none";
    switchToLogin.style.display  = "inline";
  }

  authModalBackdrop.classList.add("show");
  setTimeout(() => authEmailInput.focus(), 100);
}

authModalClose?.addEventListener("click", () => authModalBackdrop.classList.remove("show"));
authModalBackdrop?.addEventListener("click", e => {
  if (e.target === authModalBackdrop) authModalBackdrop.classList.remove("show");
});
switchToSignup?.addEventListener("click", () => openAuthModal("signup"));
switchToLogin?.addEventListener("click",  () => openAuthModal("login"));

authSubmitBtn?.addEventListener("click", async () => {
  const email    = authEmailInput.value.trim();
  const password = authPasswordInput.value.trim();
  const name     = authNameInput?.value.trim();

  if (!email || !password || (authMode === "signup" && !name)) {
    authMsg.style.color = "#f87171";
    authMsg.textContent = "All fields required.";
    return;
  }

  authSubmitBtn.disabled = true;
  authSubmitBtn.textContent = "Please wait…";

  try {
    if (authMode === "signup") {
      const res  = await fetch(`${AUTH_API}/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        authMsg.style.color = "#f87171";
        authMsg.textContent = data.message || "Signup failed";
      } else {
        authMsg.style.color = "#34d399";
        authMsg.textContent = "Account created! Logging you in…";
        setTimeout(() => openAuthModal("login"), 700);
      }
    } else {
      const res  = await fetch(`${AUTH_API}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        authMsg.style.color = "#f87171";
        authMsg.textContent = data.message || "Login failed";
      } else {
        token = data.token;
        localStorage.setItem("token", token);
        await loadCurrentUser();
        updateAuthUI();
        fetchNotes();
        authModalBackdrop.classList.remove("show");
        showView("dashboard");
        showToast(`Welcome back, ${currentUser?.name?.split(" ")[0] || ""}! 🎉`, "success");
      }
    }
  } catch (err) {
    console.error(err);
    authMsg.style.color = "#f87171";
    authMsg.textContent = "Server error. Is the backend running?";
  }

  authSubmitBtn.disabled = false;
  authSubmitBtn.textContent = authMode === "login" ? "Login" : "Sign up";
});

// Allow Enter key in auth modal
[authEmailInput, authPasswordInput, authNameInput].forEach(el => {
  el?.addEventListener("keydown", e => { if (e.key === "Enter") authSubmitBtn.click(); });
});

// ================================================================
//  LOAD USER
// ================================================================
async function loadCurrentUser() {
  try {
    const res = await fetch(`${USER_API}/me`, {
      headers: { Authorization: "Bearer " + token },
    });
    if (!res.ok) throw new Error();
    currentUser = await res.json();
  } catch {
    logout();
  }
}

// ================================================================
//  DASHBOARD HEADER (greeting + date)
// ================================================================
function updateDashboardHeader() {
  const greet = document.getElementById("dashGreetName");
  const date  = document.getElementById("dashDate");
  const name  = currentUser?.name?.split(" ")[0] || "";

  if (greet) greet.textContent = name;
  if (date) {
    const now = new Date();
    date.textContent = now.toLocaleDateString("en-US", {
      weekday: "long", year: "numeric", month: "long", day: "numeric",
    });
  }
}

// ================================================================
//  FETCH & RENDER NOTES
// ================================================================
async function fetchNotes() {
  if (!token) return;
  try {
    const res  = await fetch(NOTES_API, { headers: { Authorization: "Bearer " + token } });
    const data = await res.json();
    notesCache = Array.isArray(data) ? data : [];
    renderNotes(notesCache);
    updateStats(notesCache);
  } catch (err) {
    console.error("fetchNotes error:", err);
  }
}

function updateStats(notes) {
  const counts = { total: notes.length, Personal: 0, Study: 0, Work: 0 };
  notes.forEach(n => { if (counts[n.category] !== undefined) counts[n.category]++; });

  animateCount("statTotal",    counts.total);
  animateCount("statPersonal", counts.Personal);
  animateCount("statStudy",    counts.Study);
  animateCount("statWork",     counts.Work);
  animateCount("pstatTotal",   counts.total);
}

function animateCount(id, target) {
  const el = document.getElementById(id);
  if (!el) return;
  const start = parseInt(el.textContent) || 0;
  const duration = 600;
  const startTime = performance.now();

  function step(now) {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    el.textContent = Math.round(start + eased * (target - start));
    if (progress < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function renderNotes(list) {
  const q   = (document.getElementById("topSearch")?.value || "").toLowerCase().trim();
  const cat = document.getElementById("categoryFilter")?.value || "All";

  const filtered = list.filter(n => {
    const full   = (n.title + " " + n.content + " " + n.category).toLowerCase();
    const matchQ = !q || full.includes(q);
    const matchC = cat === "All" || n.category === cat;
    return matchQ && matchC;
  });

  const container  = document.getElementById("notesContainer");
  const emptyState = document.getElementById("emptyState");
  const countBadge = document.getElementById("countBadge");

  container.innerHTML = "";
  if (countBadge) countBadge.textContent = filtered.length;

  if (!filtered.length) {
    emptyState && (emptyState.style.display = "flex");
    return;
  }
  emptyState && (emptyState.style.display = "none");

  [...filtered].reverse().forEach(note => {
    const related = findRelatedNotes(note, list);
    const card    = createNoteCard(note, related);
    container.appendChild(card);
  });
}

function createNoteCard(note, related = []) {
  const card = document.createElement("article");
  card.className = `note-card glass ${note.category || "Other"}`;

  const dateStr = new Date(note.createdAt).toLocaleDateString("en-US", {
    month: "short", day: "numeric",
  });

  card.innerHTML = `
    <div class="note-card-head">
      <div class="note-title">${escapeHtml(note.title)}</div>
      <div class="note-actions">
        <button class="icon-btn" data-action="edit"   title="Edit">✏️</button>
        <button class="icon-btn" data-action="delete" title="Delete">🗑️</button>
      </div>
    </div>
    <div class="note-body">${escapeHtml(note.content)}</div>
    <div class="note-meta">
      <span class="chip ${note.category || "Other"}">${note.category || "Other"}</span>
      <span class="note-date">📅 ${dateStr}</span>
    </div>
    <div class="note-ai-row">
      <button class="btn xs" data-ai="summarize" title="AI Summarize">✨ Summarize</button>
      <button class="btn xs" data-ai="simplify"  title="Simplify">📝 Simplify</button>
      <button class="btn xs" data-ai="bullets"   title="Convert to bullets">• Bullets</button>
    </div>
    ${related.length ? `
    <div class="related-notes">
      <div class="related-notes-label">🔗 Related</div>
      ${related.map(r => `<span class="related-note-chip" data-id="${r._id}">📎 ${escapeHtml(r.title.slice(0,28))}…</span>`).join("")}
    </div>` : ""}
  `;

  // Edit / Delete buttons
  card.querySelector("[data-action='edit']").onclick   = () => openEdit(note._id);
  card.querySelector("[data-action='delete']").onclick = () => deleteNote(note._id);

  // AI buttons on card
  card.querySelector("[data-ai='summarize']").onclick = () => runNoteAI(note, "summarize");
  card.querySelector("[data-ai='simplify']").onclick  = () => runNoteAI(note, "simplify");
  card.querySelector("[data-ai='bullets']").onclick   = () => runNoteAI(note, "bullets");

  // Related note links
  card.querySelectorAll(".related-note-chip").forEach(chip => {
    chip.onclick = () => openEdit(chip.dataset.id);
  });

  return card;
}

// ================================================================
//  RELATED NOTES (title word overlap)
// ================================================================
function findRelatedNotes(note, allNotes, max = 2) {
  const stopWords = new Set(["the","a","an","and","or","but","in","on","at","to","for","of","with","is","are","was","were"]);
  const words = note.title.toLowerCase().split(/\W+/).filter(w => w.length > 3 && !stopWords.has(w));
  if (!words.length) return [];

  return allNotes
    .filter(n => n._id !== note._id)
    .map(n => {
      const nText = (n.title + " " + n.content).toLowerCase();
      const count = words.filter(w => nText.includes(w)).length;
      return { ...n, score: count };
    })
    .filter(n => n.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}

// ================================================================
//  NOTE MODAL (Create / Edit)
// ================================================================
const noteModalBackdrop = document.getElementById("noteModalBackdrop");
const noteModalTitle    = document.getElementById("noteModalTitle");
const noteModalClose    = document.getElementById("noteModalClose");
const modalTitle        = document.getElementById("modalTitle");
const modalContent      = document.getElementById("modalContent");
const modalCategory     = document.getElementById("modalCategory");
const modalSave         = document.getElementById("modalSave");
const modalTags         = document.getElementById("modalTags");

function openNoteModal(mode = "create", noteData = null) {
  isEditing = mode === "edit";
  editId    = noteData?._id || null;

  noteModalTitle.textContent   = mode === "edit" ? "Edit Note ✏️" : "Create Note 📝";
  modalTitle.value             = noteData?.title   || "";
  modalContent.value           = noteData?.content || "";
  modalCategory.value          = noteData?.category || "Personal";
  if (modalTags) modalTags.innerHTML = "";

  noteModalBackdrop.classList.add("show");
  setTimeout(() => modalTitle.focus(), 120);
}

noteModalClose?.addEventListener("click", () => noteModalBackdrop.classList.remove("show"));
noteModalBackdrop?.addEventListener("click", e => {
  if (e.target === noteModalBackdrop) noteModalBackdrop.classList.remove("show");
});

document.getElementById("openNew")?.addEventListener("click", () => openNoteModal("create"));
document.getElementById("emptyAddBtn")?.addEventListener("click", () => {
  showView("dashboard");
  openNoteModal("create");
});

function openEdit(id) {
  const note = notesCache.find(n => n._id === id);
  if (note) openNoteModal("edit", note);
}

modalSave?.addEventListener("click", async () => {
  const title    = modalTitle.value.trim();
  const content  = modalContent.value.trim();
  const category = modalCategory.value;

  if (!title || !content) {
    showToast("Please enter a title and content.", "warning");
    return;
  }

  modalSave.disabled = true;
  modalSave.textContent = "Saving…";

  try {
    const url    = isEditing ? `${NOTES_API}/${editId}` : NOTES_API;
    const method = isEditing ? "PUT" : "POST";

    const res = await fetch(url, {
      method,
      headers: authHeaders(),
      body: JSON.stringify({ title, content, category }),
    });

    if (!res.ok) {
      const d = await res.json();
      showToast(d.message || "Failed to save note.", "error");
    } else {
      noteModalBackdrop.classList.remove("show");
      fetchNotes();
      showToast(isEditing ? "Note updated! ✅" : "Note saved! 🎉", "success");
    }
  } catch (err) {
    showToast("Network error. Is the server running?", "error");
  }

  modalSave.disabled = false;
  modalSave.textContent = "💾 Save Note";
});

// ================================================================
//  DELETE NOTE
// ================================================================
async function deleteNote(id) {
  const card = document.querySelector(`[data-id="${id}"]`);

  if (!confirm("Delete this note permanently?")) return;

  try {
    const res = await fetch(`${NOTES_API}/${id}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer " + token },
    });
    if (!res.ok) throw new Error();
    notesCache = notesCache.filter(n => n._id !== id);
    renderNotes(notesCache);
    updateStats(notesCache);
    showToast("Note deleted.", "info");
  } catch {
    showToast("Failed to delete note.", "error");
  }
}

// ================================================================
//  QUICK ADD
// ================================================================
document.getElementById("quickAddBtn")?.addEventListener("click", async () => {
  const title    = document.getElementById("quickTitle").value.trim();
  const content  = document.getElementById("quickContent").value.trim();
  const category = document.getElementById("quickCategory").value;

  if (!title || !content) { showToast("Enter a title and some content.", "warning"); return; }

  try {
    const res = await fetch(NOTES_API, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ title, content, category }),
    });
    if (!res.ok) throw new Error();
    document.getElementById("quickTitle").value   = "";
    document.getElementById("quickContent").value = "";
    fetchNotes();
    showToast("Note added! 🎉", "success");
  } catch {
    showToast("Failed to add note.", "error");
  }
});

document.getElementById("refreshBtn")?.addEventListener("click", () => {
  fetchNotes();
  showToast("Notes refreshed.", "info");
});

// Global search
document.getElementById("topSearch")?.addEventListener("input", () => renderNotes(notesCache));
document.getElementById("globalSearch")?.addEventListener("input", e => {
  if (document.getElementById("view-dashboard").classList.contains("active")) {
    document.getElementById("topSearch").value = e.target.value;
    renderNotes(notesCache);
  }
});
document.getElementById("categoryFilter")?.addEventListener("change", () => renderNotes(notesCache));

// ================================================================
//  AI FEATURES — NOTE MODAL TOOLBAR
// ================================================================
document.getElementById("aiSummarizeInline")?.addEventListener("click", () => {
  const content = modalContent.value.trim();
  if (!content) { showToast("Write some content first.", "warning"); return; }
  const summary = clientSummarize(content);
  showRewriteModal("✨ AI Summary", summary, modalContent);
});

document.getElementById("aiSimplify")?.addEventListener("click", () => {
  const content = modalContent.value.trim();
  if (!content) { showToast("Write some content first.", "warning"); return; }
  showRewriteModal("📝 Simplified", clientSimplify(content), modalContent);
});

document.getElementById("aiExpand")?.addEventListener("click", () => {
  const content = modalContent.value.trim();
  if (!content) { showToast("Write some content first.", "warning"); return; }
  showRewriteModal("📖 Expanded", clientExpand(content), modalContent);
});

document.getElementById("aiBullets")?.addEventListener("click", () => {
  const content = modalContent.value.trim();
  if (!content) { showToast("Write some content first.", "warning"); return; }
  showRewriteModal("• Bullet Points", clientBullets(content), modalContent);
});

document.getElementById("aiTitle")?.addEventListener("click", () => {
  const content = modalContent.value.trim();
  if (!content) { showToast("Write some content first.", "warning"); return; }
  const title = clientGenerateTitle(content);
  modalTitle.value = title;
  modalTitle.classList.add("ai-highlight");
  setTimeout(() => modalTitle.classList.remove("ai-highlight"), 1600);
  showToast(`AI Title: "${title}"`, "success");
});

document.getElementById("aiTags")?.addEventListener("click", () => {
  const content = modalContent.value.trim() + " " + modalTitle.value;
  if (!content.trim()) { showToast("Write some content first.", "warning"); return; }
  const tags = clientGenerateTags(content);
  renderTags(tags);
  showToast("Tags generated! 🏷", "success");
});

function renderTags(tags) {
  if (!modalTags) return;
  modalTags.innerHTML = tags.map(t =>
    `<span class="tag-chip">${t}</span>`
  ).join("");
}

// ================================================================
//  AI FEATURES — CARD ACTIONS
// ================================================================
async function runNoteAI(note, type) {
  const labels = { summarize: "✨ Summary", simplify: "📝 Simplified", bullets: "• Bullet Points" };
  let result = "";

  if (type === "summarize") result = clientSummarize(note.content);
  else if (type === "simplify") result = clientSimplify(note.content);
  else if (type === "bullets")  result = clientBullets(note.content);

  showRewriteModal(labels[type], result, null);
}

// ================================================================
//  REWRITE MODAL
// ================================================================
const rewriteModal       = document.getElementById("rewriteModal");
const rewriteModalTitle  = document.getElementById("rewriteTitle");
const rewriteResult      = document.getElementById("rewriteResult");
const closeRewriteModal  = document.getElementById("closeRewriteModal");
const copyRewrite        = document.getElementById("copyRewrite");
const applyRewrite       = document.getElementById("applyRewrite");

function showRewriteModal(title, text, targetField = null) {
  rewriteModalTitle.textContent   = title;
  rewriteResult.value             = text;
  rewriteTargetField              = targetField;
  applyRewrite.style.display      = targetField ? "flex" : "none";
  rewriteModal.classList.add("show");
}

closeRewriteModal?.addEventListener("click", () => rewriteModal.classList.remove("show"));
rewriteModal?.addEventListener("click", e => {
  if (e.target === rewriteModal) rewriteModal.classList.remove("show");
});

copyRewrite?.addEventListener("click", () => {
  navigator.clipboard.writeText(rewriteResult.value)
    .then(() => showToast("Copied to clipboard!", "success"))
    .catch(() => showToast("Couldn't copy.", "error"));
});

applyRewrite?.addEventListener("click", () => {
  if (rewriteTargetField) {
    rewriteTargetField.value = rewriteResult.value;
    rewriteTargetField.classList.add("ai-highlight");
    setTimeout(() => rewriteTargetField?.classList.remove("ai-highlight"), 1600);
  }
  rewriteModal.classList.remove("show");
  showToast("Applied to note! ✅", "success");
});

// ================================================================
//  CLIENT-SIDE AI TRANSFORMS
// ================================================================
function clientSummarize(text) {
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
  const keep = Math.max(2, Math.ceil(sentences.length * 0.35));
  const scored = sentences.map((s, i) => ({
    s,
    score: s.split(" ").length * 0.5 + (i === 0 || i === sentences.length - 1 ? 3 : 0),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, keep).map(x => x.s.trim()).join(" ");
}

function clientSimplify(text) {
  return text
    .split(/[.!?]+/)
    .filter(s => s.trim())
    .map(s => {
      const words = s.trim().split(/\s+/);
      return words.slice(0, Math.min(12, words.length)).join(" ") + ".";
    })
    .join(" ");
}

function clientExpand(text) {
  const starters = [
    "To elaborate on this, ",
    "In other words, ",
    "It is worth noting that ",
    "This is significant because ",
    "To put it another way, ",
  ];
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
  return sentences.map((s, i) => {
    if (i % 2 === 1) return s + " " + starters[i % starters.length] + s.trim().toLowerCase().slice(0, 60) + "…";
    return s;
  }).join(" ");
}

function clientBullets(text) {
  const sentences = text.match(/[^.!?\n]+[.!?\n]*|[^\n]+/g) || [text];
  return sentences
    .filter(s => s.trim().length > 10)
    .map(s => "• " + s.trim())
    .join("\n");
}

function clientGenerateTitle(text) {
  const stopWords = new Set(["the","a","an","and","or","but","in","on","at","to","of","for","is","are","was","were","it","this","that","with","from","by","be","as","so"]);
  const words = text.toLowerCase().match(/\b[a-z]{4,}\b/g) || [];
  const freq  = {};
  words.forEach(w => { if (!stopWords.has(w)) freq[w] = (freq[w] || 0) + 1; });
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);
  const title = top.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return title || text.split(" ").slice(0, 5).join(" ");
}

function clientGenerateTags(text) {
  const stopWords = new Set(["the","a","an","and","or","but","in","on","at","to","of","for","is","are","was","were","it","this","that","with","from"]);
  const words = text.toLowerCase().match(/\b[a-z]{4,}\b/g) || [];
  const freq  = {};
  words.forEach(w => { if (!stopWords.has(w)) freq[w] = (freq[w] || 0) + 1; });
  return Object.entries(freq)
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => "#" + w);
}

// ================================================================
//  QUICK ACTIONS (sidebar cards)
// ================================================================
document.getElementById("qaVoice")?.addEventListener("click", () => openVoiceModal());
document.getElementById("qaPDF")?.addEventListener("click",   () => openPdfModal());
document.getElementById("qaNew")?.addEventListener("click",   () => openNoteModal("create"));

// ================================================================
//  FAB SPEED DIAL
// ================================================================
const fabMain    = document.getElementById("fabMain");
const fabOptions = document.getElementById("fabOptions");

fabMain?.addEventListener("click", () => {
  fabMain.classList.toggle("open");
  fabOptions.classList.toggle("show");
});

document.getElementById("fabNote")?.addEventListener("click", () => {
  fabMain.classList.remove("open");
  fabOptions.classList.remove("show");
  showView("dashboard");
  openNoteModal("create");
});

document.getElementById("fabPDF")?.addEventListener("click", () => {
  fabMain.classList.remove("open");
  fabOptions.classList.remove("show");
  openPdfModal();
});

document.getElementById("fabVoice")?.addEventListener("click", () => {
  fabMain.classList.remove("open");
  fabOptions.classList.remove("show");
  openVoiceModal();
});

// Close FAB on outside click
document.addEventListener("click", e => {
  if (fabMain && !fabMain.contains(e.target) && !fabOptions.contains(e.target)) {
    fabMain.classList.remove("open");
    fabOptions.classList.remove("show");
  }
});

// ================================================================
//  PDF UPLOAD + AI
// ================================================================
const pdfModal      = document.getElementById("pdfModal");
const closePdfModal = document.getElementById("closePdfModal");
const pdfDropZone   = document.getElementById("pdfDropZone");
const pdfDropInput  = document.getElementById("pdfDropInput");
const pdfResults    = document.getElementById("pdfResults");
const pdfSummary    = document.getElementById("pdfSummary");
const pdfReset      = document.getElementById("pdfReset");

// Topbar PDF button — require login
function openPdfModal() {
  if (!token) {
    showToast("Please login first to upload a PDF.", "warning");
    openAuthModal("login");
    return;
  }
  // Reset modal to drop-zone state
  if (pdfDropZone)  pdfDropZone.style.display  = "block";
  if (pdfResults)   pdfResults.style.display   = "none";
  if (pdfSummary)   pdfSummary.value           = "";
  pdfModal.classList.add("show");
}

document.getElementById("uploadPDF")?.addEventListener("click", openPdfModal);
// Keep old hidden topbar input in sync (in case browser auto-fires it)
document.getElementById("pdfInput")?.addEventListener("change", e => {
  if (e.target.files[0]) { pdfModal.classList.add("show"); processPdf(e.target.files[0]); }
});

closePdfModal?.addEventListener("click", () => pdfModal.classList.remove("show"));
pdfModal?.addEventListener("click", e => {
  if (e.target === pdfModal) pdfModal.classList.remove("show");
});

// Drop zone click
pdfDropZone?.addEventListener("click", () => pdfDropInput?.click());
pdfDropInput?.addEventListener("change", e => {
  if (e.target.files[0]) processPdf(e.target.files[0]);
});

// Drag & drop
pdfDropZone?.addEventListener("dragover", e => {
  e.preventDefault();
  pdfDropZone.classList.add("drag-over");
});
pdfDropZone?.addEventListener("dragleave", () => pdfDropZone.classList.remove("drag-over"));
pdfDropZone?.addEventListener("drop", e => {
  e.preventDefault();
  pdfDropZone.classList.remove("drag-over");
  const file = e.dataTransfer.files[0];
  if (file?.type === "application/pdf") processPdf(file);
  else showToast("Please drop a PDF file.", "warning");
});

pdfReset?.addEventListener("click", () => {
  pdfResults.style.display = "none";
  pdfDropZone.style.display = "block";
  pdfSummary.value = "";
});

async function processPdf(file) {
  if (!token) {
    showToast("Please login first to upload a PDF.", "warning");
    openAuthModal("login");
    return;
  }

  // Show loading — HuggingFace can take 20–30s on cold start
  showLoading("Processing PDF… This may take up to 30 seconds on first run.");

  const form = new FormData();
  form.append("file", file);

  try {
    const res  = await fetch(`${NOTES_API}/upload`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: form,
    });
    const data = await res.json();
    hideLoading();

    if (!res.ok) {
      showToast(data.message || "PDF processing failed.", "error");
      return;
    }

    // Fill results
    pdfSummary.value = data.summary || "Could not generate summary.";

    // Generate key points + flashcards from extracted text
    const extracted = data.extracted || data.summary || "";
    renderKeyPoints(extracted);
    renderFlashcards(extracted);

    // Switch modal to results view
    if (pdfDropZone)  pdfDropZone.style.display  = "none";
    if (pdfResults)   pdfResults.style.display   = "block";

    // Activate summary tab
    document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    const summaryTab = document.querySelector(".tab[data-tab='summary']");
    const summaryPanel = document.getElementById("tab-summary");
    if (summaryTab)   summaryTab.classList.add("active");
    if (summaryPanel) summaryPanel.classList.add("active");

    showToast("PDF processed! 📄✅", "success");

  } catch (err) {
    hideLoading();
    console.error("processPdf error:", err);
    showToast("Network error. Make sure the backend server is running.", "error");
  }
}

function renderKeyPoints(text) {
  const el = document.getElementById("keyPointsList");
  if (!el) return;
  const sentences = text.match(/[^.!?\n]{30,}[.!?]/g) || [];
  const points    = sentences.slice(0, 8);
  el.innerHTML    = points.length
    ? points.map((p, i) => `
      <div style="display:flex;gap:10px;align-items:flex-start;padding:10px;border-radius:10px;background:var(--border-light)">
        <span style="color:var(--accent);font-weight:700;flex-shrink:0">${i+1}.</span>
        <span style="font-size:13px">${p.trim()}</span>
      </div>`).join("")
    : "<p class='text-muted text-sm'>Not enough content for key points.</p>";
}

function renderFlashcards(text) {
  const el = document.getElementById("flashcardsList");
  if (!el) return;
  const sentences = text.match(/[^.!?\n]{20,}[.!?]/g) || [];
  const cards     = sentences.slice(0, 5);
  el.innerHTML    = cards.length
    ? cards.map((s, i) => {
      const words = s.trim().split(" ");
      const q     = words.slice(0, Math.ceil(words.length * 0.4)).join(" ") + "…?";
      return `
      <div style="border:1px solid var(--border);border-radius:12px;overflow:hidden">
        <div style="padding:12px 14px;background:rgba(99,102,241,0.06);font-size:12px;font-weight:700;color:var(--accent)">Q${i+1}: ${q}</div>
        <div style="padding:12px 14px;font-size:13px;color:var(--text-2)">${s.trim()}</div>
      </div>`;
    }).join("")
    : "<p class='text-muted text-sm'>Not enough content for flashcards.</p>";
}

// Save PDF summary as note
document.getElementById("savePdfNote")?.addEventListener("click", async () => {
  const content = pdfSummary.value.trim();
  if (!content) { showToast("Summary is empty.", "warning"); return; }

  try {
    const res = await fetch(NOTES_API, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ title: "📄 PDF Summary – " + new Date().toLocaleDateString(), content, category: "Study" }),
    });
    if (!res.ok) throw new Error();
    pdfModal.classList.remove("show");
    fetchNotes();
    showToast("PDF saved as note! 📚", "success");
  } catch {
    showToast("Failed to save.", "error");
  }
});

// PDF tabs
document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => {
    const parent = tab.closest(".modal") || tab.closest(".tabs")?.parentElement;
    parent?.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
    parent?.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    tab.classList.add("active");
    const panel = parent?.querySelector(`#tab-${tab.dataset.tab}`);
    if (panel) panel.classList.add("active");
  });
});

// ================================================================
//  VOICE NOTES (Web Speech API)
// ================================================================
const voiceModal       = document.getElementById("voiceModal");
const closeVoiceModal  = document.getElementById("closeVoiceModal");
const voiceTranscript  = document.getElementById("voiceTranscript");
const voiceStatus      = document.getElementById("voiceStatus");
const startVoiceBtn    = document.getElementById("startVoice");
const stopVoiceBtn     = document.getElementById("stopVoice");
const saveVoiceNoteBtn = document.getElementById("saveVoiceNote");
const waveform         = document.getElementById("voiceWaveform");

let recognition = null;

function openVoiceModal() {
  if (voiceTranscript) voiceTranscript.value = "";
  if (voiceStatus)     voiceStatus.textContent = "Press Start to record";
  voiceModal?.classList.add("show");
}

closeVoiceModal?.addEventListener("click", () => {
  recognition?.stop();
  voiceModal.classList.remove("show");
});
voiceModal?.addEventListener("click", e => {
  if (e.target === voiceModal) { recognition?.stop(); voiceModal.classList.remove("show"); }
});

startVoiceBtn?.addEventListener("click", () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    showToast("Speech recognition not supported in this browser.", "error");
    return;
  }

  recognition = new SR();
  recognition.continuous    = true;
  recognition.interimResults = true;
  recognition.lang           = "en-US";

  recognition.onstart = () => {
    voiceStatus.textContent = "🔴 Listening…";
    waveform.classList.remove("paused");
    startVoiceBtn.style.display = "none";
    stopVoiceBtn.style.display  = "inline-flex";
  };

  recognition.onresult = e => {
    let interim = "", final = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) final += t + " ";
      else interim += t;
    }
    voiceTranscript.value = (voiceTranscript.value + final).trimStart() + interim;
  };

  recognition.onerror = err => {
    showToast("Voice error: " + err.error, "error");
    resetVoiceUI();
  };

  recognition.onend = () => resetVoiceUI();

  recognition.start();
});

stopVoiceBtn?.addEventListener("click", () => recognition?.stop());

function resetVoiceUI() {
  voiceStatus.textContent    = "Stopped.";
  waveform.classList.add("paused");
  startVoiceBtn.style.display = "inline-flex";
  stopVoiceBtn.style.display  = "none";
}

saveVoiceNoteBtn?.addEventListener("click", async () => {
  const content  = voiceTranscript.value.trim();
  const category = document.getElementById("voiceCategory").value;
  if (!content) { showToast("Nothing recorded yet.", "warning"); return; }

  const title = "🎙️ " + clientGenerateTitle(content);
  try {
    const res = await fetch(NOTES_API, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ title, content, category }),
    });
    if (!res.ok) throw new Error();
    voiceModal.classList.remove("show");
    recognition?.stop();
    if (token) fetchNotes();
    showToast("Voice note saved! 🎙✅", "success");
  } catch {
    showToast("Failed to save voice note.", "error");
  }
});

// ================================================================
//  PROFILE VIEW
// ================================================================
function renderProfile() {
  if (!currentUser) return;

  const name   = currentUser.name || "User";
  const email  = currentUser.email;
  const since  = new Date(currentUser.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  const initials = currentUser.avatar
    || name.split(" ").map(x => x[0]).join("").toUpperCase();

  document.getElementById("profileAvatarBig").textContent = initials;
  document.getElementById("profileName").textContent       = name;
  document.getElementById("profileEmail").textContent      = email;
  document.getElementById("profileJoined").textContent     = "Member since " + since;

  animateCount("pstatTotal", notesCache.length);
  animateCount("pstatCategories", 4);

  // Recent notes
  const wrap = document.getElementById("profileRecentNotes");
  if (wrap) {
    const recent = [...notesCache].reverse().slice(0, 5);
    wrap.innerHTML = recent.length
      ? recent.map(n => `
        <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-light)">
          <span class="chip ${n.category}">${n.category}</span>
          <span style="font-size:13px;font-weight:500;flex:1">${escapeHtml(n.title)}</span>
          <span class="text-xs text-muted">${new Date(n.createdAt).toLocaleDateString()}</span>
        </div>`).join("")
      : "<p class='text-sm text-muted'>No notes yet.</p>";
  }
}

// ================================================================
//  SETTINGS
// ================================================================
function loadSettingsForm() {
  if (!currentUser) return;
  document.getElementById("settingsName").value   = currentUser.name   || "";
  document.getElementById("settingsEmail").value  = currentUser.email  || "";
  document.getElementById("settingsAvatar").value = currentUser.avatar || "";
}

document.getElementById("saveProfile")?.addEventListener("click", async () => {
  const name   = document.getElementById("settingsName").value.trim();
  const email  = document.getElementById("settingsEmail").value.trim();
  const avatar = document.getElementById("settingsAvatar").value.trim();

  try {
    const res  = await fetch(`${USER_API}/me`, {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify({ name, email, avatar }),
    });
    const data = await res.json();
    if (!res.ok) { showToast("Failed to save profile.", "error"); return; }
    currentUser = data;
    updateAuthUI();
    renderProfile();
    showToast("Profile updated! ✅", "success");
  } catch {
    showToast("Network error.", "error");
  }
});

document.getElementById("changePass")?.addEventListener("click", async () => {
  const oldPassword = document.getElementById("oldPass").value;
  const newPassword = document.getElementById("newPass").value;
  if (!oldPassword || !newPassword) { showToast("Both fields required.", "warning"); return; }

  try {
    const res = await fetch(`${USER_API}/password`, {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify({ oldPassword, newPassword }),
    });
    if (!res.ok) { showToast("Password change failed.", "error"); return; }
    showToast("Password updated! Login again.", "success");
    logout();
  } catch {
    showToast("Network error.", "error");
  }
});

document.getElementById("deleteAccount")?.addEventListener("click", async () => {
  if (!confirm("Are you sure? This will permanently delete your account and all notes.")) return;

  try {
    const res = await fetch(`${USER_API}/me`, {
      method: "DELETE",
      headers: { Authorization: "Bearer " + token },
    });
    if (!res.ok) { showToast("Delete failed.", "error"); return; }
    showToast("Account deleted.", "info");
    logout();
  } catch {
    showToast("Network error.", "error");
  }
});

// ================================================================
//  GRAPH VIEW (interactive canvas)
// ================================================================
function renderGraph() {
  const canvas = document.getElementById("graphCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  const W   = canvas.offsetWidth;
  const H   = canvas.offsetHeight;
  canvas.width  = W;
  canvas.height = H;
  ctx.clearRect(0, 0, W, H);

  if (!notesCache.length) {
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted") || "#6b7280";
    ctx.font = "14px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("No notes to display in graph view.", W / 2, H / 2);
    return;
  }

  const isDark   = document.body.classList.contains("dark");
  const accent   = isDark ? "#818cf8" : "#6366f1";
  const catColors = { Personal: "#8b5cf6", Study: "#3b82f6", Work: "#10b981", Other: "#f59e0b", Document: "#ef4444" };

  // Build nodes
  const nodes = notesCache.slice(0, Math.min(18, notesCache.length)).map((note, i) => {
    const angle  = (i / notesCache.length) * Math.PI * 2;
    const radius = Math.min(W, H) * 0.35;
    return {
      id: note._id,
      title: note.title.slice(0, 16),
      category: note.category,
      x: W / 2 + radius * Math.cos(angle) * (0.7 + Math.random() * 0.3),
      y: H / 2 + radius * Math.sin(angle) * (0.7 + Math.random() * 0.3),
      r: 10 + Math.random() * 6,
    };
  });

  // Draw edges (related notes)
  ctx.strokeStyle = isDark ? "rgba(129,140,248,0.12)" : "rgba(99,102,241,0.10)";
  ctx.lineWidth   = 1;
  nodes.forEach((a, i) => {
    nodes.slice(i + 1).forEach(b => {
      const related = findRelatedNotes(notesCache.find(n => n._id === a.id), notesCache);
      if (related.some(r => r._id === b.id)) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    });
  });

  // Draw nodes
  nodes.forEach(node => {
    const color = catColors[node.category] || accent;

    // Glow
    const grd = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, node.r * 2.5);
    grd.addColorStop(0, color + "44");
    grd.addColorStop(1, "transparent");
    ctx.beginPath();
    ctx.arc(node.x, node.y, node.r * 2.5, 0, Math.PI * 2);
    ctx.fillStyle = grd;
    ctx.fill();

    // Circle
    ctx.beginPath();
    ctx.arc(node.x, node.y, node.r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    // Label
    ctx.fillStyle = isDark ? "#e8eeff" : "#0f1423";
    ctx.font      = "11px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(node.title, node.x, node.y + node.r + 14);
  });
}

// ================================================================
//  LANDING PAGE BUTTONS
// ================================================================
document.getElementById("heroStartBtn")?.addEventListener("click",  () => openAuthModal("signup"));
document.getElementById("heroDemoBtn")?.addEventListener("click",   () => showView("dashboard"));
document.getElementById("footerStartBtn")?.addEventListener("click",() => openAuthModal("signup"));
document.getElementById("footerLoginBtn")?.addEventListener("click",() => openAuthModal("login"));
document.getElementById("landingSignup")?.addEventListener("click", () => openAuthModal("signup"));

document.getElementById("authReqLoginBtn")?.addEventListener("click", () => openAuthModal("login"));
document.getElementById("authReqSignupBtn")?.addEventListener("click",() => openAuthModal("signup"));

// ================================================================
//  LOGOUT BUTTON (sidebar)
// ================================================================
// (handled inside updateAuthUI via .onclick)
// make sure sidebar user opens profile
document.getElementById("sidebarUser")?.addEventListener("click", () => showView("profile"));

// ================================================================
//  INIT
// ================================================================
(async function init() {
  if (token) {
    showLoading("Loading your notes…");
    await loadCurrentUser();
    hideLoading();
  }

  updateAuthUI();
  showView("home");
  updateDashboardHeader();

  if (token) {
    fetchNotes();
  }

  // Set today's date in dashboard
  const dashDate = document.getElementById("dashDate");
  if (dashDate) {
    dashDate.textContent = new Date().toLocaleDateString("en-US", {
      weekday: "long", year: "numeric", month: "long", day: "numeric",
    });
  }
})();
