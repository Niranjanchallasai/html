/* ==========================================================
   FinVault — Personal Expense Tracker Logic
   Pure Vanilla JavaScript + Chart.js + Browser LocalStorage
   ========================================================== */

"use strict";

/* ----------------------------------------------------------
   1. CONSTANTS & CONFIGURATION
   ---------------------------------------------------------- */
const STORAGE_KEYS = {
  USERS: "pet_users",
  SESSION: "pet_session",
  TX_PREFIX: "pet_transactions_"
};

const CATEGORIES = [
  { name: "Food", color: "#f97316", icon: "🍽️" },
  { name: "Shopping", color: "#ec4899", icon: "🛍️" },
  { name: "Transport", color: "#3b82f6", icon: "🚗" },
  { name: "Bills", color: "#eab308", icon: "🧾" },
  { name: "Entertainment", color: "#a855f7", icon: "🎬" },
  { name: "Health", color: "#14b8a6", icon: "🩺" },
  { name: "Education", color: "#6366f1", icon: "📚" },
  { name: "Salary", color: "#10b981", icon: "💼" },
  { name: "Business", color: "#06b6d4", icon: "📈" },
  { name: "Other", color: "#64748b", icon: "📦" }
];

const VIEW_META = {
  dashboard: {
    title: "Dashboard",
    subtitle: "Your financial overview at a glance"
  },
  transactions: {
    title: "Transactions",
    subtitle: "Search, filter, edit, and manage all records"
  },
  analytics: {
    title: "Analytics",
    subtitle: "Visual insights into monthly trends and category spending"
  }
};

/* ----------------------------------------------------------
   2. APPLICATION STATE
   ---------------------------------------------------------- */
let currentUser = null;
let transactions = [];
let activeView = "dashboard";
let pendingDeleteId = null;

const chartInstances = {
  monthlyBar: null,
  categoryDoughnut: null,
  spendingAnalytics: null
};

/* ----------------------------------------------------------
   3. UTILITY HELPERS
   ---------------------------------------------------------- */

/**
 * Safely parse JSON from LocalStorage with a fallback value.
 */
function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (err) {
    console.error("Failed to parse LocalStorage data:", err);
    return fallback;
  }
}

/**
 * Escape HTML special characters to prevent XSS when inserting user text.
 */
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = String(text ?? "");
  return div.innerHTML;
}

/**
 * Educational demo-only password hash.
 * IMPORTANT: Client-side hashing + LocalStorage is ONLY for college demonstrations.
 * Real-world production apps must authenticate on a secure backend using bcrypt/Argon2.
 */
function hashPasswordDemo(password) {
  let hash = 2166136261;
  const input = String(password);
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return "demo_" + (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Format numeric values cleanly as USD currency (e.g., $1,250.00 or -$45.00).
 */
function formatCurrency(amount) {
  const num = Number(amount) || 0;
  const formattedAbs = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Math.abs(num));
  return num < 0 ? `-${formattedAbs}` : formattedAbs;
}

/**
 * Format YYYY-MM-DD into a human-friendly date string (e.g., Nov 27, 2026).
 */
function formatDisplayDate(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || "";
  const [year, month, day] = dateStr.split("-").map(Number);
  const dateObj = new Date(year, month - 1, day);
  return dateObj.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

/**
 * Format YYYY-MM into Month Year (e.g., Nov 2026).
 */
function formatMonthLabel(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || "";
  const [year, month] = ym.split("-").map(Number);
  const dateObj = new Date(year, month - 1, 1);
  return dateObj.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short"
  });
}

/**
 * Return today's date in YYYY-MM-DD local format.
 */
function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Get current YYYY-MM string.
 */
function getCurrentMonthKey() {
  return getTodayDateString().slice(0, 7);
}

/**
 * Get category metadata (color and icon).
 */
function getCategoryMeta(categoryName) {
  return (
    CATEGORIES.find((cat) => cat.name === categoryName) ||
    CATEGORIES[CATEGORIES.length - 1]
  );
}

/**
 * Display a brief floating toast notification.
 */
function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3200);
}

/* ----------------------------------------------------------
   4. LOCALSTORAGE DATA LAYER
   ---------------------------------------------------------- */

function getUsers() {
  const data = safeJsonParse(localStorage.getItem(STORAGE_KEYS.USERS), []);
  return Array.isArray(data) ? data : [];
}

function saveUsers(users) {
  if (!Array.isArray(users)) {
    throw new Error("Users collection must be an array.");
  }
  localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
}

function getSession() {
  const session = safeJsonParse(localStorage.getItem(STORAGE_KEYS.SESSION), null);
  if (session && session.userId && session.email) {
    return session;
  }
  return null;
}

function saveSession(session) {
  localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
}

function clearSession() {
  localStorage.removeItem(STORAGE_KEYS.SESSION);
}

function getUserTransactionsKey(userId) {
  return `${STORAGE_KEYS.TX_PREFIX}${userId}`;
}

/**
 * Validate a single transaction object before storing or loading.
 */
function isValidTransactionRecord(tx) {
  if (!tx || typeof tx !== "object") return false;
  const validType = tx.type === "income" || tx.type === "expense";
  const validDesc = typeof tx.description === "string" && tx.description.trim().length > 0;
  const validAmount = typeof tx.amount === "number" && Number.isFinite(tx.amount) && tx.amount > 0;
  const validCat = CATEGORIES.some((c) => c.name === tx.category);
  const validDate = typeof tx.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tx.date);
  return validType && validDesc && validAmount && validCat && validDate;
}

