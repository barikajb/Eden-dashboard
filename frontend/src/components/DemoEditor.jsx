import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAiEditDemo, useDemoContent, usePreviewDemo, usePublishDemo } from "../hooks/queries.js";
import { useToast } from "./ui/Toast.jsx";

const FEATURES = [
  { id: "chatbot", label: "AI chat assistant" },
  { id: "booking", label: "Online booking" },
  { id: "ordering", label: "Online ordering" },
];
const FONTS = [
  { id: "modern", label: "Modern (clean sans-serif)" },
  { id: "classic", label: "Classic (elegant serif)" },
  { id: "rounded", label: "Rounded (friendly)" },
];
const EXAMPLES = [
  "Make it navy blue with a classic font",
  "Add a Gluten-free tab with 3 pizzas",
  "Shorter, punchier headline about fast delivery",
  "Remove the chat assistant",
];

/**
 * Full-screen editor for a finished demo: a "Tell Claude what to change" box and a form, both editing
 * one draft with a live preview. Nothing goes live until "Save & publish".
 */
export default function DemoEditor({ job, business, onClose }) {
  const toast = useToast();
  const loaded = useDemoContent(job.job_id);
  const preview = usePreviewDemo();
  const aiEdit = useAiEditDemo();
  const publish = usePublishDemo(business.place_id);

  const [draft, setDraft] = useState(null);
  const [html, setHtml] = useState("");
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState("claude");
  const [pane, setPane] = useState("edit"); // phones: edit | preview
  const [device, setDevice] = useState("desktop");
  const [instruction, setInstruction] = useState("");
  const [history, setHistory] = useState([]);

  // load the published content once
  useEffect(() => {
    if (loaded.data && !draft) {
      setDraft(loaded.data.content);
      setHtml(loaded.data.html);
    }
  }, [loaded.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // form edits: refresh the preview after a short pause
  const timer = useRef(null);
  function change(next) {
    setDraft(next);
    setDirty(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      preview.mutate(
        { jobId: job.job_id, content: next },
        { onSuccess: (r) => setHtml(r.html), onError: () => {} }, // e.g. every menu item removed: keep the last good preview
      );
    }, 700);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  function askClaude(text = instruction) {
    if (text.trim().length < 3) return;
    aiEdit.mutate(
      { jobId: job.job_id, instruction: text.trim(), content: draft },
      {
        onSuccess: (r) => {
          setDraft(r.content);
          setHtml(r.html);
          setDirty(true);
          setHistory((h) => [{ request: text.trim(), summary: r.summary }, ...h]);
          setInstruction("");
          setPane("preview");
        },
        onError: (e) => toast.error(e.message),
      },
    );
  }

  function save() {
    publish.mutate(
      { jobId: job.job_id, content: draft },
      {
        onSuccess: (r) => {
          setDraft(r.content);
          setHtml(r.html);
          setDirty(false);
          toast.success("Published. The demo link shows your changes within a minute. Re-record the video to match.");
        },
        onError: (e) => toast.error(e.message),
      },
    );
  }

  function close() {
    if (dirty && !window.confirm("Discard your unsaved changes?")) return;
    onClose();
  }

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const busy = aiEdit.isPending || publish.isPending;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink-950" role="dialog" aria-modal="true" aria-label={`Edit demo for ${business.name}`}>
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-white">Edit demo · {business.name}</p>
          <p className="text-xs text-slate-500">{dirty ? "Unsaved changes" : "Everything saved"}</p>
        </div>
        <div className="flex rounded-lg border border-line p-0.5 lg:hidden">
          {["edit", "preview"].map((p) => (
            <button key={p} onClick={() => setPane(p)} className={`rounded-md px-3 py-1 text-sm capitalize ${pane === p ? "bg-accent/20 text-white" : "text-slate-400"}`}>
              {p}
            </button>
          ))}
        </div>
        <button className="btn-ghost px-3 py-1.5 text-sm" onClick={close}>
          Close
        </button>
        <button className="btn-primary px-4 py-1.5 text-sm" onClick={save} disabled={!dirty || busy || !draft}>
          {publish.isPending ? "Publishing…" : "Save & publish"}
        </button>
      </header>

      {loaded.isLoading || !draft ? (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
          {loaded.error ? loaded.error.message : "Loading the demo…"}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {/* left: Claude + form */}
          <aside className={`${pane === "edit" ? "flex" : "hidden"} w-full flex-col border-line lg:flex lg:w-[440px] lg:border-r`}>
            <div className="flex gap-1 border-b border-line p-2" role="tablist">
              {[
                ["claude", "✨ Ask Claude"],
                ["form", "✏️ Edit fields"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium ${tab === id ? "bg-accent/15 text-white ring-1 ring-inset ring-accent/40" : "text-slate-400 hover:text-white"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {tab === "claude" ? (
                <ClaudePanel
                  instruction={instruction}
                  setInstruction={setInstruction}
                  onAsk={askClaude}
                  pending={aiEdit.isPending}
                  history={history}
                />
              ) : (
                <ContentForm draft={draft} onChange={change} />
              )}
            </div>
          </aside>

          {/* right: live preview */}
          <section className={`${pane === "preview" ? "flex" : "hidden"} min-w-0 flex-1 flex-col bg-ink-900/60 lg:flex`}>
            <div className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-slate-400">
              <span>
                Preview {preview.isPending && "· updating…"} {aiEdit.isPending && "· Claude is editing…"}
              </span>
              <div className="hidden gap-1 sm:flex">
                {["desktop", "phone"].map((d) => (
                  <button key={d} onClick={() => setDevice(d)} className={`rounded-md px-2 py-1 capitalize ${device === d ? "bg-white/10 text-white" : "hover:text-white"}`}>
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-4 pb-4">
              <iframe
                title="Demo preview"
                srcDoc={html}
                sandbox="allow-scripts"
                className={`mx-auto h-full min-h-[480px] rounded-xl bg-white shadow-2xl ${device === "phone" ? "w-[390px]" : "w-full"}`}
              />
            </div>
          </section>
        </div>
      )}
    </div>,
    document.body,
  );
}

function ClaudePanel({ instruction, setInstruction, onAsk, pending, history }) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label htmlFor="claude-request" className="label">
          Tell Claude what to change
        </label>
        <textarea
          id="claude-request"
          className="input min-h-[110px] w-full"
          placeholder="e.g. Make it navy blue, add a catering tab, and change the button to “Order for pickup”"
          value={instruction}
          maxLength={2000}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onAsk();
          }}
          disabled={pending}
        />
        <button className="btn-primary w-full py-2.5" onClick={() => onAsk()} disabled={pending || instruction.trim().length < 3}>
          {pending ? (
            <span className="inline-flex items-center gap-2">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
              Claude is editing… (10–30s)
            </span>
          ) : (
            "✨ Apply with Claude"
          )}
        </button>
        <p className="text-[11px] text-slate-500">Changes show in the preview first. Nothing goes live until you click Save &amp; publish.</p>
      </div>

      {!history.length && (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">Try:</p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button key={ex} className="rounded-full border border-line px-3 py-1 text-xs text-slate-300 hover:border-accent/50 hover:text-white" onClick={() => setInstruction(ex)} disabled={pending}>
                {ex}
              </button>
            ))}
          </div>
        </div>
      )}

      {history.length > 0 && (
        <ol className="space-y-2">
          {history.map((h, i) => (
            <li key={i} className="rounded-xl border border-line bg-ink-900/60 p-3 text-sm">
              <p className="text-slate-400">“{h.request}”</p>
              <p className="mt-1 text-slate-200">{h.summary}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Field({ label, value, onChange, multiline = false, maxLength = 200 }) {
  const Tag = multiline ? "textarea" : "input";
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-400">{label}</span>
      <Tag className={`input w-full ${multiline ? "min-h-[72px]" : ""}`} value={value ?? ""} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function ContentForm({ draft, onChange }) {
  const set = (key, value) => onChange({ ...draft, [key]: value });
  const setCategory = (i, cat) => set("categories", draft.categories.map((c, j) => (j === i ? cat : c)));
  const features = draft.features ?? [];

  function toggleFeature(id) {
    let next = features.includes(id) ? features.filter((f) => f !== id) : [...features, id];
    if (!next.includes("booking") && !next.includes("ordering")) next = [...next, id === "booking" ? "ordering" : "booking"];
    set("features", next);
  }

  return (
    <div className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="label mb-2">Style</legend>
        <div className="flex items-end gap-3">
          <label className="space-y-1">
            <span className="block text-xs font-medium text-slate-400">Brand colour</span>
            <input type="color" className="h-10 w-14 cursor-pointer rounded-lg border border-line bg-transparent" value={draft.accent} onChange={(e) => set("accent", e.target.value)} />
          </label>
          <label className="flex-1 space-y-1">
            <span className="block text-xs font-medium text-slate-400">Font</span>
            <select className="input w-full" value={draft.font} onChange={(e) => set("font", e.target.value)}>
              {FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          {FEATURES.map((f) => (
            <label key={f.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${features.includes(f.id) ? "border-accent/50 bg-accent/10 text-white" : "border-line text-slate-400"}`}>
              <input type="checkbox" className="accent-violet-500" checked={features.includes(f.id)} onChange={() => toggleFeature(f.id)} />
              {f.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="label mb-2">Text</legend>
        <Field label="Small line above the headline" value={draft.tagline} onChange={(v) => set("tagline", v)} maxLength={60} />
        <Field label="Headline" value={draft.headline} onChange={(v) => set("headline", v)} maxLength={90} />
        <Field label="Sub-headline" value={draft.subheadline} onChange={(v) => set("subheadline", v)} multiline maxLength={220} />
        <Field label="Main button" value={draft.cta_label} onChange={(v) => set("cta_label", v)} maxLength={28} />
        <Field label="About section" value={draft.about} onChange={(v) => set("about", v)} multiline maxLength={500} />
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="label mb-2">Menu / services</legend>
        <Field label="Section title" value={draft.section_title} onChange={(v) => set("section_title", v)} maxLength={40} />
        {draft.categories.map((cat, i) => (
          <div key={i} className="space-y-2 rounded-xl border border-line p-3">
            <div className="flex items-center gap-2">
              <input className="input flex-1 font-medium" value={cat.name} maxLength={30} aria-label="Tab name" onChange={(e) => setCategory(i, { ...cat, name: e.target.value })} />
              {draft.categories.length > 1 && (
                <button className="text-xs text-rose-300 hover:underline" onClick={() => set("categories", draft.categories.filter((_, j) => j !== i))}>
                  Remove tab
                </button>
              )}
            </div>
            {cat.items.map((it, k) => {
              const setItem = (patch) => setCategory(i, { ...cat, items: cat.items.map((x, m) => (m === k ? { ...x, ...patch } : x)) });
              return (
                <div key={k} className="space-y-1.5 rounded-lg bg-ink-900/60 p-2">
                  <div className="flex gap-2">
                    <input className="input min-w-0 flex-1" placeholder="Name" value={it.name} maxLength={60} onChange={(e) => setItem({ name: e.target.value })} />
                    <input className="input w-24" placeholder="Price" value={it.price} maxLength={24} onChange={(e) => setItem({ price: e.target.value })} />
                    {cat.items.length > 1 && (
                      <button className="px-1 text-slate-500 hover:text-rose-300" aria-label="Remove item" onClick={() => setCategory(i, { ...cat, items: cat.items.filter((_, m) => m !== k) })}>
                        ×
                      </button>
                    )}
                  </div>
                  <input className="input w-full text-sm" placeholder="Short description" value={it.description} maxLength={140} onChange={(e) => setItem({ description: e.target.value })} />
                </div>
              );
            })}
            {cat.items.length < 6 && (
              <button className="text-xs text-accent-2 hover:underline" onClick={() => setCategory(i, { ...cat, items: [...cat.items, { name: "New item", description: "", price: "" }] })}>
                + Add item
              </button>
            )}
          </div>
        ))}
        {draft.categories.length < 4 && (
          <button className="btn-ghost w-full py-2 text-sm" onClick={() => set("categories", [...draft.categories, { name: "New tab", items: [{ name: "New item", description: "", price: "" }] }])}>
            + Add tab
          </button>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="label mb-2">AI assistant sample</legend>
        <Field label="Customer question" value={draft.chat_question} onChange={(v) => set("chat_question", v)} maxLength={90} />
        <Field label="Assistant's answer" value={draft.chat_answer} onChange={(v) => set("chat_answer", v)} multiline maxLength={300} />
      </fieldset>

      {!features.includes("ordering") && (
        <fieldset className="space-y-2">
          <legend className="label mb-2">Booking form choices</legend>
          <Field
            label="One per line"
            multiline
            maxLength={260}
            value={(draft.service_options ?? []).join("\n")}
            onChange={(v) => set("service_options", v.split("\n").slice(0, 6))}
          />
        </fieldset>
      )}
    </div>
  );
}
