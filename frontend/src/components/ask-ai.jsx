import { useEffect, useRef, useState } from "react";
import { Sparkles, SendHorizontal } from "lucide-react";

const CARD = "bg-white/75 backdrop-blur-xl shadow-[0_12px_40px_-16px_rgba(79,70,229,0.28)]";

const SUGGESTIONS = [
  "Summarise the recent commits",
  "Which dependencies look risky?",
  "How can I reduce circular dependencies?",
  "Who should review my next change?",
];

/* Calls YOUR backend, which talks to the LLM. Never put an API key in frontend code. */
async function askLLM(messages) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
  });
  if (!res.ok) throw new Error("Request failed");
  const data = await res.json();
  return data.reply;
}

function AskAI() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function send(text) {
    const content = text.trim();
    if (!content || loading) return;
    const next = [...messages, { role: "user", content }];
    setMessages(next);
    setInput("");
    setLoading(true);
    try {
      const reply = await askLLM(next);
      setMessages([...next, { role: "assistant", content: reply }]);
    } catch {
      setMessages([...next, { role: "assistant", content: "Sorry, I couldn't get an answer. Please try again." }]);
    } finally {
      setLoading(false);
    }
  }

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  };

  return (
    <section className={`flex h-full w-full flex-col rounded-[28px] ${CARD}`}>
      {/* Messages */}
      <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 via-indigo-500 to-fuchsia-500 text-white shadow-lg">
              <Sparkles size={26} />
            </span>
            <h2 className="mt-4 text-2xl font-semibold tracking-tight text-indigo-950">Ask about your repository</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Get answers and suggested fixes for your code, commits and dependencies.
            </p>
            <div className="mt-6 flex max-w-xl flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-full bg-white/80 px-4 py-2 text-sm text-slate-600 shadow-sm transition hover:bg-white hover:text-indigo-700"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={i} className={`flex gap-3 ${m.role === "user" ? "justify-end" : ""}`}>
              {m.role === "assistant" && (
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-400 to-fuchsia-500 text-white">
                  <Sparkles size={15} />
                </span>
              )}
              <p
                className={`max-w-[80%] whitespace-pre-wrap rounded-3xl px-4 py-2.5 text-sm leading-6 ${
                  m.role === "user"
                    ? "bg-gradient-to-r from-teal-500 to-indigo-500 text-white"
                    : "bg-white text-slate-700 shadow-sm"
                }`}
              >
                {m.content}
              </p>
            </div>
          ))
        )}

        {loading && (
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-teal-400 to-fuchsia-500 text-white">
              <Sparkles size={15} />
            </span>
            <div className="flex gap-1 rounded-full bg-white px-4 py-3 shadow-sm">
              {[0, 150, 300].map((d) => (
                <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-400" style={{ animationDelay: `${d}ms` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <div className="p-3 sm:p-4">
        <div className="flex items-end gap-2 rounded-3xl bg-indigo-50/70 p-2 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-300">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Ask a question about your repo"
            aria-label="Message"
            className="max-h-32 flex-1 resize-none bg-transparent px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            onClick={() => send(input)}
            disabled={!input.trim() || loading}
            aria-label="Send message"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-teal-500 to-indigo-500 text-white transition disabled:opacity-40"
          >
            <SendHorizontal size={17} />
          </button>
        </div>
      </div>
    </section>
  );
}

export default AskAI;