function loadUserTransactions(userId) {
  if (!userId) return [];
  const raw = localStorage.getItem(getUserTransactionsKey(userId));
  const parsed = safeJsonParse(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((tx) => isValidTransactionRecord(tx) && tx.userId === userId);
}

function saveUserTransactions(userId, list) {
  if (!userId || !Array.isArray(list)) {
    throw new Error("Invalid user or transaction list.");
  }
  const validated = list.filter((tx) => isValidTransactionRecord(tx) && tx.userId === userId);
  localStorage.setItem(getUserTransactionsKey(userId), JSON.stringify(validated));
}

/* ----------------------------------------------------------
   5. AUTHENTICATION SYSTEM (LOGIN, REGISTER, SESSION, LOGOUT)
   ---------------------------------------------------------- */

function showAuthAlert(message, type = "error") {
  const alertEl = document.getElementById("authAlert");
  alertEl.textContent = message;
  alertEl.className = `auth-alert ${type}`;
  alertEl.classList.remove("hidden");
}

function clearAuthAlert() {
  const alertEl = document.getElementById("authAlert");
  alertEl.textContent = "";
  alertEl.classList.add("hidden");
}

function switchAuthTab(mode) {
  clearAuthAlert();
  const loginTab = document.getElementById("loginTabBtn");
  const registerTab = document.getElementById("registerTabBtn");
  const loginForm = document.getElementById("loginForm");
  const registerForm = document.getElementById("registerForm");

  const isLogin = mode === "login";
  loginTab.classList.toggle("active", isLogin);
  registerTab.classList.toggle("active", !isLogin);
  loginTab.setAttribute("aria-selected", String(isLogin));
  registerTab.setAttribute("aria-selected", String(!isLogin));

  loginForm.classList.toggle("hidden", !isLogin);
  registerForm.classList.toggle("hidden", isLogin);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function handleRegister(event) {
  event.preventDefault();
  clearAuthAlert();

  const fullName = document.getElementById("regFullName").value.trim();
  const email = document.getElementById("regEmail").value.trim().toLowerCase();
  const password = document.getElementById("regPassword").value;
  const confirmPassword = document.getElementById("regConfirmPassword").value;

  if (fullName.length < 2) {
    showAuthAlert("Please enter your full name (at least 2 characters).");
    return;
  }

  if (!isValidEmail(email)) {
    showAuthAlert("Please enter a valid email address.");
    return;
  }

  if (password.length < 6) {
    showAuthAlert("Password must be at least 6 characters long.");
    return;
  }

  if (password !== confirmPassword) {
    showAuthAlert("Passwords do not match. Please re-enter carefully.");
    return;
  }

  const users = getUsers();
  const duplicateUser = users.find((u) => u.email.toLowerCase() === email);
  if (duplicateUser) {
    showAuthAlert("An account with this email already exists. Please sign in instead.");
    return;
  }

  const newUser = {
    id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fullName,
    email,
    passwordHash: hashPasswordDemo(password),
    createdAt: new Date().toISOString()
  };

  users.push(newUser);
  saveUsers(users);

  // Initialize an empty transaction store for the new user
  saveUserTransactions(newUser.id, []);

  document.getElementById("registerForm").reset();
  switchAuthTab("login");
  document.getElementById("loginEmail").value = email;
  showAuthAlert("Registration successful! You can now sign in with your credentials.", "success");
}

function handleLogin(event) {
  event.preventDefault();
  clearAuthAlert();

  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value;

  if (!isValidEmail(email)) {
    showAuthAlert("Please enter a valid email address.");
    return;
  }

  if (!password) {
    showAuthAlert("Please enter your password.");
    return;
  }

  const users = getUsers();
  const matchedUser = users.find((u) => u.email.toLowerCase() === email);

  if (!matchedUser || matchedUser.passwordHash !== hashPasswordDemo(password)) {
    showAuthAlert("Invalid email or password. Please try again.");
    return;
  }

  const session = {
    userId: matchedUser.id,
    fullName: matchedUser.fullName,
    email: matchedUser.email,
    loggedInAt: new Date().toISOString()
  };

  saveSession(session);
  document.getElementById("loginForm").reset();
  enterApp(session);
  showToast(`Welcome back, ${matchedUser.fullName}!`, "success");
}

function enterApp(session) {
  currentUser = session;
  transactions = loadUserTransactions(session.userId);

  document.getElementById("authView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");

  updateSidebarUserCard(session);
  resetTransactionFilters();
  switchView("dashboard");
  renderApp();
}

function handleLogout() {
  clearSession();
  currentUser = null;
  transactions = [];
  pendingDeleteId = null;

  destroyAllCharts();
  closeTransactionModal();
  closeDeleteModal();
  closeMobileSidebar();
  resetTransactionFilters();

  document.getElementById("appView").classList.add("hidden");
  document.getElementById("authView").classList.remove("hidden");
  switchAuthTab("login");
  showAuthAlert("You have been logged out safely.", "success");
}

function updateSidebarUserCard(session) {
  const parts = session.fullName.trim().split(/\s+/);
  const initials =
    parts.length >= 2
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : session.fullName.slice(0, 2).toUpperCase();

  document.getElementById("userAvatar").textContent = initials || "U";
  document.getElementById("userDisplayName").textContent = session.fullName;
  document.getElementById("userDisplayEmail").textContent = session.email;
}

/* ----------------------------------------------------------
   6. NAVIGATION & VIEW MANAGEMENT
   ---------------------------------------------------------- */

function switchView(viewName) {
  activeView = VIEW_META[viewName] ? viewName : "dashboard";

  // Update active state on sidebar navigation items
  document.querySelectorAll(".nav-item[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === activeView);
  });

  // Update header title & subtitle
  const meta = VIEW_META[activeView];
  document.getElementById("pageTitle").textContent = meta.title;
  document.getElementById("pageSubtitle").textContent = meta.subtitle;

  // Toggle visibility of workspace sections
  const kpiSection = document.getElementById("kpiSection");
  const monthlySummarySection = document.getElementById("monthlySummarySection");
  const chartsSection = document.getElementById("chartsSection");
  const analyticsTableSection = document.getElementById("analyticsTableSection");
  const recentSection = document.getElementById("recentSection");
  const transactionsSection = document.getElementById("transactionsSection");

  kpiSection.classList.toggle("hidden", activeView !== "dashboard");
  monthlySummarySection.classList.toggle("hidden", activeView === "transactions");
  chartsSection.classList.toggle("hidden", activeView === "transactions");
  analyticsTableSection.classList.toggle("hidden", activeView !== "analytics");
  recentSection.classList.toggle("hidden", activeView !== "dashboard");
  transactionsSection.classList.toggle("hidden", activeView !== "transactions");

  closeMobileSidebar();

  // Re-render charts cleanly when charts section becomes visible
  if (activeView === "dashboard" || activeView === "analytics") {
    updateAllCharts();
  }
}

function openMobileSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("sidebarOverlay").classList.remove("hidden");
}

function closeMobileSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarOverlay").classList.add("hidden");
}

/* ----------------------------------------------------------
   7. DASHBOARD CALCULATIONS & RENDERING
   ---------------------------------------------------------- */

function sortTransactionsDesc(list) {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  });
}

function renderKPIs() {
  let totalIncome = 0;
  let totalExpenses = 0;
  let incomeCount = 0;
  let expenseCount = 0;

  transactions.forEach((tx) => {
    if (tx.type === "income") {
      totalIncome += tx.amount;
      incomeCount += 1;
    } else {
      totalExpenses += tx.amount;
      expenseCount += 1;
    }
  });

  const balance = totalIncome - totalExpenses;
  const balanceEl = document.getElementById("totalBalance");
  balanceEl.textContent = formatCurrency(balance);
  balanceEl.classList.toggle("text-expense", balance < 0);
  balanceEl.classList.toggle("text-income", balance > 0);

  const statusEl = document.getElementById("balanceStatus");
  if (transactions.length === 0) {
    statusEl.textContent = "No transactions recorded yet";
  } else if (balance >= 0) {
    statusEl.textContent = "Positive net cash balance";
  } else {
    statusEl.textContent = "Expenses exceed total income";
  }

  document.getElementById("totalIncome").textContent = formatCurrency(totalIncome);
  document.getElementById("incomeCount").textContent = `${incomeCount} income ${incomeCount === 1 ? "entry" : "entries"}`;

  document.getElementById("totalExpenses").textContent = formatCurrency(totalExpenses);
  document.getElementById("expenseCount").textContent = `${expenseCount} expense ${expenseCount === 1 ? "entry" : "entries"}`;
}

function populateMonthSelectors() {
  const monthSet = new Set();
  monthSet.add(getCurrentMonthKey());

  transactions.forEach((tx) => {
    if (tx.date) monthSet.add(tx.date.slice(0, 7));
  });

  const sortedMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

  // Populate Dashboard/Analytics monthly overview selector
  const overviewSelect = document.getElementById("overviewMonthSelect");
  const prevOverviewVal = overviewSelect.value;
  overviewSelect.innerHTML = sortedMonths
    .map((ym) => `<option value="${ym}">${formatMonthLabel(ym)}</option>`)
    .join("");

  if (prevOverviewVal && sortedMonths.includes(prevOverviewVal)) {
    overviewSelect.value = prevOverviewVal;
  } else {
    // Prefer latest month with transactions if current month has none
    const txMonths = Array.from(new Set(transactions.map((t) => t.date.slice(0, 7)))).sort((a, b) =>
      b.localeCompare(a)
    );
    overviewSelect.value = txMonths[0] || getCurrentMonthKey();
  }

  // Populate Transactions page month filter
  const monthFilter = document.getElementById("monthFilter");
  const prevFilterVal = monthFilter.value || "all";
  monthFilter.innerHTML =
    `<option value="all">All Months</option>` +
    sortedMonths.map((ym) => `<option value="${ym}">${formatMonthLabel(ym)}</option>`).join("");
  monthFilter.value = prevFilterVal === "all" || sortedMonths.includes(prevFilterVal) ? prevFilterVal : "all";
}

function renderMonthlySummary() {
  const selectedMonth = document.getElementById("overviewMonthSelect").value || getCurrentMonthKey();
  const monthTxs = transactions.filter((tx) => tx.date.startsWith(selectedMonth));

  let mIncome = 0;
  let mExpense = 0;
  monthTxs.forEach((tx) => {
    if (tx.type === "income") mIncome += tx.amount;
    else mExpense += tx.amount;
  });

  const mNet = mIncome - mExpense;
  const savingsRate = mIncome > 0 ? Math.round((mNet / mIncome) * 100) : 0;

  document.getElementById("monthlyIncomeVal").textContent = formatCurrency(mIncome);
  document.getElementById("monthlyExpenseVal").textContent = formatCurrency(mExpense);

  const netEl = document.getElementById("monthlyNetVal");
  netEl.textContent = formatCurrency(mNet);
  netEl.className = "mini-stat-value " + (mNet > 0 ? "text-income" : mNet < 0 ? "text-expense" : "");

  document.getElementById("monthlySavingsRate").textContent = `${savingsRate}%`;
}

