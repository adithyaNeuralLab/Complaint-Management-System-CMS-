import { useId, useMemo, useState } from "react";
import { CATEGORIES } from "../constants/complaints.js";
import { IconPlus, IconSearch, IconThumbsUp } from "./Icons.jsx";

export function KnowledgeBaseView({
  articles,
  lang,
  canEdit,
  onVoteHelpful,
  onCreateArticle,
}) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [showAdd, setShowAdd] = useState(false);

  const [form, setForm] = useState({
    title: "",
    title_kn: "",
    category: "IT & Wi-Fi",
    summary: "",
    summary_kn: "",
    steps: "",
    tags: "",
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((art) => {
      if (category !== "All" && art.category !== category) return false;
      if (!q) return true;
      const hay = `${art.title} ${art.title_kn || ""} ${art.summary} ${art.category} ${(art.tags || []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [articles, query, category]);

  const handleAdd = async (e) => {
    e.preventDefault();
    await onCreateArticle(form);
    setForm({
      title: "",
      title_kn: "",
      category: "IT & Wi-Fi",
      summary: "",
      summary_kn: "",
      steps: "",
      tags: "",
    });
    setShowAdd(false);
  };

  return (
    <section aria-label="Knowledge base and FAQs" className="kb-section">
      <div className="kb-toolbar">
        <div className="search-field-wrap">
          <label htmlFor={searchId} className="visually-hidden">Search FAQs</label>
          <span className="search-icon-prefix"><IconSearch size={16} /></span>
          <input
            id={searchId}
            type="search"
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search self-service troubleshooting guides (Wi-Fi, projector, geyser, hostel)..."
          />
        </div>

        <select
          className="filter-select"
          aria-label="Filter KB by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="All">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        {canEdit && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowAdd((v) => !v)}
          >
            <IconPlus size={16} />
            <span>{showAdd ? "Cancel" : "Add KB Article"}</span>
          </button>
        )}
      </div>

      {showAdd && (
        <form className="kb-create-card" onSubmit={handleAdd}>
          <h3>Publish Self-Service Article</h3>
          <div className="form-grid-2">
            <input
              type="text"
              className="form-input"
              placeholder="Title (English)"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
            <input
              type="text"
              className="form-input"
              placeholder="Title (Kannada - optional)"
              value={form.title_kn}
              onChange={(e) => setForm({ ...form, title_kn: e.target.value })}
            />
            <select
              className="form-input"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            >
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              type="text"
              className="form-input"
              placeholder="Tags (comma-separated: wifi, portal)"
              value={form.tags}
              onChange={(e) => setForm({ ...form, tags: e.target.value })}
            />
          </div>
          <textarea
            className="form-textarea"
            rows={2}
            placeholder="Summary solution (English)"
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
            required
          />
          <textarea
            className="form-textarea"
            rows={3}
            placeholder="Step-by-step instructions (one step per line)"
            value={form.steps}
            onChange={(e) => setForm({ ...form, steps: e.target.value })}
          />
          <div className="dialog-footer">
            <button type="submit" className="btn btn-primary">Publish Article</button>
          </div>
        </form>
      )}

      <div className="kb-grid">
        {filtered.map((art) => (
          <article key={art._id} className="kb-card">
            <div className="kanban-card-top">
              <span className="category-pill">{art.category}</span>
              <button
                type="button"
                className="btn btn-xs btn-secondary"
                onClick={() => onVoteHelpful(art._id)}
              >
                <IconThumbsUp size={13} />
                <span>Helpful ({art.helpfulCount || 0})</span>
              </button>
            </div>

            <h3 className="kb-card-title">
              {lang === "kn" && art.title_kn ? art.title_kn : art.title}
            </h3>
            <p className="kb-card-summary">
              {lang === "kn" && art.summary_kn ? art.summary_kn : art.summary}
            </p>

            {art.steps && art.steps.length > 0 && (
              <ol className="kb-steps-list">
                {art.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
