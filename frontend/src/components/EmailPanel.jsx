import { useEffect, useState } from "react";
import {
  useAnalyzeBusiness,
  useBusiness,
  useBusinessEmails,
  useEmailTemplates,
  useGmailStatus,
  useSendEmail,
  useUpdateBusiness,
} from "../hooks/queries.js";
import { EMAIL_LOG_TONES, fillTemplate } from "../lib/email.js";
import { formatDate, timeAgo } from "../lib/format.js";
import { Pill } from "./ui/Pill.jsx";
import { useToast } from "./ui/Toast.jsx";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email tab of the lead drawer: contact email, template-based composer, send, and email history. */
export default function EmailPanel({ business }) {
  const placeId = business.place_id;
  const toast = useToast();
  const info = useBusinessEmails(placeId);
  const templates = useEmailTemplates();
  const gmail = useGmailStatus();
  const send = useSendEmail();
  const saveContact = useUpdateBusiness();
  const audit = useBusiness(placeId); // the AI audit fills {{ai_audit_summary}} / {{recommended_solutions}}
  const analyze = useAnalyzeBusiness();

  const [to, setTo] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState(true);

  const data = info.data;
  const savedEmail = data?.contact_email ?? "";
  // prefill the address once it loads (or when the saved one changes)
  useEffect(() => {
    setTo(savedEmail);
  }, [savedEmail]);

  const varsFor = (biz) => ({
    businessName: business.name,
    city: data?.city,
    demoLink: data?.demo_link,
    demoVideoLink: data?.demo_video_link,
    aiSummary: biz?.ai_audit_summary,
    solutions: biz?.recommended_solutions,
  });

  function pickTemplate(id, biz = audit.data) {
    setTemplateId(id);
    const t = (templates.data ?? []).find((x) => String(x.id) === String(id));
    if (!t) return;
    setSubject(fillTemplate(t.subject, varsFor(biz)));
    setBody(fillTemplate(t.body_html, varsFor(biz), { html: true }));
    setPreview(true);
  }

  function auditAndFill() {
    analyze.mutate(placeId, {
      onSuccess: (row) => {
        if (templateId) {
          pickTemplate(templateId, row); // refresh the draft with the new audit
          toast.success("AI audit done — email updated");
        } else toast.success("AI audit done — pick a template to auto-fill");
      },
      onError: (e) => toast.error(e.message),
    });
  }
  const notAudited = audit.data && !audit.data.ai_audit_summary;

  const toValid = EMAIL_RE.test(to.trim());
  const connected = gmail.data?.connected;
  const unsubscribed = Boolean(data?.unsubscribed_at);
  const canSend = connected && !unsubscribed && toValid && subject.trim() && body.trim() && !send.isPending;

  function saveAddress() {
    saveContact.mutate(
      { placeId, patch: { contact_email: to.trim() || null } },
      {
        onSuccess: () => {
          toast.success("Contact email saved");
          info.refetch();
        },
        onError: (e) => toast.error(e.message),
      },
    );
  }

  function submit(e) {
    e.preventDefault();
    if (!canSend) return;
    send.mutate(
      {
        business_id: placeId,
        template_id: templateId ? Number(templateId) : null,
        recipient_email: to.trim(),
        subject: subject.trim(),
        body_html: body,
      },
      {
        onSuccess: () => {
          toast.success(`Email sent to ${to.trim()}`);
          setTemplateId("");
          setSubject("");
          setBody("");
        },
        onError: (err) => toast.error(err.message),
      },
    );
  }

  if (info.isLoading) return <p className="text-sm text-slate-500">Loading…</p>;
  if (info.error) return <p className="text-sm text-rose-300">{info.error.message}</p>;


  return (
    <div className="space-y-5">
      {unsubscribed && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          This business unsubscribed on {formatDate(data.unsubscribed_at)}. Don't email them again.
        </div>
      )}
      {!connected && !unsubscribed && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-200">
          The Eden email isn't connected, so sending is off.{" "}
          {gmail.data?.configured ? "An admin can connect it in Settings → Email." : "Google sign-in isn't set up on the server yet."}
        </div>
      )}

      {notAudited && !unsubscribed && (
        <div className="flex flex-col gap-2 rounded-xl border border-accent/30 bg-accent/[0.07] p-3 text-sm sm:flex-row sm:items-center">
          <p className="flex-1 text-slate-200">
            {analyze.isPending ? "Reading their website… (10–30 s)" : "Not audited yet — run AI Audit to personalize this pitch."}
          </p>
          <button type="button" className="btn-primary shrink-0 px-3 py-1.5 text-xs" onClick={auditAndFill} disabled={analyze.isPending}>
            {analyze.isPending ? "Analyzing…" : "✨ Run AI Audit & Auto-Fill"}
          </button>
        </div>
      )}

      <form onSubmit={submit} className="card space-y-3 p-4">
        <label className="block space-y-1">
          <span className="label">Contact email</span>
          <div className="flex gap-2">
            <input
              className="input"
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={savedEmail ? "" : "No email found on their website — type one"}
              maxLength={320}
            />
            {to.trim() !== savedEmail && (to.trim() === "" || toValid) && (
              <button type="button" className="btn-ghost shrink-0 px-3 text-xs" onClick={saveAddress} disabled={saveContact.isPending}>
                Save
              </button>
            )}
          </div>
          {!savedEmail && <span className="block text-xs text-slate-500">Found emails appear here automatically after the website check.</span>}
        </label>

        <label className="block space-y-1">
          <span className="label">Template</span>
          <select className="input" value={templateId} onChange={(e) => pickTemplate(e.target.value)}>
            <option value="">Choose a pitch…</option>
            {(templates.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="label">Subject</span>
          <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} />
        </label>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="label">Message</span>
            <div className="flex rounded-lg border border-line p-0.5 text-xs">
              {[
                [true, "Preview"],
                [false, "Edit HTML"],
              ].map(([v, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setPreview(v)}
                  className={`rounded-md px-2 py-0.5 ${preview === v ? "bg-ink-700 text-white" : "text-slate-400 hover:text-white"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {preview && body ? (
            // sandboxed: no scripts, no same-origin access
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={`<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#222;padding:4px 8px">${body}<hr style="border:none;border-top:1px solid #ddd;margin:16px 0 8px"><p style="font-size:11px;color:#888">Eden.xi · mailing address · Unsubscribe link (added automatically)</p></div>`}
              className="h-72 w-full rounded-lg border border-line bg-white"
            />
          ) : (
            <textarea
              className="input min-h-[200px] resize-y font-mono text-xs"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Pick a template above, or write the email here (HTML)."
              maxLength={50000}
            />
          )}
          <p className="text-xs text-slate-500">Our mailing address and an unsubscribe link are added to the bottom automatically.</p>
        </div>

        <button type="submit" className="btn-primary w-full py-2.5" disabled={!canSend}>
          {send.isPending ? "Sending…" : "✉ Send via Eden Email"}
        </button>
      </form>

      <EmailHistory placeId={placeId} />
    </div>
  );
}

/** Emails sent to this business, newest first (also shown on the drawer's Activity tab). */
export function EmailHistory({ placeId }) {
  const info = useBusinessEmails(placeId);
  const history = info.data?.emails ?? [];
  return (
    <section className="space-y-2">
      <h3 className="label">Email history{history.length ? ` (${history.length})` : ""}</h3>
      {info.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {!info.isLoading && history.length === 0 && <p className="text-sm text-slate-500">No emails sent yet.</p>}
      <ol className="space-y-2">
        {history.map((m) => (
          <li key={m.id} className="rounded-xl border border-line bg-ink-900/60 p-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium text-white" title={m.subject}>{m.subject}</span>
              <Pill className={EMAIL_LOG_TONES[m.status] ?? EMAIL_LOG_TONES.sent}>{m.status}</Pill>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              <span title={new Date(m.sent_at).toLocaleString()}>{formatDate(m.sent_at)}</span>
              {" · to "}
              {m.recipient_email}
              {m.sent_by_name && ` · by ${m.sent_by_name}`}
              {m.replied_at && <span className="text-emerald-300"> · replied {timeAgo(m.replied_at)}</span>}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