function renderRecentTransactions() {
  const container = document.getElementById("recentTransactionsList");
  const recent = sortTransactionsDesc(transactions).slice(0, 5);

  if (recent.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p>No transactions yet. Click <strong>+ Add Income</strong>, <strong>+ Add Expense</strong>, or <strong>Load Sample Data</strong> to begin.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = recent
    .map((tx) => {
      const cat = getCategoryMeta(tx.category);
      const isIncome = tx.type === "income";
      const sign = isIncome ? "+" : "-";

      return `
        <div class="recent-item">
          <div class="recent-info">
            <div class="tx-icon-box" style="background: ${cat.color}22; color: ${cat.color};">
              ${cat.icon}
            </div>
            <div>
              <p class="tx-title">${escapeHtml(tx.description)}</p>
              <p class="tx-sub">${escapeHtml(tx.category)} &bull; ${formatDisplayDate(tx.date)}</p>
            </div>
          </div>
          <div class="recent-right">
            <span class="tx-amount ${isIncome ? "text-income" : "text-expense"}">
              ${sign}${formatCurrency(tx.amount)}
            </span>
            <div class="action-btns">
              <button type="button" class="btn-action edit" data-action="edit" data-id="${tx.id}">Edit</button>
              <button type="button" class="btn-action delete" data-action="delete" data-id="${tx.id}">Delete</button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

/* ----------------------------------------------------------
   8. TRANSACTION FILTERING & TABLE RENDERING
   ---------------------------------------------------------- */

function populateCategoryDropdowns() {
  const categoryOptions = CATEGORIES.map(
    (c) => `<option value="${c.name}">${c.icon} ${c.name}</option>`
  ).join("");

  document.getElementById("txCategory").innerHTML = categoryOptions;
  document.getElementById("categoryFilter").innerHTML =
    `<option value="all">All Categories</option>` +
    CATEGORIES.map((c) => `<option value="${c.name}">${c.name}</option>`).join("");
}

function getFilteredTransactions() {
  const searchQuery = document.getElementById("searchInput").value.trim().toLowerCase();
  const typeFilter = document.getElementById("typeFilter").value;
  const categoryFilter = document.getElementById("categoryFilter").value;
  const monthFilter = document.getElementById("monthFilter").value;

  return sortTransactionsDesc(transactions).filter((tx) => {
    const matchesSearch =
      !searchQuery ||
      tx.description.toLowerCase().includes(searchQuery) ||
      tx.category.toLowerCase().includes(searchQuery);

    const matchesType = typeFilter === "all" || tx.type === typeFilter;
    const matchesCategory = categoryFilter === "all" || tx.category === categoryFilter;
    const matchesMonth = monthFilter === "all" || tx.date.startsWith(monthFilter);

    return matchesSearch && matchesType && matchesCategory && matchesMonth;
  });
}

function renderTransactionsTable() {
  const filtered = getFilteredTransactions();
  const tbody = document.getElementById("transactionsTableBody");
  const emptyEl = document.getElementById("transactionsEmpty");

  let fIncome = 0;
  let fExpense = 0;
  filtered.forEach((tx) => {
    if (tx.type === "income") fIncome += tx.amount;
    else fExpense += tx.amount;
  });

  const fNet = fIncome - fExpense;
  document.getElementById("filteredCount").textContent = String(filtered.length);
  document.getElementById("filteredIncome").textContent = formatCurrency(fIncome);
  document.getElementById("filteredExpense").textContent = formatCurrency(fExpense);
  const fNetEl = document.getElementById("filteredNet");
  fNetEl.textContent = formatCurrency(fNet);
  fNetEl.className = fNet > 0 ? "text-income" : fNet < 0 ? "text-expense" : "";

  if (filtered.length === 0) {
    tbody.innerHTML = "";
    emptyEl.classList.remove("hidden");
    return;
  }

  emptyEl.classList.add("hidden");
  tbody.innerHTML = filtered
    .map((tx) => {
      const cat = getCategoryMeta(tx.category);
      const isIncome = tx.type === "income";
      const sign = isIncome ? "+" : "-";

      return `
        <tr>
          <td>${formatDisplayDate(tx.date)}</td>
          <td><strong>${escapeHtml(tx.description)}</strong></td>
          <td>
            <span class="category-pill">
              <span class="color-dot" style="background: ${cat.color};"></span>
              ${escapeHtml(tx.category)}
            </span>
          </td>
          <td>
            <span class="type-badge ${tx.type}">${tx.type}</span>
          </td>
          <td class="text-right">
            <strong class="${isIncome ? "text-income" : "text-expense"}">
              ${sign}${formatCurrency(tx.amount)}
            </strong>
          </td>
          <td class="text-right">
            <div class="action-btns">
              <button type="button" class="btn-action edit" data-action="edit" data-id="${tx.id}">Edit</button>
              <button type="button" class="btn-action delete" data-action="delete" data-id="${tx.id}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

function resetTransactionFilters() {
  document.getElementById("searchInput").value = "";
  document.getElementById("typeFilter").value = "all";
  document.getElementById("categoryFilter").value = "all";
  document.getElementById("monthFilter").value = "all";
}

function renderAnalyticsTable() {
  const tbody = document.getElementById("analyticsCategoryTableBody");
  const expenses = transactions.filter((tx) => tx.type === "expense");
  const totalExpense = expenses.reduce((sum, tx) => sum + tx.amount, 0);

  if (expenses.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4" class="empty-state">No expense records available to analyze.</td>
      </tr>
    `;
    return;
  }

  const summaryMap = {};
  expenses.forEach((tx) => {
    if (!summaryMap[tx.category]) {
      summaryMap[tx.category] = { category: tx.category, count: 0, total: 0 };
    }
    summaryMap[tx.category].count += 1;
    summaryMap[tx.category].total += tx.amount;
  });

  const sorted = Object.values(summaryMap).sort((a, b) => b.total - a.total);
  tbody.innerHTML = sorted
    .map((item) => {
      const cat = getCategoryMeta(item.category);
      const pct = totalExpense > 0 ? ((item.total / totalExpense) * 100).toFixed(1) : "0.0";
      return `
        <tr>
          <td>
            <span class="category-pill">
              <span class="color-dot" style="background: ${cat.color};"></span>
              ${cat.icon} ${escapeHtml(item.category)}
            </span>
          </td>
          <td>${item.count}</td>
          <td><strong>${formatCurrency(item.total)}</strong></td>
          <td>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${pct}%; background: ${cat.color};"></div>
            </div>
            <span>${pct}%</span>
          </td>
        </tr>
      `;
    })
    .join("");
}

/* ----------------------------------------------------------
   9. TRANSACTION CRUD MODALS (ADD, EDIT, DELETE)
   ---------------------------------------------------------- */

function setModalTypeSelection(type) {
  document.querySelectorAll('input[name="txType"]').forEach((radio) => {
    radio.checked = radio.value === type;
  });
}

function openTransactionModal({ mode = "add", defaultType = "expense", transactionId = null } = {}) {
  const modal = document.getElementById("transactionModal");
  const form = document.getElementById("transactionForm");
  const errorEl = document.getElementById("txFormError");
  errorEl.classList.add("hidden");
  errorEl.textContent = "";
  form.reset();

  if (mode === "edit" && transactionId) {
    const existing = transactions.find((t) => t.id === transactionId);
    if (!existing) {
      showToast("Transaction not found.", "error");
      return;
    }

    document.getElementById("modalTitle").textContent = "Edit Transaction";
    document.getElementById("saveTransactionBtn").textContent = "Update Transaction";
    document.getElementById("editTransactionId").value = existing.id;
    setModalTypeSelection(existing.type);
    document.getElementById("txDescription").value = existing.description;
    document.getElementById("txAmount").value = existing.amount.toFixed(2);
    document.getElementById("txCategory").value = existing.category;
    document.getElementById("txDate").value = existing.date;
  } else {
    document.getElementById("modalTitle").textContent = "Add Transaction";
    document.getElementById("saveTransactionBtn").textContent = "Save Transaction";
    document.getElementById("editTransactionId").value = "";
    setModalTypeSelection(defaultType);
    document.getElementById("txDate").value = getTodayDateString();
    document.getElementById("txCategory").value = defaultType === "income" ? "Salary" : "Food";
  }

  modal.classList.remove("hidden");
  document.getElementById("txDescription").focus();
}

function closeTransactionModal() {
  document.getElementById("transactionModal").classList.add("hidden");
}

function handleTransactionSubmit(event) {
  event.preventDefault();
  if (!currentUser) return;

  const errorEl = document.getElementById("txFormError");
  errorEl.classList.add("hidden");

  const editId = document.getElementById("editTransactionId").value.trim();
  const typeInput = document.querySelector('input[name="txType"]:checked');
  const type = typeInput ? typeInput.value : "expense";
  const description = document.getElementById("txDescription").value.trim();
  const amountRaw = document.getElementById("txAmount").value;
  const amount = Number(parseFloat(amountRaw).toFixed(2));
  const category = document.getElementById("txCategory").value;
  const date = document.getElementById("txDate").value;

  if (!description) {
    errorEl.textContent = "Please enter a transaction description.";
    errorEl.classList.remove("hidden");
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    errorEl.textContent = "Please enter a valid positive amount greater than 0.";
    errorEl.classList.remove("hidden");
    return;
  }

  if (!CATEGORIES.some((c) => c.name === category)) {
    errorEl.textContent = "Please select a valid category.";
    errorEl.classList.remove("hidden");
    return;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    errorEl.textContent = "Please select a valid transaction date.";
    errorEl.classList.remove("hidden");
    return;
  }

  if (editId) {
    const index = transactions.findIndex(
      (t) => t.id === editId && t.userId === currentUser.userId
    );
    if (index === -1) {
      errorEl.textContent = "Unable to locate the transaction to update.";
      errorEl.classList.remove("hidden");
      return;
    }

    transactions[index] = {
      ...transactions[index],
      type,
      description,
      amount,
      category,
      date,
      updatedAt: new Date().toISOString()
    };

    saveUserTransactions(currentUser.userId, transactions);
    closeTransactionModal();
    renderApp();
    showToast("Transaction updated successfully.", "success");
  } else {
    const newTx = {
      id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      userId: currentUser.userId,
      type,
      description,
      amount,
      category,
      date,
      createdAt: new Date().toISOString()
    };

    transactions.push(newTx);
    saveUserTransactions(currentUser.userId, transactions);
    closeTransactionModal();
    renderApp();
    showToast("Transaction added successfully.", "success");
  }
}

function openDeleteModal(txId) {
  const target = transactions.find((t) => t.id === txId);
  if (!target) return;

  pendingDeleteId = txId;
  document.getElementById("deleteConfirmMessage").textContent =
    `Delete "${target.description}" (${formatCurrency(target.amount)})? This action cannot be undone.`;
  document.getElementById("deleteModal").classList.remove("hidden");
}

function closeDeleteModal() {
  pendingDeleteId = null;
  document.getElementById("deleteModal").classList.add("hidden");
}

function confirmDeleteTransaction() {
  if (!currentUser || !pendingDeleteId) return;

  transactions = transactions.filter((t) => t.id !== pendingDeleteId);
  saveUserTransactions(currentUser.userId, transactions);
  closeDeleteModal();
  renderApp();
  showToast("Transaction deleted.", "info");
}

/* ----------------------------------------------------------
   10. CHART.JS INTERACTIVE CHARTS
   ---------------------------------------------------------- */

function destroyChart(key) {
  if (chartInstances[key]) {
    chartInstances[key].destroy();
    chartInstances[key] = null;
  }
}

function destroyAllCharts() {
  destroyChart("monthlyBar");
  destroyChart("categoryDoughnut");
  destroyChart("spendingAnalytics");
}

function updateAllCharts() {
  if (typeof Chart === "undefined") {
    document.getElementById("monthlyBarEmpty").classList.remove("hidden");
    document.getElementById("monthlyBarEmpty").textContent =
      "Chart.js could not be loaded. Check your internet connection.";
    document.getElementById("doughnutEmpty").classList.remove("hidden");
    document.getElementById("spendingChartEmpty").classList.remove("hidden");
    return;
  }

  renderMonthlyBarChart();
  renderCategoryDoughnutChart();
  renderSpendingAnalyticsChart();
}

/**
 * Chart 1: Bar Chart — Monthly Income vs Expenses
 */
function renderMonthlyBarChart() {
  const emptyEl = document.getElementById("monthlyBarEmpty");
  const canvas = document.getElementById("monthlyBarChart");

  if (transactions.length === 0) {
    destroyChart("monthlyBar");
    emptyEl.classList.remove("hidden");
    return;
  }
  emptyEl.classList.add("hidden");

  const monthlyMap = {};
  transactions.forEach((tx) => {
    const ym = tx.date.slice(0, 7);
    if (!monthlyMap[ym]) {
      monthlyMap[ym] = { income: 0, expense: 0 };
    }
    if (tx.type === "income") monthlyMap[ym].income += tx.amount;
    else monthlyMap[ym].expense += tx.amount;
  });

  const sortedMonths = Object.keys(monthlyMap).sort();
  const labels = sortedMonths.map((ym) => formatMonthLabel(ym));
  const incomeData = sortedMonths.map((ym) => Number(monthlyMap[ym].income.toFixed(2)));
  const expenseData = sortedMonths.map((ym) => Number(monthlyMap[ym].expense.toFixed(2)));

  destroyChart("monthlyBar");
  chartInstances.monthlyBar = new Chart(canvas.getContext("2d"), {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Income",
          data: incomeData,
          backgroundColor: "rgba(16, 185, 129, 0.85)",
          borderColor: "#10b981",
          borderWidth: 1,
          borderRadius: 6
        },
        {
          label: "Expenses",
          data: expenseData,
          backgroundColor: "rgba(244, 63, 94, 0.85)",
          borderColor: "#f43f5e",
          borderWidth: 1,
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: { color: "#cbd5e1", font: { family: "Inter, sans-serif", size: 12 } }
        },
        tooltip: {
          backgroundColor: "#0f172a",
          borderColor: "rgba(139, 92, 246, 0.5)",
          borderWidth: 1,
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}`
          }
        }
      },
      scales: {
        x: {
          ticks: { color: "#94a3b8" },
          grid: { color: "rgba(148, 163, 184, 0.08)" }
        },
        y: {
          beginAtZero: true,
          ticks: {
            color: "#94a3b8",
            callback: (val) => `$${val}`
          },
          grid: { color: "rgba(148, 163, 184, 0.08)" }
        }
      }
    }
  });
}

