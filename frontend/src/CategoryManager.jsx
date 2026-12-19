import React, { useState } from "react";
import { PencilSimple, Trash, Check, X, Plus } from "@phosphor-icons/react";
import api, { errorMessage } from "./api";

const FALLBACK = "Other";

/** Add, rename and delete categories. Used in the setup wizard and in Budgets. */
export default function CategoryManager({ categories, onChange, notify }) {
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const add = (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    run(async () => {
      await api.post("/categories", { name });
      setNewName("");
      await onChange();
    });
  };

  const saveRename = (cat) => run(async () => {
    const name = editName.trim();
    if (!name || name === cat.name) { setEditingId(null); return; }
    const res = await api.patch(`/categories/${cat.id}`, { name });
    setEditingId(null);
    notify?.(res.data.message);
    await onChange();
  });

  const remove = (cat) => {
    const warning = cat.expense_count > 0
      ? `Delete "${cat.name}"? Its ${cat.expense_count} expense(s) will move to "${FALLBACK}" and its budget will be removed.`
      : `Delete "${cat.name}"?`;
    if (!window.confirm(warning)) return;
    run(async () => {
      const res = await api.delete(`/categories/${cat.id}`);
      notify?.(res.data.message);
      await onChange();
    });
  };

  return (
    <div>
      <form onSubmit={add} style={{ display: "flex", gap: "8px", marginBottom: "12px" }}>
        <label htmlFor="new-category" className="sr-only">New category name</label>
        <input id="new-category" type="text" className="nb-input" placeholder="Add a category, e.g. Hostel Rent"
          maxLength={50} value={newName} onChange={e => setNewName(e.target.value)} disabled={busy} />
        <button type="submit" className="nb-btn" style={{ padding: "10px 14px" }} disabled={busy || !newName.trim()}
          aria-label="Add category">
          <Plus size={18} weight="bold" />
        </button>
      </form>

      {error && <div className="form-error" role="alert">{error}</div>}

      <ul className="category-list">
        {categories.map(cat => (
          <li key={cat.id} className="category-row">
            {editingId === cat.id ? (
              <>
                <input className="nb-input" value={editName} maxLength={50} autoFocus aria-label={`Rename ${cat.name}`}
                  onChange={e => setEditName(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") saveRename(cat); if (e.key === "Escape") setEditingId(null); }} />
                <button type="button" className="icon-btn" onClick={() => saveRename(cat)} disabled={busy} aria-label="Save">
                  <Check size={16} weight="bold" />
                </button>
                <button type="button" className="icon-btn" onClick={() => setEditingId(null)} aria-label="Cancel">
                  <X size={16} weight="bold" />
                </button>
              </>
            ) : (
              <>
                <span className="category-name">{cat.name}</span>
                <span className="category-meta">
                  {cat.expense_count > 0 ? `${cat.expense_count} expense${cat.expense_count === 1 ? "" : "s"}` : ""}
                </span>
                {cat.name === FALLBACK ? (
                  <span className="category-meta" title="Expenses from deleted categories move here">default</span>
                ) : (
                  <>
                    <button type="button" className="icon-btn" disabled={busy} aria-label={`Rename ${cat.name}`}
                      onClick={() => { setEditingId(cat.id); setEditName(cat.name); }}>
                      <PencilSimple size={16} weight="bold" />
                    </button>
                    <button type="button" className="icon-btn danger" disabled={busy} aria-label={`Delete ${cat.name}`}
                      onClick={() => remove(cat)}>
                      <Trash size={16} weight="bold" />
                    </button>
                  </>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
