import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isDemoActive, useBusiness, useDemoJob, useGenerateDemo, useRerecordDemo } from "../hooks/queries.js";
import { timeAgo } from "../lib/format.js";
import DemoEditor from "./DemoEditor.jsx";
import { useToast } from "./ui/Toast.jsx";

const FEATURES = [
  { id: "chatbot", label: "AI chat assistant" },
  { id: "booking", label: "Online booking" },
  { id: "ordering", label: "Online ordering" },
];

const STEPS = [
  { id: "queued", label: "Waiting for the video worker" },
  { id: "generating_site", label: "Writing the site + voice-over" },
  { id: "recording", label: "Recording the walkthrough" },
  { id: "rendering", label: "Rendering the MP4" },
];

/** Same defaults as the worker: restaurants get ordering, everyone else booking; both get the chatbot. */
function defaultFeatures(b) {
  const text = `${b?.industry_category ?? ""} ${b?.google_type ?? ""} ${b?.industry ?? ""}`.toLowerCase();
  const food = ["restaurant", "hospitality", "pizza", "cafe", "bakery", "food", "bar", "grill"].some((w) => text.includes(w));
  return food ? ["ordering", "chatbot"] : ["booking", "chatbot"];
}

/** Drawer section: make a personalized demo site + narrated walkthrough video to send this lead. */
export default function DemoVideo({ business }) {
  const placeId = business.place_id;
  const toast = useToast();
  const qc = useQueryClient();
  const biz = useBusiness(placeId);
  const job = useDemoJob(placeId);
  const generate = useGenerateDemo();
  const j = job.data;
  const active = isDemoActive(j);

  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const rerecord = useRerecordDemo(placeId);
  const [features, setFeatures] = useState(null); // null until the rep touches the checkboxes
  const chosen = features ?? defaultFeatures(biz.data ?? business);

  // when a job finishes, refresh what depends on it (email links) and tell the rep
  const prev = useRef(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = j ? `${j.job_id}:${j.status}` : null;
    if (!j || !before || !before.startsWith(`${j.job_id}:`) || isDemoActive(j) || before === prev.current) return;
    if (j.status === "completed") {
      qc.invalidateQueries({ queryKey: ["business", placeId] });
      qc.invalidateQueries({ queryKey: ["businessEmails", placeId] });
      toast.success(`Demo video ready for ${business.name}`);
    } else if (j.status === "failed") {
      toast.error(j.error || "The demo video failed");
    }
  }, [j?.job_id, j?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(id) {
    const next = chosen.includes(id) ? chosen.filter((f) => f !== id) : [...chosen, id];
    setFeatures(next);
  }

  function start() {
    generate.mutate(
      { business_id: placeId, highlights: chosen },
      {
        onSuccess: (res) => {
          setPicking(false);
          toast.success(res.already_running ? "A demo video is already being made" : "Demo video started — about 2–4 minutes");
        },
        onError: (e) => toast.error(e.message),
      },
    );
  }

  async function copy(url, what) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(`${what} copied`);
    } catch {
      window.prompt(`Copy the ${what.toLowerCase()}:`, url);
    }
  }

  const done = j?.status === "completed";
  const outdated = done && Boolean(j.edited_at); // edits published after this video was recorded

  function reRecord() {
    rerecord.mutate(j.job_id, {
      onSuccess: () => toast.success("Re-recording the video with your edits — about 2–3 minutes"),
      onError: (e) => toast.error(e.message),
    });
  }
  const showPicker = picking || (!active && !done);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="label">Demo site + video</h3>
        {done && !picking && (
          <button className="text-xs text-slate-400 underline-offset-2 hover:text-white hover:underline" onClick={() => setPicking(true)}>
            Make a new version · {timeAgo(j.finished_at)}
          </button>
        )}
      </div>

      {active ? (
        <Progress job={j} />
      ) : done && !picking ? (
        <div className="card space-y-3 p-3">
          <video
            className="aspect-video w-full rounded-lg bg-black"
            src={`${j.video_url}?v=${encodeURIComponent(j.finished_at ?? "")}`}
            poster={j.poster_url}
            controls
            playsInline
            preload="none"
          />
          {outdated && (
            <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              The demo site has edits the video doesn't show yet. Re-record to update it.
            </p>
          )}
          {j.editable && (
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-ghost py-2 text-sm" onClick={() => setEditing(true)}>
                ✏️ Edit demo
              </button>
              <button className={`${outdated ? "btn-primary" : "btn-ghost"} py-2 text-sm`} onClick={reRecord} disabled={rerecord.isPending}>
                {rerecord.isPending ? "Starting…" : "🎬 Re-record video"}
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary py-2 text-sm" onClick={() => copy(j.watch_url, "Video link")}>
              🔗 Copy video link
            </button>
            <button className="btn-ghost py-2 text-sm" onClick={() => copy(j.demo_url, "Demo site link")}>
              Copy demo site link
            </button>
            <a className="btn-ghost py-2 text-center text-sm" href={j.demo_url} target="_blank" rel="noreferrer">
              Open demo site ↗
            </a>
            <a className="btn-ghost py-2 text-center text-sm" href={j.watch_url} target="_blank" rel="noreferrer">
              Open video page ↗
            </a>
          </div>
          <p className="text-[11px] text-slate-500">
            Email templates fill <code>{"{{demo_link}}"}</code> with this demo site and <code>{"{{demo_video_link}}"}</code> with the video page.
          </p>
        </div>
      ) : null}

      {editing && done && <DemoEditor job={j} business={business} onClose={() => setEditing(false)} />}

      {showPicker && (
        <div className="card space-y-3 p-4">
          {j?.status === "failed" && !picking && (
            <p className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
              Last try failed: {j.error || "unknown error"}
            </p>
          )}
          <p className="text-sm text-slate-400">
            Builds a demo website for {business.name} and records a ~40-second walkthrough video (with background music) you can email them.
          </p>
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">Features to show</legend>
            {FEATURES.map((f) => (
              <label
                key={f.id}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition ${
                  chosen.includes(f.id) ? "border-accent/50 bg-accent/10 text-white" : "border-line text-slate-400 hover:text-white"
                }`}
              >
                <input type="checkbox" className="accent-violet-500" checked={chosen.includes(f.id)} onChange={() => toggle(f.id)} />
                {f.label}
              </label>
            ))}
          </fieldset>
          <div className="flex gap-2">
            <button className="btn-primary flex-1 py-2.5" onClick={start} disabled={generate.isPending || job.isLoading}>
              {generate.isPending ? "Starting…" : j?.status === "failed" && !picking ? "🎬 Try again" : "🎬 Make Demo Video"}
            </button>
            {picking && (
              <button className="btn-ghost px-4" onClick={() => setPicking(false)}>
                Cancel
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Progress({ job }) {
  const current = STEPS.findIndex((s) => s.id === job.status);
  return (
    <div className="card space-y-3 p-4" role="status">
      <ol className="space-y-2">
        {STEPS.map((s, i) => (
          <li key={s.id} className={`flex items-center gap-3 text-sm ${i > current ? "text-slate-500" : i === current ? "text-white" : "text-slate-400"}`}>
            {i < current ? (
              <span className="flex h-4 w-4 items-center justify-center text-emerald-400">✓</span>
            ) : i === current ? (
              <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-accent-2 border-t-transparent" />
            ) : (
              <span className="h-4 w-4 rounded-full border border-slate-600" />
            )}
            {s.label}
          </li>
        ))}
      </ol>
      <p className="text-xs text-slate-500">Usually 2–4 minutes. You can close this drawer; it keeps going.</p>
    </div>
  );
}
