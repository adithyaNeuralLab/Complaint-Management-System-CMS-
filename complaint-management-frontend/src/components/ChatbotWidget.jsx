import { useState } from "react";
import { governanceApi } from "../services/apiClient.js";
import { generateLocalChatbotReply } from "../utils/localIntelligence.js";

export function ChatbotWidget({
  demoMode,
  complaints,
  kbArticles,
  onPrefillComplaint,
  onOpenTicket,
  onOpenSos,
  onOpenKb,
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: "welcome",
      sender: "ai",
      text: "Hi! I'm the Campus AI Assistant. Describe an issue to draft a ticket, enter a ticket ID like C001, ask an FAQ question, or type 'SOS'.",
    },
  ]);

  const sendMessage = async (e) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, sender: "user", text }]);
    setBusy(true);
    try {
      let res;
      if (demoMode) {
        res = generateLocalChatbotReply(text, complaints, kbArticles);
      } else {
        res = await governanceApi.chatbot(text).catch(() =>
          generateLocalChatbotReply(text, complaints, kbArticles)
        );
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          sender: "ai",
          text: res.reply,
          action: res.action,
          ticketId: res.ticketId,
          draftComplaint: res.draftComplaint,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="chatbot-dock">
      {open && (
        <section className="chatbot-panel" aria-label="AI Grievance Assistant">
          <header className="chatbot-header">
            <div>
              <strong>AI Campus Assistant</strong>
              <span className="cell-sub" style={{ display: "block" }}>
                NLP Triage · Ticket Tracking · FAQ Help
              </span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
              Close
            </button>
          </header>

          <div className="chatbot-messages">
            {messages.map((m) => (
              <div key={m.id} className={`chat-bubble chat-bubble-${m.sender}`}>
                <p style={{ margin: 0 }}>{m.text}</p>
                {m.action === "PREFILL_COMPLAINT" && m.draftComplaint && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ marginTop: "8px" }}
                    onClick={() => {
                      onPrefillComplaint(m.draftComplaint);
                      setOpen(false);
                    }}
                  >
                    Create Pre-filled Complaint
                  </button>
                )}
                {m.action === "OPEN_TICKET" && m.ticketId && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ marginTop: "8px" }}
                    onClick={() => {
                      onOpenTicket(m.ticketId);
                      setOpen(false);
                    }}
                  >
                    View {m.ticketId}
                  </button>
                )}
                {m.action === "OPEN_SOS" && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ marginTop: "8px" }}
                    onClick={() => {
                      onOpenSos();
                      setOpen(false);
                    }}
                  >
                    Trigger Emergency SOS
                  </button>
                )}
                {m.action === "OPEN_KB" && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ marginTop: "8px" }}
                    onClick={() => {
                      onOpenKb();
                      setOpen(false);
                    }}
                  >
                    Open Knowledge Base
                  </button>
                )}
              </div>
            ))}
          </div>

          <form className="chatbot-form" onSubmit={sendMessage}>
            <input
              type="text"
              placeholder="Ask about C001 or describe an issue..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="field-control"
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              Send
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="chatbot-fab btn btn-primary"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {open ? "Hide AI Assistant" : "AI Assistant"}
      </button>
    </div>
  );
}
