import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Wallet, PlusCircle, ArrowUpRight,
  PiggyBank, Target, Lightbulb, Moon, Sun, SignOut,
  UserPlus, SignIn, ChatCircleText, CalendarBlank, User, X,
  Receipt, ChartBar, Compass, Sparkle, ArrowsClockwise, PencilSimple, Trash, CheckCircle, WarningCircle, Info, Microphone, Stop, FilePdf, CaretLeft, CaretRight, FileText
} from "@phosphor-icons/react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell } from "recharts";
import api, {
  loadSession, saveSession, setSessionExpiredHandler, errorMessage, errorField,
  localDateString, EMAIL_DOMAIN, EMAIL_PATTERN, STUDENT_ID_PATTERN
} from "./api";
import SetupWizard from "./SetupWizard.jsx";
import CategoryManager from "./CategoryManager.jsx";
import "./App.css";

const EMPTY_AUTH_FORM = { student_id: "", name: "", email: "", password: "", confirm_password: "", contact_number: "" };

function validateAuthForm(form, mode) {
  const errors = {};
  const email = form.email.trim().toLowerCase();
  if (!email) errors.email = "Email is required";
  else if (mode === "signup" && !EMAIL_PATTERN.test(email)) errors.email = `Use the format yourname@${EMAIL_DOMAIN}`;
  if (!form.password) errors.password = "Password is required";
  if (mode === "signup") {
    if (form.name.trim().length < 2) errors.name = "Enter your full name";
    if (!STUDENT_ID_PATTERN.test(form.student_id.trim())) errors.student_id = "3-20 letters, digits or hyphens";
    if (form.password && (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password))) {
      errors.password = "At least 8 characters, with a letter and a number";
    }
    if (form.confirm_password !== form.password) errors.confirm_password = "Passwords don't match";
    const phone = form.contact_number.replace(/[\s-]/g, "");
    if (phone && !/^\+?\d{10,15}$/.test(phone)) errors.contact_number = "10-15 digits, optionally starting with +";
  }
  return errors;
}

