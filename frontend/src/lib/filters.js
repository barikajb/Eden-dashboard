export const EMPTY_FILTERS = {
  batchId: "",
  zip: "",
  industry: "",
  hasPhone: false,
  noWebsite: false,
  noChatbot: false,
  noOrdering: false,
  noSsl: false,
  notMobile: false,
  minReviews: "",
  maxReviews: "",
  callStatus: "",
  emailStatus: "",
};

/** UI filter state -> GET /api/businesses query params */
export function toParams(f) {
  return {
    batch_id: f.batchId || undefined,
    zip_code: f.zip || undefined,
    industry: f.industry || undefined,
    has_phone: f.hasPhone ? true : undefined,
    has_website: f.noWebsite ? false : undefined,
    has_ai_chatbot: f.noChatbot ? false : undefined,
    has_online_ordering: f.noOrdering ? false : undefined,
    has_ssl: f.noSsl ? false : undefined,
    is_mobile_friendly: f.notMobile ? false : undefined,
    min_reviews: f.minReviews === "" ? undefined : f.minReviews,
    max_reviews: f.maxReviews === "" ? undefined : f.maxReviews,
    call_status: f.callStatus || undefined,
    email_status: f.emailStatus || undefined,
  };
}
