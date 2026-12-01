import { callStatusLabel, pitchHooks, toE164 } from "./format.js";

const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value, { trusted = false } = {}) {
  let s = value === null || value === undefined ? "" : String(value);
  // Stop spreadsheet apps from executing text that came from the web as a formula.
  if (!trusted && FORMULA_START.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const COLUMNS = [
  ["Business Name", (b) => b.name],
  ["Phone", (b) => toE164(b.phone_number), { trusted: true }], // generated from digits only
  ["Phone (Display)", (b) => b.phone_number],
  ["Address", (b) => b.address],
  ["Zip Code", (b) => b.zip_code],
  ["Industry", (b) => b.industry],
  ["Website", (b) => b.website_url],
  ["Rating", (b) => b.rating],
  ["Reviews", (b) => b.review_count],
  ["Pitch Hooks", (b) => pitchHooks(b).map((h) => h.label).join("; ")],
  ["Chatbot Vendor", (b) => b.chatbot_vendor],
  ["Ordering Provider", (b) => b.ordering_provider],
  ["Call Status", (b) => callStatusLabel(b.call_status)],
  ["Notes", (b) => b.caller_notes],
];

export function businessesToCsv(rows) {
  const header = COLUMNS.map(([name]) => cell(name)).join(",");
  const lines = rows.map((b) => COLUMNS.map(([, get, opts]) => cell(get(b), opts)).join(","));
  return [header, ...lines].join("\r\n");
}

export function downloadCsv(rows, filename) {
  // BOM so Excel opens UTF-8 names (accents, emoji) correctly
  const blob = new Blob(["﻿" + businessesToCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
