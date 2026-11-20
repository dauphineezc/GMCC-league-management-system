"use client";

import { useState } from "react";

export default function EditTeamName({
  teamId,
  initialName,
}: {
  teamId: string;
  initialName: string;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSave = async () => {
    if (!name.trim()) {
      setError("Team name cannot be empty.");
      return;
    }

    setSaving(true);
    setError("");

    try {
      const response = await fetch(`/api/teams/${teamId}/name`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to update team name");
      }

      setIsEditing(false);
      window.location.reload();
    } catch (err: any) {
      setError(err.message || "Something went wrong");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setName(initialName);
    setIsEditing(false);
    setError("");
  };

  if (!isEditing) {
    return (
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
        <h1 className="page-title" style={{ margin: 0 }}>{name}</h1>
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          className="icon-btn icon-btn--edit"
          style={{
            width: "28px",
            height: "28px",
            flexShrink: 0,
            marginBottom: "2px",
          }}
          title="Edit team name"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="m18.5 2.5 3 3L12 15l-4 1 1-4Z" />
          </svg>
        </button>
      </div>
    );
  }

  return (
    <div className="card--soft" style={{ padding: 16 }}>
      <label htmlFor="team-name" style={{ display: "block", marginBottom: 8, fontWeight: 500, color: "var(--navy)" }}>
        Team Name
      </label>
      <input
        id="team-name"
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="input"
        style={{ width: "100%" }}
        placeholder="Enter a name for your team..."
        onKeyDown={(e) => {
          if (e.key === "Enter") handleSave();
          if (e.key === "Escape") handleCancel();
        }}
        autoFocus
      />

      {error && (
        <div style={{ color: "#c62828", marginTop: 8, fontSize: 14 }}>
          {error}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          className="btn btn--outline btn--sm"
          onClick={handleCancel}
          disabled={saving}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
