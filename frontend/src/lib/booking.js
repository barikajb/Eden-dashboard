/**
 * Cal.com event embedded on the public /book page ("<username>/<event-slug>").
 * Override with VITE_CAL_LINK; set VITE_CAL_LINK=off to hide the scheduler.
 */
const DEFAULT_CAL_LINK = "eden-xi/eden.xi-walkthrough";
const raw = import.meta.env.VITE_CAL_LINK ?? DEFAULT_CAL_LINK;

export const CAL_LINK =
  raw === "off" ? "" : raw.replace(/^https?:\/\/(app\.)?cal\.com\//, "").replace(/^\/|\/$/g, "");
export const CAL_URL = CAL_LINK ? `https://cal.com/${CAL_LINK}` : "";
