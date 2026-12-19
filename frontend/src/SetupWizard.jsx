import React, { useEffect, useState } from "react";
import api, { errorMessage } from "./api";
import CategoryManager from "./CategoryManager.jsx";

const STEPS = ["Categories", "Budgets", "Review"];

/**
 * Three-step onboarding. Every step can be revisited from the stepper, and
 * everything set here can be changed later from Budgets & Savings.
 */
export default function SetupWizard({ user, categories, budgets, refresh, onFinish, onCancel, notify }) {
  const [step, setStep] = useState(0);
  const [limits, setLimits] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setLimits(prev => {
      const next = {};
      categories.forEach(c => {
        const existing = budgets.find(b => b.category === c.name);
        next[c.name] = prev[c.name] ?? (existing ? String(existing.amount_limit) : "");
      });
      return next;
    });
  }, [categories, budgets]);

  const saveBudgets = async () => {
    for (const cat of categories) {
      const raw = (limits[cat.name] || "").trim();
      const existing = budgets.find(b => b.category === cat.name);
      if (raw === "") {
        if (existing) await api.delete(`/budgets/${existing.id}`);
        continue;
      }
      const value = Number(raw);
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error(`Enter a positive amount for ${cat.name}, or leave it blank.`);
      }
      if (!existing || Number(existing.amount_limit) !== value) {
        await api.put("/budgets", { category: cat.name, amount_limit: value });
      }
    }
    await refresh();
  };

  const goTo = async (target) => {
    if (target === step || saving) return;
    setError("");
    if (step === 1) {
      setSaving(true);
      try {
        await saveBudgets();
      } catch (err) {
        setError(err.response ? errorMessage(err) : err.message);
        setSaving(false);
        return;
      }
      setSaving(false);
    }
    setStep(target);
  };

  const finish = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await api.put("/me/setup", { completed: true });
      onFinish(res.data.user);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  const budgeted = budgets.filter(b => categories.some(c => c.name === b.category));
  const total = budgeted.reduce((sum, b) => sum + Number(b.amount_limit), 0);

  return (
    <div className="app-container" style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh" }}>
      <div className="setup-box">
        <div className="setup-stepper-header">
          <div>
            <h2 style={{ margin: 0, fontSize: "20px" }}>Set up UniPocket</h2>
            <span style={{ fontSize: "12px", opacity: 0.7 }}>Hi {user.name.split(" ")[0]}! You can change all of this later.</span>
          </div>
          <nav aria-label="Setup steps" style={{ display: "flex", gap: "8px" }}>
            {STEPS.map((label, i) => (
              <button key={label} type="button" onClick={() => goTo(i)} disabled={saving}
                className={`setup-step-bubble ${i === step ? "active" : i < step ? "done" : ""}`}
                aria-current={i === step ? "step" : undefined} title={label} aria-label={`Step ${i + 1}: ${label}`}>
                {i + 1}
              </button>
            ))}
          </nav>
        </div>

        {error && <div className="form-error" role="alert">{error}</div>}

        {step === 0 && (
          <section>
            <h3 style={{ marginTop: 0 }}>Step 1 of 3: Spending categories</h3>
            <p style={{ fontSize: "13px", lineHeight: 1.5, marginTop: 0 }}>
              We've added these default categories for you. Rename or remove the ones you don't need, or add your own.
            </p>
            <CategoryManager categories={categories} onChange={refresh} notify={notify} />
          </section>
        )}

        {step === 1 && (
          <section>
            <h3 style={{ marginTop: 0 }}>Step 2 of 3: Monthly budgets</h3>
            <p style={{ fontSize: "13px", lineHeight: 1.5, marginTop: 0 }}>
              Set a monthly cap for any category you want to keep in check. Leave the rest blank.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {categories.map(cat => (
                <label key={cat.id} className="budget-input-row">
                  <span>{cat.name}</span>
                  <span className="money-input">
                    <span aria-hidden="true">₹</span>
                    <input type="number" inputMode="decimal" min="1" step="0.01" className="nb-input" placeholder="No limit"
                      value={limits[cat.name] ?? ""} onChange={e => setLimits({ ...limits, [cat.name]: e.target.value })} />
                  </span>
                </label>
              ))}
            </div>
          </section>
        )}

        {step === 2 && (
          <section>
            <h3 style={{ marginTop: 0 }}>Step 3 of 3: Review</h3>
            <p style={{ fontSize: "13px", marginTop: 0 }}><strong>{categories.length}</strong> categories:</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "16px" }}>
              {categories.map(c => <span key={c.id} className="sticker cyan" style={{ fontSize: "12px" }}>{c.name}</span>)}
            </div>
            {budgeted.length === 0 ? (
              <p style={{ fontSize: "13px" }}>No budgets set. You can add them any time under Budgets & Savings.</p>
            ) : (
              <table className="review-table">
                <tbody>
                  {budgeted.map(b => (
                    <tr key={b.id}><td>{b.category}</td><td>₹{Number(b.amount_limit).toLocaleString("en-IN")}</td></tr>
                  ))}
                  <tr><td><strong>Total per month</strong></td><td><strong>₹{total.toLocaleString("en-IN")}</strong></td></tr>
                </tbody>
              </table>
            )}
          </section>
        )}

        <div style={{ display: "flex", gap: "10px" }}>
          {step > 0 && (
            <button type="button" className="nb-btn secondary-btn" style={{ flex: 1 }} onClick={() => goTo(step - 1)} disabled={saving}>
              ← Back
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button type="button" className="nb-btn" style={{ flex: 2 }} onClick={() => goTo(step + 1)} disabled={saving}>
              {saving ? "Saving…" : `Next: ${STEPS[step + 1]} →`}
            </button>
          ) : (
            <button type="button" className="nb-btn" style={{ flex: 2 }} onClick={finish} disabled={saving}>
              {saving ? "Finishing…" : "Finish setup"}
            </button>
          )}
        </div>
        {onCancel ? (
          <button type="button" className="link-btn" onClick={onCancel}>Close and go back to the dashboard</button>
        ) : (
          step < 2 && <button type="button" className="link-btn" onClick={finish} disabled={saving}>Skip setup for now</button>
        )}
      </div>
    </div>
  );
}
