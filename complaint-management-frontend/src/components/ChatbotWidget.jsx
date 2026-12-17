import { useRef, useState } from "react";
import { governanceApi } from "../services/apiClient.js";
import { generateLocalChatbotReply } from "../utils/localIntelligence.js";

const WELCOME_MESSAGE = {
  id: "welcome",
  sender: "ai",
  text: "Hi! I'm the Campus AI Assistant. Describe an issue to draft a ticket, enter a ticket ID like C001, ask an FAQ or policy question, or type 'SOS'.",
  citations: [],
};

function createChatSessionId() {
  return `CHAT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

export function ChatbotWidget({
  demoMode,
  accessToken = "",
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
  const [sessionId, setSessionId] = useState(createChatSessionId);
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const msgSeqRef = useRef(0);

  const nextId = (prefix) => {
    msgSeqRef.current += 1;
    return `${prefix}-${Date.now()}-${msgSeqRef.current}`;
  };

  const resetChat = () => {
    setSessionId(createChatSessionId());
    setMessages([WELCOME_MESSAGE]);
  };

  const sendMessage = async (e) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    const userMsgId = nextId("u");
    const aiMsgId = nextId("ai");
    setMessages((prev) => [...prev, { id: userMsgId, sender: "user", text }]);
    setBusy(true);

    try {
      if (demoMode) {
        const res = generateLocalChatbotReply(text, complaints, kbArticles);
        setMessages((prev) => [
          ...prev,
          {
            id: aiMsgId,
            sender: "ai",
            text: res.reply,
            action: res.action,
            ticketId: res.ticketId,
            draftComplaint: res.draftComplaint,
            citations: res.citations || [],
            provider: "local",
          },
        ]);
        return;
      }

      // Live mode: create streaming placeholder and render SSE tokens incrementally
      setMessages((prev) => [
        ...prev,
        {
          id: aiMsgId,
          sender: "ai",
          text: "",
          streaming: true,
          citations: [],
        },
      ]);

      try {
        await governanceApi.chatbotStream(
          { message: text, sessionId },
          {
            accessToken,
            onMeta: (meta) => {
              if (meta.sessionId) setSessionId(meta.sessionId);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === aiMsgId
                    ? {
                        ...m,
                        citations: Array.isArray(meta.citations) ? meta.citations : m.citations,
                        action: meta.action || m.action,
                        ticketId: meta.ticketId || m.ticketId,
                        draftComplaint: meta.draftComplaint || m.draftComplaint,
                        guardrailBlocked: Boolean(meta.guardrailBlocked),
                      }
                    : m
                )
              );
            },
            onToken: (token) => {
              setMessages((prev) =>
                prev.map((m) => (m.id === aiMsgId ? { ...m, text: `${m.text}${token}` } : m))
              );
            },
            onDone: (done) => {
              if (done.sessionId) setSessionId(done.sessionId);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === aiMsgId
                    ? {
                        ...m,
                        text: done.reply || m.text,
                        streaming: false,
                        action: done.action ?? m.action,
                        ticketId: done.ticketId ?? m.ticketId,
                        draftComplaint: done.draftComplaint ?? m.draftComplaint,
                        citations: Array.isArray(done.citations) ? done.citations : m.citations,
                        provider: done.provider || "local",
                        guardrailBlocked: Boolean(done.guardrailBlocked),
                      }
                    : m
                )
              );
            },
          }
        );
      } catch {
        const localFallback = generateLocalChatbotReply(text, complaints, kbArticles);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMsgId
              ? {
                  ...m,
                  text: localFallback.reply,
                  streaming: false,
                  action: localFallback.action,
                  ticketId: localFallback.ticketId,
                  draftComplaint: localFallback.draftComplaint,
                  citations: localFallback.citations || [],
                  provider: "local",
                }
              : m
          )
        );
      }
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
                RAG Citations · Streaming · Guardrails
              </span>
            </div>
            <div className="chatbot-header-actions">
              <button type="button" className="btn btn-ghost btn-xs" onClick={resetChat}>
                New Chat
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </header>

          <div className="chatbot-messages" aria-live="polite">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`chat-bubble chat-bubble-${m.sender}${m.guardrailBlocked ? " chat-bubble-guardrail" : ""}`}
              >
                <p style={{ margin: 0, whiteSpace: "pre-line" }}>
                  {m.text}
                  {m.streaming && <span className="streaming-cursor" aria-label="Streaming response">▍</span>}
                </p>

                {Array.isArray(m.citations) && m.citations.length > 0 && (
                  <div className="chat-citations" aria-label="Retrieved sources">
                    <span className="cell-sub">Sources:</span>
                    {m.citations.map((cit) => (
                      <button
                        key={`${m.id}-${cit.sourceId}`}
                        type="button"
                        className="citation-chip"
                        title={`${cit.title}: ${cit.snippet || ""}`}
                        onClick={() => {
                          if (cit.sourceType === "resolved_complaint" && onOpenTicket) {
                            onOpenTicket(cit.sourceId);
                            setOpen(false);
                          } else if (cit.sourceType === "kb" && onOpenKb) {
                            onOpenKb();
                            setOpen(false);
                          }
                        }}
                      >
                        [{cit.sourceId}] {cit.title.slice(0, 28)}
                      </button>
                    ))}
                  </div>
                )}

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