/**
 * Compute aggregated expense totals per category sorted descending.
 */
function getCategoryExpenseSummary() {
  const totals = {};
  transactions
    .filter((tx) => tx.type === "expense")
    .forEach((tx) => {
      totals[tx.category] = (totals[tx.category] || 0) + tx.amount;
    });

  return Object.entries(totals)
    .map(([category, amount]) => ({
      category,
      amount: Number(amount.toFixed(2)),
      meta: getCategoryMeta(category)
    }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Chart 2: Doughnut Chart — Category-wise Expense Distribution
 */
function renderCategoryDoughnutChart() {
  const emptyEl = document.getElementById("doughnutEmpty");
  const listEl = document.getElementById("categoryBreakdownList");
  const canvas = document.getElementById("categoryDoughnutChart");

  const summary = getCategoryExpenseSummary();
  if (summary.length === 0) {
    destroyChart("categoryDoughnut");
    emptyEl.classList.remove("hidden");
    listEl.innerHTML = "";
    return;
  }

  emptyEl.classList.add("hidden");
  const totalExpense = summary.reduce((acc, item) => acc + item.amount, 0);

  destroyChart("categoryDoughnut");
  chartInstances.categoryDoughnut = new Chart(canvas.getContext("2d"), {
    type: "doughnut",
    data: {
      labels: summary.map((s) => s.category),
      datasets: [
        {
          data: summary.map((s) => s.amount),
          backgroundColor: summary.map((s) => s.meta.color),
          borderColor: "#131d35",
          borderWidth: 2,
          hoverOffset: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "66%",
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            color: "#cbd5e1",
            boxWidth: 12,
            padding: 12,
            font: { family: "Inter, sans-serif", size: 11 }
          }
        },
        tooltip: {
          backgroundColor: "#0f172a",
          borderColor: "rgba(139, 92, 246, 0.5)",
          borderWidth: 1,
          callbacks: {
            label: (ctx) => {
              const val = ctx.parsed;
              const pct = totalExpense > 0 ? ((val / totalExpense) * 100).toFixed(1) : "0.0";
              return `${ctx.label}: ${formatCurrency(val)} (${pct}%)`;
            }
          }
        }
      }
    }
  });

  // Render top 4 category breakdown items under the doughnut
  listEl.innerHTML = summary
    .slice(0, 4)
    .map((item) => {
      const pct = totalExpense > 0 ? ((item.amount / totalExpense) * 100).toFixed(1) : "0.0";
      return `
        <div class="breakdown-item">
          <div class="breakdown-left">
            <span class="color-dot" style="background: ${item.meta.color};"></span>
            <span>${item.meta.icon} ${escapeHtml(item.category)}</span>
          </div>
          <div class="breakdown-right">
            <span>${formatCurrency(item.amount)}</span>
            <span class="breakdown-pct">${pct}%</span>
          </div>
        </div>
      `;
    })
    .join("");
}

/**
 * Chart 3: Analytics Chart — Spending by Category (Horizontal Bar Chart)
 */
function renderSpendingAnalyticsChart() {
  const emptyEl = document.getElementById("spendingChartEmpty");
  const canvas = document.getElementById("spendingAnalyticsChart");

  const summary = getCategoryExpenseSummary();
  if (summary.length === 0) {
    destroyChart("spendingAnalytics");
    emptyEl.classList.remove("hidden");
    return;
  }

  emptyEl.classList.add("hidden");

  destroyChart("spendingAnalytics");
  chartInstances.spendingAnalytics = new Chart(canvas.getContext("2d"), {
    type: "bar",
    data: {
      labels: summary.map((s) => `${s.meta.icon} ${s.category}`),
      datasets: [
        {
          label: "Total Spending",
          data: summary.map((s) => s.amount),
          backgroundColor: summary.map((s) => s.meta.color + "cc"),
          borderColor: summary.map((s) => s.meta.color),
          borderWidth: 1,
          borderRadius: 6
        }
      ]
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#0f172a",
          borderColor: "rgba(139, 92, 246, 0.5)",
          borderWidth: 1,
          callbacks: {
            label: (ctx) => `Spent: ${formatCurrency(ctx.parsed.x)}`
          }
        }
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: {
            color: "#94a3b8",
            callback: (val) => `$${val}`
          },
          grid: { color: "rgba(148, 163, 184, 0.08)" }
        },
        y: {
          ticks: { color: "#e2e8f0", font: { weight: "600" } },
          grid: { display: false }
        }
      }
    }
  });
}