function AppMain() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem("unipocket_theme") === "light" ? "light" : "dark"; } catch { return "dark"; } });
  const [user, setUser] = useState(() => loadSession()?.user || null);
  const [authMode, setAuthMode] = useState("login"); // login or signup
  const [activeTab, setActiveTab] = useState("dashboard"); // dashboard, transactions, budgets, analytics, profile

  // Setup wizard: shown until the user finishes it once, or when re-opened from Profile.
  const [setupReopened, setSetupReopened] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [authLoading, setAuthLoading] = useState(false);
  // Disables a form's submit button while its request is in flight (no double submits).
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const TAB_TITLES = { dashboard: "Dashboard", transactions: "Transactions", budgets: "Budgets & Savings", analytics: "Analytics", reports: "Reports", profile: "Profile" };
  useEffect(() => {
    if (!user) document.title = authMode === "login" ? "Log in | UniPocket" : "Create your account | UniPocket";
    else if (!user.setup_completed || setupReopened) document.title = "Setup | UniPocket";
    else document.title = `${TAB_TITLES[activeTab] || "UniPocket"} | UniPocket`;
  }, [user, authMode, activeTab, setupReopened]); // eslint-disable-line react-hooks/exhaustive-deps

  const withBusy = (fn) => async (...args) => {
    if (busyRef.current) { args[0]?.preventDefault?.(); return; }
    busyRef.current = true;
    setBusy(true);
    try { await fn(...args); } finally { busyRef.current = false; setBusy(false); }
  };
  const [registeredEmail, setRegisteredEmail] = useState(null);

  // Month Selection State (Format: YYYY-MM)
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  // Forms States
  const [authForm, setAuthForm] = useState(EMPTY_AUTH_FORM);
  const [profileForm, setProfileForm] = useState({ name: "", email: "", contact_number: "" });
  const [passwordForm, setPasswordForm] = useState({ current_password: "", new_password: "", confirm: "" });
  const [expenseForm, setExpenseForm] = useState({ title: "", amount: "", category: "Food", date: localDateString() });
  const [editingExpense, setEditingExpense] = useState(null);
  const [budgetForm, setBudgetForm] = useState({ category: "Food", limit: "" });
  const [savingsForm, setSavingsForm] = useState({ goal_name: "", target_amount: "" });
  const [depositAmounts, setDepositAmounts] = useState({});

  // Category Management inside Set Budget
  const [budgetCategoryMode, setBudgetCategoryMode] = useState("select"); // select or custom
  const [customCategoryName, setCustomCategoryName] = useState("");

  // Dynamic Data States
  const [expenses, setExpenses] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [savings, setSavings] = useState([]);
  const [categories, setCategories] = useState([]);
  const categoryNames = categories.map(c => c.name);
  const [aiTip, setAiTip] = useState("Welcome to UniPocket! Log your first expense to begin gathering intelligent insights.");
  const [aiTipLoading, setAiTipLoading] = useState(false);
  const [isBreachedState, setIsBreachedState] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [alertMsg, setAlertMsg] = useState("");

  // View Switcher & Toast Notifications State
  const [viewPeriod, setViewPeriod] = useState("month"); // "all", "month", "week"
  const [toasts, setToasts] = useState([]);

  // Cookie Consent State
  const [cookieConsent, setCookieConsent] = useState(() => {
    try { return localStorage.getItem("unipocket_cookie_consent") === "true"; } catch { return false; }
  });

  // Legal Modal State (privacy | terms | null)
  const [legalModal, setLegalModal] = useState(null);

  // Preset 1-Tap Quick Expenses Data
  const QUICK_PRESETS = [
    { title: "Chai", amount: 30, category: "Food", },
    { title: "Canteen", amount: 50, category: "Food", },
    { title: "Snacks", amount: 100, category: "Food", },
    { title: "Transport", amount: 200, category: "Travel", },
    { title: "Zomato", amount: 150, category: "Food", },
  ];

  // Toasts: { type: "success" | "error" | "info", undoExpenseId? }
  const showToast = useCallback((message, { type = "info", undoExpenseId = null } = {}) => {
    const toastId = Date.now() + Math.random();
    setToasts(prev => [...prev, { id: toastId, message, type, undoExpenseId }].slice(-3));
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== toastId)), 6000);
  }, []);
  const notify = useCallback(message => showToast(message, { type: "success" }), [showToast]);
  const notifyError = useCallback((err, fallback) => showToast(errorMessage(err, fallback), { type: "error" }), [showToast]);

  const handleUndoExpense = async (toastId, expenseId) => {
    try {
      await api.delete(`/expenses/${expenseId}`);
      setToasts(prev => prev.filter(t => t.id !== toastId));
      notify("Expense removed");
      await refreshData();
    } catch (err) {
      notifyError(err, "Could not undo that expense.");
    }
  };

  const createExpense = async (payload) => {
    const res = await api.post("/expenses", payload);
    showToast(`Logged ₹${Number(res.data.amount).toLocaleString("en-IN")} for ${res.data.title}`,
      { type: "success", undoExpenseId: res.data.id });
    await refreshData();
  };

  const handleQuickExpense = async (preset) => {
    const category = categoryNames.includes(preset.category) ? preset.category : "Other";
    try {
      await createExpense({ title: preset.title, amount: preset.amount, category, date: localDateString() });
    } catch (err) {
      notifyError(err, "Couldn't log that expense.");
    }
  };

  // Suggest a category from the title as the user types.
  const autoDetectCategory = (titleText) => {
    const lower = titleText.toLowerCase();
    if (/chai|tea|coffee|canteen|zomato|swiggy|lunch|dinner|breakfast|food|maggi|maggie|snack|pizza|burger/.test(lower)) return "Food";
    if (/uber|ola|auto|cab|bus|metro|train|travel|petrol|bike|rickshaw/.test(lower)) return "Travel";
    if (/book|notes|stationary|stationery|xerox|print|copy|pen|pen drive|exam/.test(lower)) return "Books";
    if (/movie|cinema|netflix|spotify|game|party|club|event|recharge/.test(lower)) return "Entertainment";
    return null;
  };

  const handleTitleChange = (e) => {
    const newTitle = e.target.value;
    const matchedCategory = autoDetectCategory(newTitle);
    setExpenseForm(prev => ({
      ...prev,
      title: newTitle,
      category: matchedCategory && categoryNames.includes(matchedCategory) ? matchedCategory : prev.category
    }));
  };

  // Reports: week / month / year summaries with guidance and a printable PDF.
  const [reportPeriod, setReportPeriod] = useState("month");
  const [reportAnchor, setReportAnchor] = useState(() => localDateString());
  const [report, setReport] = useState(null);
  const [reportError, setReportError] = useState("");

  useEffect(() => {
    if (activeTab !== "reports" || !user) return undefined;
    let cancelled = false;
    setReportError("");
    api.get("/reports", { params: { period: reportPeriod, anchor: reportAnchor } })
      .then(res => { if (!cancelled) setReport(res.data); })
      .catch(err => { if (!cancelled) setReportError(errorMessage(err, "Couldn't load the report.")); });
    return () => { cancelled = true; };
  }, [activeTab, reportPeriod, reportAnchor, user, expenses]);

  const shiftReport = (dir) => {
    const d = new Date(reportAnchor + "T00:00:00");
    if (reportPeriod === "week") d.setDate(d.getDate() + 7 * dir);
    else if (reportPeriod === "month") d.setMonth(d.getMonth() + dir, 1);
    else d.setFullYear(d.getFullYear() + dir, 0, 1);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (next > localDateString() && dir > 0) return;
    setReportAnchor(next);
  };
  const atLatestReport = report && report.end >= localDateString();
  const fmtDay = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const rupees = (n) => `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

  const [chatOpen, setChatOpen] = useState(false);
  const [chatLog, setChatLog] = useState([
    { sender: "ai", text: "Hey! I'm Pocky, your money coach. Ask me things like \"Can I spend ₹500 on Food?\"" }
  ]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("unipocket_theme", theme); } catch { /* storage unavailable */ }
  }, [theme]);

  useEffect(() => {
    if (user) {
      setProfileForm({ name: user.name || "", email: user.email || "", contact_number: user.contact_number || "" });
    }
  }, [user]);

  // Keep the expense/budget forms pointing at a category that still exists.
  useEffect(() => {
    if (categoryNames.length === 0) return;
    setExpenseForm(prev => categoryNames.includes(prev.category) ? prev : { ...prev, category: categoryNames[0] });
    setBudgetForm(prev => categoryNames.includes(prev.category) ? prev : { ...prev, category: categoryNames[0] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryNames.join("|")]);

  const triggerConfetti = () => {
    const container = document.body;
    for (let i = 0; i < 60; i++) {
      const el = document.createElement("div");
      el.style.position = "fixed";
      el.style.width = "10px";
      el.style.height = "10px";
      el.style.backgroundColor = ["#ccff00", "#06b6d4", "#8b5cf6", "#f97316", "#ec4899"][Math.floor(Math.random() * 5)];
      el.style.left = Math.random() * 100 + "vw";
      el.style.top = "-10px";
      el.style.zIndex = "9999";
      el.style.borderRadius = "2px";
      el.style.transform = `rotate(${Math.random() * 360}deg)`;
      el.style.transition = "transform 2s linear, top 2s linear, opacity 2s ease-out";
      container.appendChild(el);
      void el.offsetWidth;
      el.style.top = "105vh";
      el.style.transform = `rotate(${Math.random() * 720}deg) translate(${Math.random() * 100 - 50}px)`;
      el.style.opacity = "0";
      setTimeout(() => el.remove(), 2000);
    }
  };

  // ---- Session ----

  const handleLogout = useCallback((message) => {
    saveSession(null);
    setUser(null);
    setExpenses([]);
    setBudgets([]);
    setSavings([]);
    setCategories([]);
    setAlertMsg("");
    setSetupReopened(false);
    setActiveTab("dashboard");
    setChatOpen(false);
    setChatLog([{ sender: "ai", text: "Hey! I'm Pocky, your money coach. Ask me things like \"Can I spend ₹500 on Food?\"" }]);
    if (typeof message === "string") setErrorMsg(message);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(handleLogout);
  }, [handleLogout]);

  const updateUser = (nextUser, token) => {
    const session = loadSession();
    saveSession({ token: token || session?.token, user: nextUser });
    setUser(nextUser);
  };

  // ---- Data loading ----

  const refreshData = useCallback(async () => {
    try {
      const [expRes, budRes, savRes, catRes, tipRes] = await Promise.all([
        api.get("/expenses"), api.get("/budgets"), api.get("/savings"), api.get("/categories"), api.get("/coach/tip")
      ]);
      setExpenses(expRes.data);
      setBudgets(budRes.data);
      setSavings(savRes.data);
      setCategories(catRes.data);
      setAiTip(tipRes.data.tip);
    } catch (err) {
      if (err.response?.status !== 401) notifyError(err, "Couldn't load your data.");
    }
  }, [notifyError]);

  const refreshCategories = useCallback(async () => {
    const [catRes, budRes] = await Promise.all([api.get("/categories"), api.get("/budgets")]);
    setCategories(catRes.data);
    setBudgets(budRes.data);
  }, []);

  // On login or page load: confirm the session is still valid and refresh the profile.
  const studentId = user?.student_id;
  useEffect(() => {
    if (!studentId) return;
    api.get("/me").then(res => updateUser(res.data)).catch(() => {});
    refreshData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId]);

  // Budget breach warning for the selected month.
  useEffect(() => {
    const monthSpent = expenses
      .filter(item => item.date.startsWith(selectedMonth))
      .reduce((acc, item) => ({ ...acc, [item.category]: (acc[item.category] || 0) + item.amount }), {});
    const breached = budgets.filter(b => (monthSpent[b.category] || 0) > b.amount_limit).map(b => b.category);
    setIsBreachedState(breached.length > 0);
    setAlertMsg(breached.length > 0 ? `Over budget in: ${breached.join(", ")}` : "");
  }, [expenses, budgets, selectedMonth]);

  const fetchAiTip = async () => {
    setAiTipLoading(true);
    try {
      const res = await api.get("/coach/tip");
      setAiTip(res.data.tip);
    } catch (err) {
      notifyError(err, "Couldn't refresh the tip.");
    } finally {
      setAiTipLoading(false);
    }
  };

  // ---- Login / registration ----

  const switchAuthMode = (mode) => {
    setAuthMode(mode);
    setFieldErrors({});
    setErrorMsg("");
    setAuthForm(prev => ({ ...EMPTY_AUTH_FORM, email: prev.email }));
  };

  const updateAuthField = (field, value) => {
    setAuthForm(prev => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) setFieldErrors(prev => ({ ...prev, [field]: undefined }));
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    const errors = validateAuthForm(authForm, "login");
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    setAuthLoading(true);
    setErrorMsg("");
    try {
      const res = await api.post("/auth/login", { email: authForm.email.trim(), password: authForm.password });
      saveSession({ token: res.data.token, user: res.data.user });
      setAuthForm(EMPTY_AUTH_FORM);
      setUser(res.data.user);
    } catch (err) {
      setErrorMsg(errorMessage(err, "Login failed. Please try again."));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    const errors = validateAuthForm(authForm, "signup");
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    setAuthLoading(true);
    setErrorMsg("");
    try {
      const { confirm_password, ...payload } = authForm;
      const res = await api.post("/auth/register", { ...payload, email: payload.email.trim() });
      setRegisteredEmail(res.data.email);
    } catch (err) {
      const field = errorField(err);
      if (field) setFieldErrors({ [field]: errorMessage(err) });
      else setErrorMsg(errorMessage(err, "Registration failed. Please try again."));
    } finally {
      setAuthLoading(false);
    }
  };

  const goToLoginAfterRegister = () => {
    setAuthMode("login");
    setFieldErrors({});
    setErrorMsg("");
    setAuthForm({ ...EMPTY_AUTH_FORM, email: registeredEmail });
    setRegisteredEmail(null);
  };

  // ---- Expenses ----

  const handleAddExpense = async (e) => {
    e.preventDefault();
    try {
      await createExpense({ ...expenseForm, title: expenseForm.title.trim() });
      setExpenseForm(prev => ({ title: "", amount: "", category: prev.category, date: localDateString() }));
    } catch (err) {
      notifyError(err, "Couldn't log that expense.");
    }
  };

  const handleSaveExpenseEdit = async (e) => {
    e.preventDefault();
    const { id, title, amount, category, date } = editingExpense;
    try {
      await api.patch(`/expenses/${id}`, { title: title.trim(), amount, category, date });
      setEditingExpense(null);
      notify("Expense updated");
      await refreshData();
    } catch (err) {
      notifyError(err, "Couldn't update that expense.");
    }
  };

  const handleDeleteExpense = async (expense) => {
    if (!window.confirm(`Delete "${expense.title}" (₹${expense.amount})?`)) return;
    try {
      await api.delete(`/expenses/${expense.id}`);
      notify("Expense deleted");
      await refreshData();
    } catch (err) {
      notifyError(err, "Couldn't delete that expense.");
    }
  };

  // ---- Budgets ----

  const handleSetBudget = async (e) => {
    e.preventDefault();
    let category = budgetForm.category;
    try {
      if (budgetCategoryMode === "custom") {
        const created = await api.post("/categories", { name: customCategoryName.trim() });
        category = created.data.name;
        setCustomCategoryName("");
        setBudgetCategoryMode("select");
      }
      await api.put("/budgets", { category, amount_limit: budgetForm.limit });
      setBudgetForm(prev => ({ ...prev, category, limit: "" }));
      notify(`Monthly budget for ${category} saved`);
      await refreshData();
    } catch (err) {
      notifyError(err, "Couldn't save that budget.");
    }
  };

  const handleDeleteBudget = async (budget) => {
    if (!window.confirm(`Remove the ${budget.category} budget?`)) return;
    try {
      await api.delete(`/budgets/${budget.id}`);
      notify(`${budget.category} budget removed`);
      await refreshData();
    } catch (err) {
      notifyError(err, "Couldn't remove that budget.");
    }
  };

  // ---- Savings ----

  const handleAddSavingsGoal = async (e) => {
    e.preventDefault();
    try {
      await api.post("/savings", { goal_name: savingsForm.goal_name.trim(), target_amount: savingsForm.target_amount });
      setSavingsForm({ goal_name: "", target_amount: "" });
      notify("Savings goal created");
      await refreshData();
    } catch (err) {
      notifyError(err, "Couldn't create that goal.");
    }
  };

  const handleSavingsTransfer = async (goal, direction) => {
    const amount = depositAmounts[goal.id];
    if (!amount) return;
    try {
      const res = await api.post(`/savings/${goal.id}/${direction}`, { amount });
      setDepositAmounts(prev => ({ ...prev, [goal.id]: "" }));
      await refreshData();
      if (direction === "deposit" && res.data.current_saved >= res.data.target_amount) {
        triggerConfetti();
        notify(`You reached your ${goal.goal_name} goal.`);
      }
    } catch (err) {
      notifyError(err, "Couldn't update that goal.");
    }
  };

  const handleDeleteGoal = async (goal) => {
    if (!window.confirm(`Delete the "${goal.goal_name}" goal?`)) return;
    try {
      await api.delete(`/savings/${goal.id}`);
      notify("Savings goal deleted");
      await refreshData();
    } catch (err) {
      notifyError(err, "Couldn't delete that goal.");
    }
  };

  // ---- Profile ----

  const handleUpdateProfileSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.patch("/me", profileForm);
      updateUser(res.data.user);
      notify("Profile updated");
    } catch (err) {
      notifyError(err, "Couldn't update your profile.");
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (passwordForm.new_password !== passwordForm.confirm) {
      showToast("New passwords don't match", { type: "error" });
      return;
    }
    try {
      const res = await api.post("/me/password", {
        current_password: passwordForm.current_password, new_password: passwordForm.new_password
      });
      updateUser(res.data.user, res.data.token);
      setPasswordForm({ current_password: "", new_password: "", confirm: "" });
      notify("Password changed. Other devices have been signed out.");
    } catch (err) {
      notifyError(err, "Couldn't change your password.");
    }
  };

  // ---- Coach chat ----

  const sendChatMessage = async (text) => {
    const userMsg = text.trim();
    if (!userMsg || chatLoading) return;
    setChatLog(prev => [...prev, { sender: "user", text: userMsg }]);
    setChatInput("");
    setChatLoading(true);
    try {
      const res = await api.post("/coach/chat", { message: userMsg });
      const { reply, expense, categories } = res.data;
      setChatLog(prev => [...prev, expense
        ? { sender: "ai", text: reply, draft: { ...expense, category: expense.category || categories[0] || "", status: "pending" } }
        : { sender: "ai", text: reply }]);
    } catch (err) {
      setChatLog(prev => [...prev, { sender: "ai", text: errorMessage(err, "I ran into a server error. Please retry.") }]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleSendChat = (e) => { e.preventDefault(); sendChatMessage(chatInput); };

  const updateDraft = (idx, patch) =>
    setChatLog(prev => prev.map((m, i) => (i === idx ? { ...m, draft: { ...m.draft, ...patch } } : m)));

  const confirmDraft = async (idx) => {
    const d = chatLog[idx].draft;
    updateDraft(idx, { status: "saving" });
    try {
      await createExpense({ title: d.title, amount: d.amount, category: d.category, date: d.date });
      updateDraft(idx, { status: "saved" });
    } catch (err) {
      updateDraft(idx, { status: "pending" });
      notifyError(err, "Couldn't log that expense.");
    }
  };

  // Voice input: the browser's built-in speech recognition, nothing is uploaded as audio.
  const SpeechRecognitionApi = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);

  const toggleMic = () => {
    if (listening) { recognitionRef.current?.stop(); return; }
    const rec = new SpeechRecognitionApi();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += piece; else interim += piece;
      }
      setChatInput((finalText + interim).trim());
    };
    rec.onerror = (event) => {
      const msg = event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "Microphone access is blocked. Allow it in your browser settings to use voice."
        : event.error === "no-speech" ? "I didn't catch anything. Tap the mic and try again."
        : event.error === "aborted" ? null : "Voice input isn't working right now. You can type instead.";
      if (msg) setChatLog(prev => [...prev, { sender: "ai", text: msg }]);
    };
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) sendChatMessage(finalText);
    };
    recognitionRef.current = rec;
    try { rec.start(); setListening(true); } catch { setListening(false); }
  };

  useEffect(() => () => recognitionRef.current?.abort?.(), []);

  // Period View Switcher & Dynamic KPI Calculations
  const getFilteredExpensesByView = () => {
    if (viewPeriod === "all") return expenses;
    if (viewPeriod === "week") {
      const now = new Date();
      const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      return expenses.filter(item => item.date && new Date(item.date) >= oneWeekAgo);
    }
    // Default "month"
    return expenses.filter(item => item.date && item.date.startsWith(selectedMonth));
  };

  const filteredExpenses = getFilteredExpensesByView();
  const monthlyTotalSpent = expenses
    .filter(item => item.date && item.date.startsWith(selectedMonth))
    .reduce((sum, item) => sum + parseFloat(item.amount), 0);

  const activePeriodSpent = filteredExpenses.reduce((sum, item) => sum + parseFloat(item.amount), 0);

  const totalBudgetCap = budgets.reduce((sum, item) => sum + parseFloat(item.amount_limit), 0);
  const remainingBudget = Math.max(0, totalBudgetCap - monthlyTotalSpent);

  // Plain-English Financial Health Status Calculation
  const getFinancialHealthStatus = () => {
    const today = new Date();
    const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const currentDay = today.getDate();
    const daysLeft = Math.max(1, daysInMonth - currentDay + 1);

    if (monthlyTotalSpent > totalBudgetCap && totalBudgetCap > 0) {
      return {
        text: `Budget exceeded by ₹${(monthlyTotalSpent - totalBudgetCap).toFixed(0)}! Hold back on extra spends for the rest of the month.`,
        subtext: `${daysLeft} days remaining in current billing cycle • Total Limit: ₹${totalBudgetCap.toFixed(0)}`,
        mode: "danger"
      };
    }

    if (totalBudgetCap === 0) {
      return {
        text: "Set category budgets to see how you are doing each month.",
        subtext: "Configure your category limits under the Budgets & Savings tab.",
        mode: "safe"
      };
    }

    const safeDaily = remainingBudget / daysLeft;
    if (safeDaily < 50) {
      return {
        text: `Tight budget. Safe to spend ₹${safeDaily.toFixed(0)}/day for the next ${daysLeft} days.`,
        subtext: `₹${remainingBudget.toFixed(0)} budget left out of ₹${totalBudgetCap.toFixed(0)} configured caps`,
        mode: "warning"
      };
    }

    return {
      text: `Safe to spend ₹${safeDaily.toFixed(0)} today!`,
      subtext: `₹${remainingBudget.toFixed(0)} budget remaining across ${daysLeft} days left in this month`,
      mode: "safe"
    };
  };

  const financialHealth = getFinancialHealthStatus();

  const totalSaved = savings.reduce((sum, item) => sum + parseFloat(item.current_saved), 0);
  const totalSavingsTarget = savings.reduce((sum, item) => sum + parseFloat(item.target_amount), 0);
  const overallSavingsProgress = totalSavingsTarget > 0 ? Math.min(100, (totalSaved / totalSavingsTarget) * 100) : 0;

  const categoryDataMap = filteredExpenses.reduce((acc, curr) => {
    acc[curr.category] = (acc[curr.category] || 0) + parseFloat(curr.amount);
    return acc;
  }, {});

  // Budgets are monthly caps, so meters always use the selected month regardless of the view filter.
  const monthCategorySpent = expenses
    .filter(item => item.date.startsWith(selectedMonth))
    .reduce((acc, curr) => ({ ...acc, [curr.category]: (acc[curr.category] || 0) + curr.amount }), {});

  const chartData = Object.keys(categoryDataMap).map(key => ({
    category: key,
    amount: categoryDataMap[key]
  }));

  const colors = ["#A8D5BA", "#6B8FB3", "#B88A4A", "#B5705F", "#8A8FB5", "#7FA58F"];

  // Monthly Calendar Calculations
  const getCalendarDays = () => {
    if (!selectedMonth) return [];
    const [yearStr, monthStr] = selectedMonth.split("-");
    const year = parseInt(yearStr);
    const month = parseInt(monthStr);

    const firstDay = new Date(year, month - 1, 1).getDay();
    const totalDays = new Date(year, month, 0).getDate();

    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push({ day: null, dateString: null });
    }
    for (let d = 1; d <= totalDays; d++) {
      const dateString = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ day: d, dateString });
    }
    return days;
  };

  const dailySpending = filteredExpenses.reduce((acc, curr) => {
    acc[curr.date] = (acc[curr.date] || 0) + parseFloat(curr.amount);
    return acc;
  }, {});

  const calendarDays = getCalendarDays();

  // Authentication Screen
  if (!user) {
    return (
      <div className="app-container" style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh" }}>
        <div className="nb-card" style={{ width: "100%", maxWidth: "440px", padding: "32px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "12px" }}>
            <div style={{ background: "var(--primary)", padding: "10px", borderRadius: "10px", display: "flex", border: "none" }}>
              <Wallet size={32} weight="fill" style={{ color: "var(--on-primary)" }} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: "28px" }}>UniPocket</h1>
              <span style={{ fontSize: "12px", fontWeight: "700", opacity: 0.8 }}>STUDENT FINANCIAL SUITE</span>
            </div>
          </div>
          <p style={{ fontSize: "14px", lineHeight: "1.5", color: "var(--fg)", marginBottom: "24px" }}>
            Responsive multi-tab platform for simple budget tracking, visual savings goals, and plain-English spending tips.
          </p>

          <h2 style={{ fontSize: "18px", margin: "0 0 14px" }}>{authMode === "login" ? "Log in" : "Create your account"}</h2>

          {errorMsg && <div className="form-error" role="alert">{errorMsg}</div>}

          <form noValidate onSubmit={authMode === "login" ? handleLogin : handleRegister} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {authMode === "signup" && (
              <>
                <AuthField id="auth-name" label="Full name" error={fieldErrors.name}>
                  <input id="auth-name" name="name" type="text" className="nb-input" autoComplete="name" placeholder="e.g. Riya Sharma"
                    value={authForm.name} onChange={e => updateAuthField("name", e.target.value)} />
                </AuthField>
                <AuthField id="auth-student-id" label="Student ID / PRN" error={fieldErrors.student_id}
                  hint="As printed on your college ID card">
                  <input id="auth-student-id" name="student_id" type="text" className="nb-input" placeholder="e.g. 1032230001"
                    value={authForm.student_id} onChange={e => updateAuthField("student_id", e.target.value)} />
                </AuthField>
                <AuthField id="auth-contact-number" label="Contact number (optional)" error={fieldErrors.contact_number}>
                  <input id="auth-contact-number" name="contact_number" type="tel" className="nb-input" autoComplete="tel" placeholder="e.g. +91 98765 43210"
                    value={authForm.contact_number} onChange={e => updateAuthField("contact_number", e.target.value)} />
                </AuthField>
              </>
            )}
            <AuthField id="auth-email" label="College email" error={fieldErrors.email}
              hint={authMode === "signup" ? `Format: yourname@${EMAIL_DOMAIN} (only MIT-WPU college emails are accepted)` : null}>
              <input id="auth-email" name="email" type="email" className="nb-input" placeholder={`yourname@${EMAIL_DOMAIN}`} autoComplete="email"
                value={authForm.email} onChange={e => updateAuthField("email", e.target.value)} />
            </AuthField>
            <AuthField id="auth-password" label="Password" error={fieldErrors.password}
              hint={authMode === "signup" ? "At least 8 characters, including a letter and a number" : null}>
              <input id="auth-password" name="password" type="password" className="nb-input" autoComplete={authMode === "login" ? "current-password" : "new-password"}
                value={authForm.password} onChange={e => updateAuthField("password", e.target.value)} />
            </AuthField>
            {authMode === "signup" && (
              <AuthField id="auth-confirm-password" label="Confirm password" error={fieldErrors.confirm_password}>
                <input id="auth-confirm-password" name="confirm_password" type="password" className="nb-input" autoComplete="new-password"
                  value={authForm.confirm_password} onChange={e => updateAuthField("confirm_password", e.target.value)} />
              </AuthField>
            )}

            <button type="submit" className="nb-btn" style={{ padding: "12px", fontSize: "15px", marginTop: "10px" }} disabled={authLoading}>
              {authLoading ? "Please wait…" : authMode === "login"
                ? <><SignIn size={18} weight="bold"/> Log in</>
                : <><UserPlus size={18} weight="bold"/> Create account</>}
            </button>

          </form>

          <div style={{ textAlign: "center", marginTop: "24px", paddingTop: "16px", borderTop: "2px dashed var(--border)" }}>
            {authMode === "login" ? (
              <button type="button" className="link-btn" onClick={() => switchAuthMode("signup")}>New student? Create an account →</button>
            ) : (
              <button type="button" className="link-btn" onClick={() => switchAuthMode("login")}>Already registered? Log in →</button>
            )}
          </div>

          <div style={{ textAlign: "center", marginTop: "16px", fontSize: "11px", opacity: 0.6 }}>
            By continuing you agree to our{" "}
            <span style={{ cursor: "pointer", textDecoration: "underline", color: "var(--accent)" }} onClick={() => setLegalModal("privacy")}>Privacy Policy</span>{" & "}
            <span style={{ cursor: "pointer", textDecoration: "underline", color: "var(--accent)" }} onClick={() => setLegalModal("terms")}>Terms of Service</span>
          </div>
        </div>

        {registeredEmail && (
          <div className="legal-overlay" role="dialog" aria-modal="true" aria-labelledby="registered-title">
            <div className="legal-modal" style={{ maxWidth: "400px", textAlign: "center" }}>
              <CheckCircle size={56} weight="fill" style={{ color: "var(--accent)", display: "block", margin: "0 auto" }} />
              <h2 id="registered-title" style={{ margin: "8px 0", fontSize: "22px" }}>Account created!</h2>
              <p style={{ fontSize: "14px", lineHeight: 1.5 }}>
                Your UniPocket account for <strong>{registeredEmail}</strong> is ready. Log in to set up your categories and budgets.
              </p>
              <button className="nb-btn" style={{ width: "100%", padding: "12px" }} onClick={goToLoginAfterRegister} autoFocus>
                <SignIn size={18} weight="bold" /> Go to login
              </button>
            </div>
          </div>
        )}

        {/* Cookie Consent Banner */}
        {!cookieConsent && (
          <div className="cookie-banner">
            <span>We use local storage to keep you logged in and save your preferences. No third-party cookies.</span>
            <button className="nb-btn" style={{ padding: "6px 14px", fontSize: "12px", flexShrink: 0 }} onClick={() => { setCookieConsent(true); try { localStorage.setItem("unipocket_cookie_consent", "true"); } catch {} }}>
              Accept
            </button>
          </div>
        )}

        {/* Legal Modal */}
        {legalModal && (
          <div className="legal-overlay" onClick={() => setLegalModal(null)}>
            <div className="legal-modal" onClick={e => e.stopPropagation()}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                <h2 style={{ margin: 0, fontSize: "20px" }}>{legalModal === "privacy" ? "Privacy Policy" : "Terms of Service"}</h2>
                <button onClick={() => setLegalModal(null)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "20px", color: "var(--fg)" }}><X size={18} /></button>
              </div>
              <div className="legal-content">
                {legalModal === "privacy" ? (
                  <>
                    <p><strong>Last updated:</strong> October 2026</p>
                    <h3>Information We Collect</h3>
                    <p>UniPocket collects the information you provide during registration: your student ID, name, email address, and contact number. We also store the financial data you enter, including expenses, budgets, and savings goals.</p>
                    <h3>How We Use Your Data</h3>
                    <p>Your data is used solely to provide the UniPocket service: tracking expenses, managing budgets, monitoring savings goals, and generating AI-powered financial insights. We do not sell, share, or distribute your personal data to third parties.</p>
                    <h3>Data Storage & Security</h3>
                    <p>Your data is stored in a secure PostgreSQL database with SSL encryption. Passwords are hashed using industry-standard algorithms and are never stored in plain text. We use HTTPS for all data transmission.</p>
                    <h3>Local Storage</h3>
                    <p>We use your browser's local storage to maintain your login session and remember your theme preference. No tracking cookies are used.</p>
                    <h3>Data Deletion</h3>
                    <p>You can request deletion of your account and all associated data by contacting us at the email provided in your institution's records.</p>
                    <h3>Contact</h3>
                    <p>For privacy-related questions, reach out via your registered college email.</p>
                  </>
                ) : (
                  <>
                    <p><strong>Last updated:</strong> October 2026</p>
                    <h3>Acceptance of Terms</h3>
                    <p>By accessing and using UniPocket, you agree to be bound by these Terms of Service. If you do not agree, please do not use the platform.</p>
                    <h3>Description of Service</h3>
                    <p>UniPocket is a student financial management tool that helps you track expenses, set budget limits, manage savings goals, and receive AI-generated financial tips. The service is provided free of charge for educational purposes.</p>
                    <h3>User Responsibilities</h3>
                    <p>You are responsible for maintaining the security of your account credentials. You agree to provide accurate information and to use the service only for lawful personal finance management.</p>
                    <h3>Data Accuracy</h3>
                    <p>Financial insights and AI tips provided by UniPocket are for informational purposes only and do not constitute professional financial advice. Always consult a qualified financial advisor for important financial decisions.</p>
                    <h3>Service Availability</h3>
                    <p>We strive to keep UniPocket available at all times but do not guarantee uninterrupted service. We reserve the right to modify or discontinue features with reasonable notice.</p>
                    <h3>Limitation of Liability</h3>
                    <p>UniPocket is provided "as is" without warranty. We are not liable for any financial losses resulting from reliance on information provided by the platform.</p>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!user.setup_completed || setupReopened) {
    return (
      <>
        <SetupWizard
          user={user}
          categories={categories}
          budgets={budgets}
          refresh={refreshCategories}
          notify={notify}
          onFinish={(nextUser) => { updateUser(nextUser); setSetupReopened(false); setActiveTab("dashboard"); refreshData(); }}
          onCancel={setupReopened ? () => setSetupReopened(false) : null}
        />
        <Toasts toasts={toasts} onUndo={handleUndoExpense} />
      </>
    );
  }

  return (
    <div className="app-container">
      {/* HEADER SECTION & TOP TAB NAVIGATION */}
      <header className="nb-card header-card">
        <div className="header-top">
          <div className="brand-title">
            <button type="button" className="logo-btn" aria-label="UniPocket home" onClick={() => setActiveTab("dashboard")}
              style={{ background: "var(--primary)", padding: "8px", borderRadius: "10px", display: "flex", border: "2px solid var(--border)", cursor: "pointer" }}>
              <Wallet size={26} weight="fill" style={{ color: "var(--on-primary)" }} />
            </button>
            <div>
              <h1 style={{ fontSize: "24px", margin: 0 }}>UniPocket</h1>
              <span style={{ fontSize: "11px", fontWeight: "700", opacity: 0.8, letterSpacing: "0.05em" }}>Welcome, {user.name}</span>
            </div>
          </div>

          <div className="header-actions">
            <button
              className="nb-btn"
              style={{ background: "var(--muted)", color: "var(--fg)", padding: "8px 12px", fontSize: "13px" }}
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            >
              {theme === "light" ? <><Moon size={16} /> Dark</> : <><Sun size={16} /> Light</>}
            </button>

            <button
              className="nb-btn"
              style={{ background: activeTab === "profile" ? "var(--accent)" : "var(--muted)", color: activeTab === "profile" ? "#000" : "var(--fg)", padding: "8px 14px", fontSize: "13px" }}
              onClick={() => setActiveTab("profile")}
            >
              <User size={16} weight="bold" /> Profile
            </button>

            <button className="nb-btn destruct" style={{ padding: "8px 14px", fontSize: "13px" }} onClick={handleLogout}>
              <SignOut size={16} weight="bold" /> Exit
            </button>
          </div>
        </div>

        {/* TOP TAB NAVIGATION BAR */}
        <nav className="tabs-navigation">
          <button className={`tab-button ${activeTab === "dashboard" ? "active" : ""}`} onClick={() => setActiveTab("dashboard")}>
            <CalendarBlank size={18} weight="bold" /> Dashboard
          </button>
          <button className={`tab-button ${activeTab === "transactions" ? "active" : ""}`} onClick={() => setActiveTab("transactions")}>
            <Receipt size={18} weight="bold" /> Transactions
          </button>
          <button className={`tab-button ${activeTab === "budgets" ? "active" : ""}`} onClick={() => setActiveTab("budgets")}>
            <PiggyBank size={18} weight="bold" /> Budgets & Savings
          </button>
          <button className={`tab-button ${activeTab === "analytics" ? "active" : ""}`} onClick={() => setActiveTab("analytics")}>
            <ChartBar size={18} weight="bold" /> Analytics
          </button>
          <button className={`tab-button ${activeTab === "reports" ? "active" : ""}`} onClick={() => setActiveTab("reports")}>
            <FileText size={18} weight="bold" /> Reports
          </button>
        </nav>
      </header>

      {/* DYNAMIC ALERT BANNER */}
      {alertMsg && (
        <div className="alert-banner">
          <span>{alertMsg}</span>
          <button onClick={() => setAlertMsg("")}><X size={18} /></button>
        </div>
      )}

      {/* TAB 1: DASHBOARD (OVERVIEW) */}
      {activeTab === "dashboard" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          {/* PLAIN-ENGLISH FINANCIAL HEALTH STATUS BANNER */}
          <div className={`financial-health-banner ${financialHealth.mode}`}>
            <div className="financial-health-info">
              <div className="financial-health-text">{financialHealth.text}</div>
            </div>
            <div className="financial-health-subtext">{financialHealth.subtext}</div>
          </div>

          {/* AI INSIGHT BANNER */}
          <div className={`ai-banner ${isBreachedState ? "breached" : ""}`}>
            <div className="ai-banner-content">
              <div style={{ background: isBreachedState ? "var(--destructive)" : "var(--primary)", padding: "8px", borderRadius: "8px", border: "none" }}>
                <Sparkle size={24} weight="fill" style={{ color: isBreachedState ? "#ffffff" : "var(--on-primary)" }} />
              </div>
              <div>
                <span style={{ fontSize: "11px", fontWeight: "800", letterSpacing: "0.05em", color: isBreachedState ? "var(--destructive)" : "var(--accent)" }}>
                  {isBreachedState ? "Over budget" : "Money insight"}
                </span>
                <div className="ai-banner-text">{aiTip}</div>
              </div>
            </div>
            <button className="nb-btn" style={{ padding: "6px 12px", fontSize: "12px", background: "var(--card)", color: "var(--fg)" }} onClick={fetchAiTip} disabled={aiTipLoading}>
              <ArrowsClockwise size={14} className={aiTipLoading ? "spin" : ""} /> Refresh
            </button>
          </div>

          {/* 1-TAP QUICK EXPENSE PRESET CHIPS */}
          <div className="nb-card" style={{ padding: "16px 20px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span className="quick-preset-label">Quick add</span>
                <span style={{ fontSize: "12px", opacity: 0.7 }}>Log preset spends in one click</span>
              </div>
              <div className="quick-presets-container" style={{ marginTop: 0 }}>
                {QUICK_PRESETS.map((p, idx) => (
                  <button key={idx} className="quick-preset-btn" onClick={() => handleQuickExpense(p)}>
                    +₹{p.amount} {p.title}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* SIMPLIFIED VIEW SWITCHER & TOP KPI ROW */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
            <h3 style={{ margin: 0 }}>Overview</h3>
            <div className="view-switcher-bar">
              <button className={`view-switcher-btn ${viewPeriod === "all" ? "active" : ""}`} onClick={() => setViewPeriod("all")}>All-Time</button>
              <button className={`view-switcher-btn ${viewPeriod === "month" ? "active" : ""}`} onClick={() => setViewPeriod("month")}>This Month</button>
              <button className={`view-switcher-btn ${viewPeriod === "week" ? "active" : ""}`} onClick={() => setViewPeriod("week")}>This Week</button>
            </div>
          </div>

          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-card-header">
                <span className="kpi-title">Outflow ({viewPeriod === "all" ? "All-Time" : viewPeriod === "week" ? "7 Days" : "Monthly"})</span>
                <div className="kpi-icon" style={{ background: "rgba(239, 68, 68, 0.15)", color: "var(--destructive)" }}>
                  <ArrowUpRight size={22} weight="bold" />
                </div>
              </div>
              <div>
                <h2 className="kpi-value" style={{ color: "var(--destructive)" }}>₹{activePeriodSpent.toFixed(2)}</h2>
                <span style={{ fontSize: "12px", opacity: 0.7 }}>{filteredExpenses.length} transactions recorded</span>
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-card-header">
                <span className="kpi-title">Remaining Budget</span>
                <div className="kpi-icon" style={{ background: "rgba(46, 125, 107, 0.15)", color: "var(--accent)" }}>
                  <Compass size={22} weight="bold" />
                </div>
              </div>
              <div>
                <h2 className="kpi-value" style={{ color: "var(--accent)" }}>₹{remainingBudget.toFixed(2)}</h2>
                <span style={{ fontSize: "12px", opacity: 0.7 }}>Out of ₹{totalBudgetCap.toFixed(0)} configured limits</span>
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-card-header">
                <span className="kpi-title">Savings Goal Progress</span>
                <div className="kpi-icon" style={{ background: "rgba(168, 213, 186, 0.15)", color: "var(--accent)" }}>
                  <Target size={22} weight="bold" />
                </div>
              </div>
              <div>
                <h2 className="kpi-value" style={{ color: "var(--accent)" }}>₹{totalSaved.toFixed(0)} <span style={{ fontSize: "14px", color: "var(--fg)", opacity: 0.6 }}>/ ₹{totalSavingsTarget.toFixed(0)}</span></h2>
                <div className="bar-track" style={{ marginTop: "8px" }}>
                  <div className="bar-fill" style={{ width: `${overallSavingsProgress}%`, background: "var(--primary)" }} />
                </div>
              </div>
            </div>
          </div>

          {/* MONTHLY CALENDAR GRID */}
          <div className="nb-card calendar-container">
            <div className="calendar-header">
              <div>
                <h3 style={{ margin: 0 }}>Monthly expense calendar</h3>
                <span style={{ fontSize: "12px", opacity: 0.7 }}>Visual breakdown of daily cash outflows</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "12px", fontWeight: "bold" }}>Month:</span>
                <input
                  type="month"
                  className="nb-input"
                  style={{ width: "170px", padding: "6px 10px", fontSize: "13px" }}
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(e.target.value)}
                />
              </div>
            </div>

            <div className="calendar-grid-wrapper">
              <div className="calendar-grid">
                <div className="calendar-weekday-bar">
                  <span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>
                </div>
                {calendarDays.map((box, idx) => {
                  const isDayEmpty = box.day === null;
                  const spentToday = !isDayEmpty && dailySpending[box.dateString] ? dailySpending[box.dateString] : 0;

                  return (
                    <div key={idx} className={`calendar-day-cell ${isDayEmpty ? "empty" : ""}`}>
                      <span className="calendar-day-num">{box.day}</span>
                      {spentToday > 0 && (
                        <span className="calendar-day-spent" title={`Date: ${box.dateString} - Total spent: ₹${spentToday}`}>
                          ₹{spentToday}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TRANSACTIONS & LEDGER */}
      {activeTab === "transactions" && (
        <div className="grid-2col">
          {/* LEFT COLUMN: Add a transaction FORM */}
          <div className="nb-card">
            <h3 style={{ margin: "0 0 16px 0", display: "flex", alignItems: "center", gap: "8px" }}>
              <PlusCircle size={22} weight="bold" style={{ color: "var(--accent)" }} /> Add a transaction
            </h3>

            <form onSubmit={withBusy(handleAddExpense)} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div>
                <label style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>Transaction Title</label>
                <input
                  type="text"
                  placeholder="e.g. Chai, Zomato lunch, Uber ride, Book print"
                  className="nb-input"
                  required
                  maxLength={100}
                  value={expenseForm.title}
                  onChange={handleTitleChange}
                />
                <span style={{ fontSize: "11px", opacity: 0.7, marginTop: "2px", display: "block" }}>
                  The category adjusts as you type.
                </span>
              </div>

              {/* 1-Tap Quick Expense Shortcuts */}
              <div>
                <span className="quick-preset-label">1-Tap Shortcuts:</span>
                <div className="quick-presets-container">
                  {QUICK_PRESETS.map((p, idx) => (
                    <button type="button" key={idx} className="quick-preset-btn" onClick={() => handleQuickExpense(p)}>
                      +₹{p.amount} {p.title}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", gap: "12px" }}>
                <div style={{ flex: 1 }}>
                  <label style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>Amount (INR ₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    className="nb-input"
                    required
                    value={expenseForm.amount}
                    onChange={e => setExpenseForm({...expenseForm, amount: e.target.value})}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>Category</label>
                  <select className="nb-select" value={expenseForm.category} onChange={e => setExpenseForm({...expenseForm, category: e.target.value})}>
                    {categoryNames.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>Transaction Date</label>
                <input
                  type="date"
                  className="nb-input"
                  required
                  max={localDateString()}
                  value={expenseForm.date}
                  onChange={e => setExpenseForm({...expenseForm, date: e.target.value})}
                />
              </div>

              <button type="submit" className="nb-btn" style={{ marginTop: "6px" }} disabled={busy}>
                <Receipt size={18} weight="bold" /> Log Expense Record
              </button>
            </form>
          </div>

          {/* RIGHT COLUMN: HISTORICAL LEDGER FEED */}
          <div className="nb-card" style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h3 style={{ margin: 0 }}>Ledger</h3>
              <span className="sticker cyan">{filteredExpenses.length} Records</span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px", maxHeight: "500px", overflowY: "auto", paddingRight: "4px" }}>
              {filteredExpenses.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 20px", border: "2px dashed var(--border)", borderRadius: "8px" }}>
                  <Receipt size={40} style={{ opacity: 0.4, marginBottom: "8px" }} />
                  <p style={{ fontSize: "14px", fontWeight: "600", opacity: 0.8, margin: 0 }}>No transactions recorded for this period yet.</p>
                  <p style={{ fontSize: "12px", opacity: 0.6, marginTop: "4px" }}>Use the form on the left to record your first outflow!</p>
                </div>
              ) : (
                filteredExpenses.map(item => editingExpense?.id === item.id ? (
                  <form key={item.id} onSubmit={withBusy(handleSaveExpenseEdit)} className="ledger-row editing">
                    <input className="nb-input" aria-label="Title" required maxLength={100} value={editingExpense.title}
                      onChange={e => setEditingExpense({ ...editingExpense, title: e.target.value })} />
                    <div style={{ display: "flex", gap: "6px" }}>
                      <input className="nb-input" aria-label="Amount" type="number" step="0.01" min="0.01" required value={editingExpense.amount}
                        onChange={e => setEditingExpense({ ...editingExpense, amount: e.target.value })} />
                      <select className="nb-select" aria-label="Category" value={editingExpense.category}
                        onChange={e => setEditingExpense({ ...editingExpense, category: e.target.value })}>
                        {categoryNames.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <input className="nb-input" aria-label="Date" type="date" required max={localDateString()} value={editingExpense.date}
                        onChange={e => setEditingExpense({ ...editingExpense, date: e.target.value })} />
                    </div>
                    <div style={{ display: "flex", gap: "6px", justifyContent: "flex-end" }}>
                      <button type="button" className="nb-btn secondary-btn small" onClick={() => setEditingExpense(null)}>Cancel</button>
                      <button type="submit" className="nb-btn small" disabled={busy}>Save</button>
                    </div>
                  </form>
                ) : (
                  <div key={item.id} className="ledger-row">
                    <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                      <div style={{ fontWeight: "700", fontSize: "14px" }}>{item.title}</div>
                      <div style={{ fontSize: "11px", opacity: 0.7, marginTop: "2px" }}>
                        {item.date} • <span className="sticker pink" style={{ fontSize: "10px", padding: "2px 6px" }}>{item.category}</span>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span style={{ fontWeight: "900", fontSize: "16px", color: "var(--destructive)", fontFamily: "inherit", marginRight: "6px" }}>
                        -₹{item.amount.toFixed(2)}
                      </span>
                      <button type="button" className="icon-btn" aria-label={`Edit ${item.title}`} onClick={() => setEditingExpense({ ...item })}>
                        <PencilSimple size={16} weight="bold" />
                      </button>
                      <button type="button" className="icon-btn danger" aria-label={`Delete ${item.title}`} onClick={() => handleDeleteExpense(item)}>
                        <Trash size={16} weight="bold" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BUDGETS & SAVINGS JARS */}
      {activeTab === "budgets" && (
        <div className="grid-2col">
          {/* LEFT COLUMN: SET CATEGORIZED BUDGET CAPS */}
          <div className="nb-card">
            <h3 style={{ margin: "0 0 16px 0" }}>Set category budgets</h3>

            <form onSubmit={withBusy(handleSetBudget)} style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "20px" }}>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  className="nb-btn"
                  style={{
                    flex: 1,
                    padding: "8px",
                    fontSize: "12px",
                    background: budgetCategoryMode === "select" ? "var(--primary)" : "var(--muted)",
                    color: budgetCategoryMode === "select" ? "var(--on-primary)" : "var(--fg)"
                  }}
                  onClick={() => setBudgetCategoryMode("select")}
                >
                  Select Category
                </button>
                <button
                  type="button"
                  className="nb-btn"
                  style={{
                    flex: 1,
                    padding: "8px",
                    fontSize: "12px",
                    background: budgetCategoryMode === "custom" ? "var(--primary)" : "var(--muted)",
                    color: budgetCategoryMode === "custom" ? "var(--on-primary)" : "var(--fg)"
                  }}
                  onClick={() => setBudgetCategoryMode("custom")}
                >
                  + Custom Category
                </button>
              </div>

              <div style={{ display: "flex", gap: "10px" }}>
                {budgetCategoryMode === "select" ? (
                  <select className="nb-select" style={{ flex: 1.5 }} value={budgetForm.category} onChange={e => setBudgetForm({...budgetForm, category: e.target.value})}>
                    {categoryNames.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="New Category Name"
                    className="nb-input"
                    style={{ flex: 1.5 }}
                    required
                    value={customCategoryName}
                    onChange={e => setCustomCategoryName(e.target.value)}
                  />
                )}
                <input type="number" min="1" step="0.01" placeholder="Monthly cap (₹)" className="nb-input" style={{ flex: 1 }} required value={budgetForm.limit} onChange={e => setBudgetForm({...budgetForm, limit: e.target.value})} />
              </div>
              <button type="submit" className="nb-btn" disabled={busy}>Apply Budget Cap</button>
            </form>

            <h4 style={{ fontSize: "14px", borderBottom: "2px dashed var(--border)", paddingBottom: "8px", marginBottom: "12px" }}>Budgets for {selectedMonth}</h4>

            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {budgets.length === 0 && <p style={{ fontSize: "13px", opacity: 0.7 }}>No active budget limits configured yet.</p>}
              {budgets.map((b, idx) => {
                const currentSpent = monthCategorySpent[b.category] || 0;
                const ratio = Math.min((currentSpent / b.amount_limit) * 100, 100);
                const isBreached = currentSpent > b.amount_limit;

                return (
                  <div key={idx} style={{ fontSize: "13px", padding: "10px", background: "var(--muted)", border: "2px solid var(--border)", borderRadius: "8px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", marginBottom: "4px" }}>
                      <span>{b.category}</span>
                      <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span style={{ color: isBreached ? "var(--destructive)" : "var(--fg)" }}>
                          ₹{currentSpent.toFixed(0)} / ₹{b.amount_limit.toFixed(0)}
                        </span>
                        <button type="button" className="icon-btn" aria-label={`Edit ${b.category} budget`}
                          onClick={() => { setBudgetCategoryMode("select"); setBudgetForm({ category: b.category, limit: String(b.amount_limit) }); }}>
                          <PencilSimple size={14} weight="bold" />
                        </button>
                        <button type="button" className="icon-btn danger" aria-label={`Remove ${b.category} budget`} onClick={() => handleDeleteBudget(b)}>
                          <Trash size={14} weight="bold" />
                        </button>
                      </span>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${ratio}%`, background: isBreached ? "var(--destructive)" : "var(--primary)" }} />
                    </div>
                    {isBreached && <div style={{ color: "var(--destructive)", fontSize: "11px", fontWeight: "bold", marginTop: "4px" }}>⚠ Cap exceeded by ₹{(currentSpent - b.amount_limit).toFixed(0)}!</div>}
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT COLUMN: SAVINGS GOAL JARS CONTAINER */}
          <div className="nb-card">
            <h3 style={{ margin: "0 0 16px 0", display: "flex", alignItems: "center", gap: "8px" }}>
              <PiggyBank size={24} weight="bold" style={{ color: "var(--accent)" }} /> Savings goals
            </h3>

            <form onSubmit={withBusy(handleAddSavingsGoal)} style={{ display: "flex", gap: "10px", marginBottom: "20px" }}>
              <input
                type="text"
                placeholder="Goal (e.g. Laptop, Trip)"
                className="nb-input"
                style={{ flex: 2 }}
                required
                value={savingsForm.goal_name}
                onChange={e => setSavingsForm({...savingsForm, goal_name: e.target.value})}
              />
              <input
                type="number"
                placeholder="Target (₹)"
                className="nb-input"
                style={{ flex: 1.5 }}
                required
                value={savingsForm.target_amount}
                onChange={e => setSavingsForm({...savingsForm, target_amount: e.target.value})}
              />
              <button type="submit" className="nb-btn" disabled={busy}>Create</button>
            </form>

            {savings.length === 0 ? (
              <div style={{ textAlign: "center", padding: "30px", border: "2px dashed var(--border)", borderRadius: "8px" }}>
                <p style={{ fontSize: "13px", opacity: 0.7, margin: 0 }}>No active savings goals found. Create your first jar above!</p>
              </div>
            ) : (
              <div className="jar-grid">
                {savings.map(s => {
                  const target = parseFloat(s.target_amount);
                  const current = parseFloat(s.current_saved);
                  const ratio = Math.min((current / target) * 100, 100);
                  const isCompleted = ratio >= 100;

                  return (
                    <div key={s.id} className="jar-card">
                      <div className="jar-lid"></div>
                      <div className="jar-container">
                        <div className="jar-percentage">{ratio.toFixed(0)}%</div>
                        <div
                          className={`jar-liquid ${isCompleted ? "completed" : ""}`}
                          style={{ height: `${ratio}%` }}
                        />
                      </div>
                      <div style={{ fontWeight: "700", fontSize: "13px", marginTop: "4px" }}>{s.goal_name}</div>
                      <div style={{ fontSize: "11px", opacity: 0.8, marginBottom: "8px" }}>
                        ₹{current.toFixed(0)} / ₹{target.toFixed(0)}
                      </div>

                      {isCompleted && (
                        <span className="sticker pink" style={{ fontSize: "10px", padding: "4px", width: "100%", textAlign: "center", marginBottom: "6px" }}>
                          Goal met
                        </span>
                      )}
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        placeholder="₹ amount"
                        aria-label={`Amount for ${s.goal_name}`}
                        className="nb-input"
                        style={{ padding: "4px 6px", fontSize: "11px", height: "28px", minWidth: "0", width: "100%" }}
                        value={depositAmounts[s.id] || ""}
                        onChange={e => setDepositAmounts({ ...depositAmounts, [s.id]: e.target.value })}
                      />
                      <div style={{ display: "flex", gap: "4px", width: "100%", marginTop: "4px" }}>
                        {!isCompleted && (
                          <button onClick={() => handleSavingsTransfer(s, "deposit")} className="nb-btn small" style={{ flex: 1 }}>Add</button>
                        )}
                        <button onClick={() => handleSavingsTransfer(s, "withdraw")} className="nb-btn secondary-btn small" style={{ flex: 1 }}
                          disabled={current <= 0}>Withdraw</button>
                        <button onClick={() => handleDeleteGoal(s)} className="icon-btn danger" aria-label={`Delete ${s.goal_name} goal`}>
                          <Trash size={14} weight="bold" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "budgets" && (
        <div className="nb-card">
          <h3 style={{ margin: "0 0 6px 0" }}>Manage categories</h3>
          <p style={{ fontSize: "13px", opacity: 0.8, marginTop: 0 }}>
            Rename or delete categories. Expenses in a deleted category move to "Other".
          </p>
          <CategoryManager categories={categories} onChange={refreshData} notify={notify} />
        </div>
      )}

      {/* TAB 4: ANALYTICS & DISTRIBUTION MATRIX */}
      {activeTab === "analytics" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          <div className="nb-card">
            <h3 style={{ margin: "0 0 16px 0", display: "flex", alignItems: "center", gap: "8px" }}>
              <ChartBar size={24} weight="bold" style={{ color: "var(--accent)" }} /> Spending by category
            </h3>

            {chartData.length === 0 ? (
              <div style={{ textAlign: "center", padding: "40px", border: "2px dashed var(--border)", borderRadius: "8px" }}>
                <p style={{ color: "var(--fg)", opacity: 0.7, fontSize: "14px" }}>No transactions mapped for this period ({viewPeriod === "all" ? "All-Time" : viewPeriod === "week" ? "This Week" : selectedMonth}) to render matrix.</p>
              </div>
            ) : (
              <div style={{ width: "100%", height: "300px", minHeight: "300px" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <XAxis dataKey="category" stroke="var(--fg)" tick={{ fontSize: 12, fontWeight: "bold" }} />
                    <YAxis stroke="var(--fg)" tick={{ fontSize: 12, fontWeight: "bold" }} />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                      contentStyle={{ background: 'var(--card)', border: '2px solid var(--border)', borderRadius: '8px', fontFamily: "inherit" }}
                    />
                    <Bar dataKey="amount" fill="#A8D5BA" stroke="var(--border)" strokeWidth={1} radius={[6, 6, 0, 0]} isAnimationActive={false}>
                      {chartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={colors[index % colors.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* CATEGORY BREAKDOWN GRID */}
          <div className="nb-card">
            <h3 style={{ margin: "0 0 16px 0" }}>Category breakdown</h3>

            {chartData.length === 0 ? (
              <p style={{ fontSize: "13px", opacity: 0.7 }}>No breakdown data available.</p>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
                {chartData.map((c, idx) => {
                  const pct = monthlyTotalSpent > 0 ? (c.amount / monthlyTotalSpent) * 100 : 0;
                  return (
                    <div key={idx} style={{ padding: "16px", background: "var(--muted)", border: "2px solid var(--border)", borderRadius: "10px", boxShadow: "2px 2px 0px var(--shadow)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                        <span style={{ fontWeight: "700", fontSize: "14px" }}>{c.category}</span>
                        <span className="sticker" style={{ background: colors[idx % colors.length], color: "#000" }}>{pct.toFixed(1)}%</span>
                      </div>
                      <div style={{ fontSize: "20px", fontWeight: "800", fontFamily: "inherit", color: "var(--fg)" }}>
                        ₹{c.amount.toFixed(2)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: REPORTS */}
      {activeTab === "reports" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          <div className="nb-card report-screen">
            <div className="report-head">
              <h3 style={{ margin: 0 }}>Reports</h3>
              <div className="view-switcher" role="group" aria-label="Report period">
                {["week", "month", "year"].map(p => (
                  <button key={p} className={`view-switcher-btn ${reportPeriod === p ? "active" : ""}`}
                    onClick={() => { setReportPeriod(p); setReportAnchor(localDateString()); }}>
                    {p === "week" ? "Weekly" : p === "month" ? "Monthly" : "Yearly"}
                  </button>
                ))}
              </div>
              <button type="button" className="icon-btn" aria-label="Download PDF report" title="Download PDF"
                disabled={!report} onClick={() => window.print()}>
                <FilePdf size={20} weight="bold" />
              </button>
            </div>
            <div className="report-nav">
              <button type="button" className="icon-btn" aria-label="Previous period" onClick={() => shiftReport(-1)}><CaretLeft size={16} weight="bold" /></button>
              <strong>{report ? `${fmtDay(report.start)} to ${fmtDay(report.end)}` : "Loading..."}</strong>
              <button type="button" className="icon-btn" aria-label="Next period" disabled={atLatestReport} onClick={() => shiftReport(1)}><CaretRight size={16} weight="bold" /></button>
            </div>
            {reportError && <p className="field-error" role="alert">{reportError}</p>}
          </div>

          {report && (<>
            <div className="kpi-grid">
              <div className="kpi-card"><div className="kpi-card-header"><span className="kpi-title">Total spent</span></div>
                <h2 className="kpi-value" style={{ color: "var(--destructive)" }}>{rupees(report.total)}</h2>
                <span style={{ fontSize: "12px", opacity: 0.7 }}>{report.count} transaction{report.count === 1 ? "" : "s"}</span></div>
              <div className="kpi-card"><div className="kpi-card-header"><span className="kpi-title">Daily average</span></div>
                <h2 className="kpi-value">{rupees(report.daily_average)}</h2>
                <span style={{ fontSize: "12px", opacity: 0.7 }}>over {report.elapsed_days} day{report.elapsed_days === 1 ? "" : "s"}</span></div>
              <div className="kpi-card"><div className="kpi-card-header"><span className="kpi-title">Versus last {reportPeriod}</span></div>
                <h2 className="kpi-value" style={{ color: report.total <= report.previous_total ? "var(--accent)" : "var(--destructive)" }}>
                  {report.previous_total ? `${report.total >= report.previous_total ? "+" : "-"}${Math.abs(Math.round((report.total - report.previous_total) / report.previous_total * 100))}%` : "n/a"}
                </h2>
                <span style={{ fontSize: "12px", opacity: 0.7 }}>last: {rupees(report.previous_total)}</span></div>
            </div>

            <div className="nb-card">
              <h3 style={{ margin: "0 0 12px 0" }}>How to spend smarter</h3>
              <ul className="insight-list">
                {report.insights.map((i, k) => <li key={k} className={`insight ${i.kind}`}>{i.text}</li>)}
              </ul>
              {report.savings_total > 0 && <p style={{ fontSize: "13px", opacity: 0.75, margin: "12px 0 0" }}>Saved so far across your goals: {rupees(report.savings_total)}</p>}
            </div>

            <div className="grid-2col">
              <div className="nb-card">
                <h3 style={{ margin: "0 0 12px 0" }}>By category</h3>
                {report.by_category.length === 0 ? <p style={{ opacity: 0.7 }}>No spending in this period.</p> : report.by_category.map(c => (
                  <div key={c.category} className="cat-bar-row">
                    <div className="cat-bar-label"><span>{c.category}</span><span>{rupees(c.amount)} ({c.percent}%)</span></div>
                    <div className="cat-bar"><div style={{ width: `${Math.max(2, c.percent)}%` }} /></div>
                  </div>
                ))}
              </div>
              <div className="nb-card">
                <h3 style={{ margin: "0 0 12px 0" }}>Biggest expenses</h3>
                {report.top_expenses.length === 0 ? <p style={{ opacity: 0.7 }}>Nothing yet.</p> : report.top_expenses.map((t, k) => (
                  <div key={k} className="draft-row" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
                    <span style={{ opacity: 1, overflowWrap: "anywhere" }}>{t.title} <small style={{ opacity: 0.6 }}>{t.category}, {fmtDay(t.date)}</small></span>
                    <strong>{rupees(t.amount)}</strong>
                  </div>
                ))}
              </div>
            </div>

            {/* Shown only when printing or saving as PDF */}
            <div className="report-print" aria-hidden="true">
              <h1>UniPocket {reportPeriod === "week" ? "weekly" : reportPeriod === "month" ? "monthly" : "yearly"} report</h1>
              <p>{user.name} | {fmtDay(report.start)} to {fmtDay(report.end)}</p>
              <p><strong>Total spent {rupees(report.total)}</strong> | {report.count} transactions | daily average {rupees(report.daily_average)}</p>
              <h2>By category</h2>
              <table><tbody>{report.by_category.map(c => <tr key={c.category}><td>{c.category}</td><td>{rupees(c.amount)}</td><td>{c.percent}%</td></tr>)}</tbody></table>
              <h2>Guidance</h2>
              <ul>{report.insights.map((i, k) => <li key={k}>{i.text}</li>)}</ul>
              <h2>All transactions</h2>
              <table><thead><tr><th>Date</th><th>Title</th><th>Category</th><th>Amount</th></tr></thead>
                <tbody>{report.transactions.map((t, k) => <tr key={k}><td>{t.date}</td><td>{t.title}</td><td>{t.category}</td><td>₹{t.amount.toFixed(2)}</td></tr>)}</tbody></table>
            </div>
          </>)}
        </div>
      )}

      {/* PROFILE SETTINGS TAB */}
      {activeTab === "profile" && (
        <div className="nb-card" style={{ maxWidth: "600px", margin: "0 auto", width: "100%" }}>
          <h3 style={{ borderBottom: "2px solid var(--border)", paddingBottom: "12px", marginBottom: "18px" }}>Profile </h3>
          <form onSubmit={withBusy(handleUpdateProfileSubmit)} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div>
              <label htmlFor="profile-student-id" style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>Student ID</label>
              <input id="profile-student-id" type="text" className="nb-input" value={user.student_id} disabled />
            </div>
            <div>
              <label htmlFor="profile-name" style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>Full name</label>
              <input id="profile-name" type="text" className="nb-input" required minLength={2} value={profileForm.name} onChange={e => setProfileForm({...profileForm, name: e.target.value})} />
            </div>
            <div>
              <label htmlFor="profile-email" style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>College email</label>
              <input id="profile-email" type="email" className="nb-input" required placeholder={`yourname@${EMAIL_DOMAIN}`} value={profileForm.email} onChange={e => setProfileForm({...profileForm, email: e.target.value})} />
            </div>
            <div>
              <label htmlFor="profile-phone" style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>Contact number</label>
              <input id="profile-phone" type="tel" className="nb-input" value={profileForm.contact_number} onChange={e => setProfileForm({...profileForm, contact_number: e.target.value})} />
            </div>
            <button type="submit" className="nb-btn" style={{ marginTop: "6px" }} disabled={busy}>Save profile</button>
          </form>

          <h4 style={{ borderTop: "2px dashed var(--border)", paddingTop: "16px", marginTop: "24px" }}>Change password</h4>
          <form onSubmit={withBusy(handleChangePassword)} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <input type="password" className="nb-input" aria-label="Current password" placeholder="Current password" autoComplete="current-password" required
              value={passwordForm.current_password} onChange={e => setPasswordForm({ ...passwordForm, current_password: e.target.value })} />
            <input type="password" className="nb-input" aria-label="New password" placeholder="New password (8+ characters, a letter and a number)" autoComplete="new-password" required minLength={8}
              value={passwordForm.new_password} onChange={e => setPasswordForm({ ...passwordForm, new_password: e.target.value })} />
            <input type="password" className="nb-input" aria-label="Confirm new password" placeholder="Confirm new password" autoComplete="new-password" required
              value={passwordForm.confirm} onChange={e => setPasswordForm({ ...passwordForm, confirm: e.target.value })} />
            <button type="submit" className="nb-btn" disabled={busy}>Change password</button>
          </form>

          <h4 style={{ borderTop: "2px dashed var(--border)", paddingTop: "16px", marginTop: "24px" }}>SETUP</h4>
          <p style={{ fontSize: "13px", opacity: 0.8 }}>Walk through categories and budgets again.</p>
          <button type="button" className="nb-btn secondary-btn" onClick={() => setSetupReopened(true)}>Open setup wizard</button>
        </div>
      )}

      {/* FLOATING COLLAPSIBLE CHATBOT WIDGET */}
      <div className="chat-floating-btn" onClick={() => setChatOpen(!chatOpen)}>
        <ChatCircleText size={30} weight="fill" style={{ color: "var(--on-primary)" }} />
      </div>

      {chatOpen && (
        <div className="chat-floating-drawer">
          <div className="chat-drawer-header">
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Lightbulb size={22} weight="fill" />
              <span style={{ fontWeight: "800", fontSize: "14px", fontFamily: "inherit" }}>Pocky - AI Coach</span>
            </div>
            <button
              onClick={() => setChatOpen(false)}
              style={{ background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", padding: 0 }}
            >
              <X size={20} weight="bold" style={{ color: "var(--on-primary)" }} />
            </button>
          </div>
          <div className="chat-messages">
            {chatLog.map((chat, idx) => (
              <div key={idx} className={`chat-bubble ${chat.sender}`}>
                {chat.text}
                {chat.draft && (
                  <div className="draft-card" data-status={chat.draft.status}>
                    <div className="draft-row"><span>Amount</span><strong>₹{chat.draft.amount}</strong></div>
                    <div className="draft-row"><span>Title</span><strong>{chat.draft.title}</strong></div>
                    <div className="draft-row"><span>Date</span><strong>{chat.draft.date}</strong></div>
                    <div className="draft-row">
                      <label htmlFor={`draft-cat-${idx}`}>Category</label>
                      <select id={`draft-cat-${idx}`} className="nb-select" value={chat.draft.category}
                        disabled={chat.draft.status !== "pending"}
                        onChange={e => updateDraft(idx, { category: e.target.value })}>
                        {categoryNames.map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                    {chat.draft.status === "saved" ? <div className="draft-done">Logged</div>
                      : chat.draft.status === "dismissed" ? <div className="draft-done">Cancelled</div>
                      : (
                        <div className="draft-actions">
                          <button type="button" className="nb-btn" disabled={chat.draft.status === "saving"} onClick={() => confirmDraft(idx)}>Log it</button>
                          <button type="button" className="link-btn" onClick={() => updateDraft(idx, { status: "dismissed" })}>Cancel</button>
                        </div>
                      )}
                  </div>
                )}
              </div>
            ))}
            {chatLoading && <div className="chat-bubble ai" style={{ opacity: 0.6 }}>Pocky is thinking...</div>}
          </div>
          <form onSubmit={handleSendChat} className="chat-input-bar">
            <input
              type="text"
              placeholder={listening ? "Listening..." : "Ask, or say \"I spent 250 on lunch\""}
              aria-label="Message Pocky"
              maxLength={500}
              value={chatInput}
              onChange={e => setChatInput(e.target.value)}
              disabled={chatLoading}
            />
            {SpeechRecognitionApi && (
              <button type="button" className={`mic-btn ${listening ? "on" : ""}`} onClick={toggleMic}
                aria-label={listening ? "Stop listening" : "Speak an expense"} aria-pressed={listening} disabled={chatLoading}>
                {listening ? <Stop size={18} weight="fill" /> : <Microphone size={18} weight="bold" />}
              </button>
            )}
            <button type="submit" disabled={chatLoading}>Ask</button>
          </form>
        </div>
      )}

      {/* FOOTER */}
      <footer style={{ textAlign: "center", padding: "24px 0 8px", fontSize: "12px", opacity: 0.5, borderTop: "2px dashed var(--border)", marginTop: "8px" }}>
        <button type="button" className="link-btn" onClick={() => setLegalModal("privacy")}>Privacy Policy</button>
        {" | "}
        <button type="button" className="link-btn" onClick={() => setLegalModal("terms")}>Terms of Service</button>
        {" | "}
        <span>UniPocket &copy; {new Date().getFullYear()}</span>
      </footer>

      {/* Cookie Consent Banner */}
      {!cookieConsent && (
        <div className="cookie-banner">
          <span>We use local storage to keep you logged in and save your preferences. No third-party cookies.</span>
          <button className="nb-btn" style={{ padding: "6px 14px", fontSize: "12px", flexShrink: 0 }} onClick={() => { setCookieConsent(true); try { localStorage.setItem("unipocket_cookie_consent", "true"); } catch {} }}>
            Accept
          </button>
        </div>
      )}

      {/* Legal Modal */}
      {legalModal && (
        <div className="legal-overlay" onClick={() => setLegalModal(null)}>
          <div className="legal-modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h2 style={{ margin: 0, fontSize: "20px" }}>{legalModal === "privacy" ? "Privacy Policy" : "Terms of Service"}</h2>
              <button onClick={() => setLegalModal(null)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "20px", color: "var(--fg)" }}><X size={18} /></button>
            </div>
            <div className="legal-content">
              {legalModal === "privacy" ? (
                <>
                  <p><strong>Last updated:</strong> October 2026</p>
                  <h3>Information We Collect</h3>
                  <p>UniPocket collects the information you provide during registration: your student ID, name, email address, and contact number. We also store the financial data you enter, including expenses, budgets, and savings goals.</p>
                  <h3>How We Use Your Data</h3>
                  <p>Your data is used solely to provide the UniPocket service. We do not sell, share, or distribute your personal data to third parties.</p>
                  <h3>Data Storage & Security</h3>
                  <p>Your data is stored in a secure MySQL database with SSL encryption. Passwords are hashed using industry-standard algorithms. We use HTTPS for all data transmission.</p>
                  <h3>Local Storage</h3>
                  <p>We use your browser's local storage to maintain your login session and theme preference. No tracking cookies are used.</p>
                  <h3>Contact</h3>
                  <p>For privacy-related questions, reach out via your registered college email.</p>
                </>
              ) : (
                <>
                  <p><strong>Last updated:</strong> October 2026</p>
                  <h3>Acceptance of Terms</h3>
                  <p>By using UniPocket, you agree to these Terms. If you do not agree, please do not use the platform.</p>
                  <h3>Description of Service</h3>
                  <p>UniPocket is a student financial management tool provided free of charge for educational purposes.</p>
                  <h3>User Responsibilities</h3>
                  <p>You are responsible for maintaining the security of your account credentials and providing accurate information.</p>
                  <h3>Disclaimer</h3>
                  <p>Financial insights and AI tips are for informational purposes only and do not constitute professional financial advice.</p>
                  <h3>Limitation of Liability</h3>
                  <p>UniPocket is provided "as is" without warranty. We are not liable for any financial losses resulting from reliance on information provided by the platform.</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <Toasts toasts={toasts} onUndo={handleUndoExpense} />
    </div>
  );
}

function AuthField({ id, label, hint, error, children }) {
  return (
    <div>
      <label htmlFor={id} style={{ display: "block", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}>{label}</label>
      {React.cloneElement(children, {
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error || hint ? `${id}-help` : undefined,
        className: `${children.props.className}${error ? " invalid" : ""}`
      })}
      {(error || hint) && (
        <div id={`${id}-help`} className={error ? "field-error" : "field-hint"}>{error || hint}</div>
      )}
    </div>
  );
}

function Toasts({ toasts, onUndo }) {
  if (toasts.length === 0) return null;
  const icons = { success: <CheckCircle size={18} weight="fill" />, error: <WarningCircle size={18} weight="fill" />, info: <Info size={18} weight="fill" /> };
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map(toast => (
        <div key={toast.id} className={`toast-item ${toast.type}`}>
          <div className="toast-message">
            <span>{icons[toast.type]}</span>
            <span>{toast.message}</span>
          </div>
          {toast.undoExpenseId && (
            <button className="toast-undo-btn" onClick={() => onUndo(toast.id, toast.undoExpenseId)}>Undo</button>
          )}
        </div>
      ))}
    </div>
  );
}


function NotFound() {
  useEffect(() => { document.title = "Page not found | UniPocket"; }, []);
  return (
    <div className="app-container" style={{ minHeight: "100vh", justifyContent: "center", alignItems: "center", textAlign: "center" }}>
      <div className="nb-card" style={{ maxWidth: "420px", padding: "32px" }}>
        <h1 style={{ fontSize: "56px", margin: "0 0 8px" }}>404</h1>
        <p style={{ margin: "0 0 20px" }}>That page doesn't exist. Head back to UniPocket and carry on.</p>
        <a className="nb-btn" href="/" style={{ display: "inline-flex", textDecoration: "none" }}>Back to UniPocket</a>
      </div>
    </div>
  );
}

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  return path === "/" || path === "/index.html" ? <AppMain /> : <NotFound />;
}