/* ----------------------------------------------------------
   11. SAMPLE DATA LOADER (FOR DEMO & TESTING)
   ---------------------------------------------------------- */

function loadSampleTransactions() {
  if (!currentUser) return;

  const now = new Date();
  const ymOffset = (monthsBack, day) => {
    const d = new Date(now.getFullYear(), now.getMonth() - monthsBack, day);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${dd}`;
  };

  const sampleRecords = [
    { type: "income", description: "Monthly Software Salary", amount: 4200, category: "Salary", date: ymOffset(0, 1) },
    { type: "income", description: "Freelance Web Design", amount: 650, category: "Business", date: ymOffset(0, 8) },
    { type: "expense", description: "Apartment Rent & Utilities", amount: 1250, category: "Bills", date: ymOffset(0, 3) },
    { type: "expense", description: "Weekly Grocery Supermarket", amount: 185.5, category: "Food", date: ymOffset(0, 6) },
    { type: "expense", description: "Metro Pass & Fuel", amount: 95, category: "Transport", date: ymOffset(0, 9) },
    { type: "expense", description: "Running Shoes & Jacket", amount: 160, category: "Shopping", date: ymOffset(0, 12) },
    { type: "expense", description: "Online Course Subscription", amount: 79, category: "Education", date: ymOffset(0, 14) },
    { type: "expense", description: "Cinema & Streaming Bundle", amount: 54, category: "Entertainment", date: ymOffset(0, 16) },
    { type: "expense", description: "Dental Checkup & Pharmacy", amount: 110, category: "Health", date: ymOffset(0, 18) },
    { type: "expense", description: "Gift & Misc Supplies", amount: 45, category: "Other", date: ymOffset(0, 20) },

    { type: "income", description: "Monthly Software Salary", amount: 4200, category: "Salary", date: ymOffset(1, 1) },
    { type: "expense", description: "Rent & Internet Bill", amount: 1230, category: "Bills", date: ymOffset(1, 4) },
    { type: "expense", description: "Dining & Groceries", amount: 340, category: "Food", date: ymOffset(1, 11) },
    { type: "expense", description: "Weekend Flight Ticket", amount: 280, category: "Transport", date: ymOffset(1, 19) },

    { type: "income", description: "Monthly Software Salary", amount: 4000, category: "Salary", date: ymOffset(2, 1) },
    { type: "income", description: "Consulting Side Project", amount: 450, category: "Business", date: ymOffset(2, 15) },
    { type: "expense", description: "Rent & Electricity", amount: 1210, category: "Bills", date: ymOffset(2, 3) },
    { type: "expense", description: "Electronics Accessories", amount: 220, category: "Shopping", date: ymOffset(2, 12) },
    { type: "expense", description: "Restaurants & Coffee", amount: 210, category: "Food", date: ymOffset(2, 21) }
  ];

  const baseTime = Date.now();
  const formatted = sampleRecords.map((item, idx) => ({
    id: `tx_sample_${baseTime}_${idx}`,
    userId: currentUser.userId,
    type: item.type,
    description: item.description,
    amount: item.amount,
    category: item.category,
    date: item.date,
    createdAt: new Date(baseTime + idx).toISOString()
  }));

  transactions = [...transactions, ...formatted];
  saveUserTransactions(currentUser.userId, transactions);
  renderApp();
  showToast(`Loaded ${formatted.length} sample transactions for demo.`, "success");
}

/* ----------------------------------------------------------
   12. MASTER RENDER & EVENT WIRING
   ---------------------------------------------------------- */

function renderApp() {
  if (!currentUser) return;

  populateMonthSelectors();
  renderKPIs();
  renderMonthlySummary();
  renderRecentTransactions();
  renderTransactionsTable();
  renderAnalyticsTable();
  updateAllCharts();
}

function bindPasswordToggles() {
  document.querySelectorAll(".toggle-password-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.target;
      const input = document.getElementById(targetId);
      if (!input) return;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.textContent = show ? "Hide" : "Show";
    });
  });
}

function bindEvents() {
  // Auth tabs & forms
  document.getElementById("loginTabBtn").addEventListener("click", () => switchAuthTab("login"));
  document.getElementById("registerTabBtn").addEventListener("click", () => switchAuthTab("register"));
  document.getElementById("goToRegisterBtn").addEventListener("click", () => switchAuthTab("register"));
  document.getElementById("goToLoginBtn").addEventListener("click", () => switchAuthTab("login"));
  document.getElementById("registerForm").addEventListener("submit", handleRegister);
  document.getElementById("loginForm").addEventListener("submit", handleLogin);
  bindPasswordToggles();

  // Sidebar navigation & mobile drawer
  document.querySelectorAll(".nav-item[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  document.getElementById("mobileMenuBtn").addEventListener("click", openMobileSidebar);
  document.getElementById("closeSidebarBtn").addEventListener("click", closeMobileSidebar);
  document.getElementById("sidebarOverlay").addEventListener("click", closeMobileSidebar);

  // Quick actions & logout
  document.getElementById("logoutBtn").addEventListener("click", handleLogout);
  document.getElementById("sidebarAddBtn").addEventListener("click", () => {
    closeMobileSidebar();
    openTransactionModal({ mode: "add", defaultType: "expense" });
  });
  document.getElementById("loadSampleBtn").addEventListener("click", () => {
    closeMobileSidebar();
    loadSampleTransactions();
  });

  document.getElementById("quickIncomeBtn").addEventListener("click", () =>
    openTransactionModal({ mode: "add", defaultType: "income" })
  );
  document.getElementById("quickExpenseBtn").addEventListener("click", () =>
    openTransactionModal({ mode: "add", defaultType: "expense" })
  );
  document.getElementById("transactionsAddBtn").addEventListener("click", () =>
    openTransactionModal({ mode: "add", defaultType: "expense" })
  );
  document.getElementById("viewAllTransactionsBtn").addEventListener("click", () =>
    switchView("transactions")
  );

  // Monthly overview selector
  document.getElementById("overviewMonthSelect").addEventListener("change", renderMonthlySummary);

  // Search & filters
  document.getElementById("searchInput").addEventListener("input", renderTransactionsTable);
  document.getElementById("typeFilter").addEventListener("change", renderTransactionsTable);
  document.getElementById("categoryFilter").addEventListener("change", renderTransactionsTable);
  document.getElementById("monthFilter").addEventListener("change", renderTransactionsTable);
  document.getElementById("clearFiltersBtn").addEventListener("click", () => {
    resetTransactionFilters();
    renderTransactionsTable();
  });

  // Event delegation for Edit / Delete buttons in Recent & All Transactions
  const handleRowAction = (event) => {
    const btn = event.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    if (action === "edit") {
      openTransactionModal({ mode: "edit", transactionId: id });
    } else if (action === "delete") {
      openDeleteModal(id);
    }
  };

  document.getElementById("recentTransactionsList").addEventListener("click", handleRowAction);
  document.getElementById("transactionsTableBody").addEventListener("click", handleRowAction);

  // Smart category default when toggling type in Add mode
  document.querySelectorAll('input[name="txType"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      const editId = document.getElementById("editTransactionId").value;
      if (editId) return;
      const catSelect = document.getElementById("txCategory");
      if (e.target.value === "income" && catSelect.value === "Food") {
        catSelect.value = "Salary";
      } else if (e.target.value === "expense" && catSelect.value === "Salary") {
        catSelect.value = "Food";
      }
    });
  });

  // Transaction Modal controls
  document.getElementById("transactionForm").addEventListener("submit", handleTransactionSubmit);
  document.getElementById("closeModalBtn").addEventListener("click", closeTransactionModal);
  document.getElementById("cancelModalBtn").addEventListener("click", closeTransactionModal);
  document.getElementById("transactionModalBackdrop").addEventListener("click", closeTransactionModal);

  // Delete Modal controls
  document.getElementById("confirmDeleteBtn").addEventListener("click", confirmDeleteTransaction);
  document.getElementById("cancelDeleteBtn").addEventListener("click", closeDeleteModal);
  document.getElementById("closeDeleteModalBtn").addEventListener("click", closeDeleteModal);
  document.getElementById("deleteModalBackdrop").addEventListener("click", closeDeleteModal);

  // Close open modals with Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeTransactionModal();
      closeDeleteModal();
    }
  });
}

function initApp() {
  populateCategoryDropdowns();
  bindEvents();

  // Restore active session across browser refresh if valid
  const existingSession = getSession();
  if (existingSession) {
    const users = getUsers();
    const userExists = users.some((u) => u.id === existingSession.userId);
    if (userExists) {
      enterApp(existingSession);
      return;
    }
    clearSession();
  }

  switchAuthTab("login");
}

document.addEventListener("DOMContentLoaded", initApp);
