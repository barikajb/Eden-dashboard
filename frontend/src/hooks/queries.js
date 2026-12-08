import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client.js";

export function useBatches() {
  return useQuery({ queryKey: ["batches"], queryFn: api.listBatches });
}

export function useFacets() {
  return useQuery({ queryKey: ["facets"], queryFn: api.facets });
}

export function useBusinesses(params, { live = false } = {}) {
  return useQuery({
    queryKey: ["businesses", params],
    queryFn: () => api.listBusinesses(params),
    placeholderData: (prev) => prev,
    // keep refreshing while audits are still running for visible rows
    refetchInterval: (query) =>
      live || query.state.data?.some((b) => b.audit_status === "pending") ? 5000 : false,
  });
}

export function useBatchProgress(batchId) {
  return useQuery({
    queryKey: ["progress", batchId],
    queryFn: () => api.progress(batchId),
    enabled: Boolean(batchId),
    refetchInterval: (query) => (query.state.data?.done ? false : 2000),
  });
}

/** PATCH a business and update every cached business list in place (no refetch, rows don't jump). */
export function useUpdateBusiness() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ placeId, patch }) => api.updateBusiness(placeId, patch),
    onMutate: async ({ placeId, patch }) => {
      await qc.cancelQueries({ queryKey: ["businesses"] });
      const snapshots = qc.getQueriesData({ queryKey: ["businesses"] });
      qc.setQueriesData({ queryKey: ["businesses"] }, (old) =>
        Array.isArray(old) ? old.map((b) => (b.place_id === placeId ? { ...b, ...patch } : b)) : old,
      );
      return { snapshots };
    },
    onError: (_err, _vars, ctx) => {
      ctx?.snapshots.forEach(([key, data]) => qc.setQueryData(key, data));
    },
    onSuccess: (updated) => {
      // merge: the PATCH response has no open_deal_* fields
      qc.setQueriesData({ queryKey: ["businesses"] }, (old) =>
        Array.isArray(old) ? old.map((b) => (b.place_id === updated.place_id ? { ...b, ...updated } : b)) : old,
      );
    },
  });
}

// ---------------------------------------------------------------------------
// CRM
// ---------------------------------------------------------------------------
export function useUsers() {
  return useQuery({ queryKey: ["users"], queryFn: api.listUsers, staleTime: 60_000 });
}

export function useDeals(params = {}, { enabled = true } = {}) {
  return useQuery({ queryKey: ["deals", params], queryFn: () => api.listDeals(params), enabled });
}

export function useCallLogs(businessId) {
  return useQuery({
    queryKey: ["callLogs", businessId],
    queryFn: () => api.listCallLogs(businessId),
    enabled: Boolean(businessId),
  });
}

export function useBookings(businessId) {
  return useQuery({
    queryKey: ["bookings", businessId],
    queryFn: () => api.listBookings(businessId),
    enabled: Boolean(businessId),
  });
}

export function useCommissions() {
  return useQuery({ queryKey: ["commissions"], queryFn: api.commissions });
}

/** Put a saved deal into every cached deal list (and refresh what depends on it). */
function useDealCacheSync() {
  const qc = useQueryClient();
  return (deal) => {
    qc.setQueriesData({ queryKey: ["deals"] }, (old) =>
      Array.isArray(old) ? old.map((d) => (d.id === deal.id ? deal : d)) : old,
    );
    qc.invalidateQueries({ queryKey: ["deals"] });
    qc.invalidateQueries({ queryKey: ["commissions"] });
    qc.invalidateQueries({ queryKey: ["businesses"] });
  };
}

export function useCreateDeal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createDeal,
    onSuccess: (deal) => {
      qc.setQueriesData({ queryKey: ["businesses"] }, (old) =>
        Array.isArray(old)
          ? old.map((b) =>
              b.place_id === deal.business_id ? { ...b, open_deal_id: deal.id, open_deal_stage: deal.stage } : b,
            )
          : old,
      );
      qc.invalidateQueries({ queryKey: ["deals"] });
    },
  });
}

/** PATCH a deal; moves the card on the board immediately and rolls back on error. */
export function useUpdateDeal() {
  const qc = useQueryClient();
  const sync = useDealCacheSync();
  return useMutation({
    mutationFn: ({ id, patch }) => api.updateDeal(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ["deals"] });
      const snapshots = qc.getQueriesData({ queryKey: ["deals"] });
      qc.setQueriesData({ queryKey: ["deals"] }, (old) =>
        Array.isArray(old) ? old.map((d) => (d.id === id ? { ...d, ...patch } : d)) : old,
      );
      return { snapshots };
    },
    onError: (_err, _vars, ctx) => ctx?.snapshots.forEach(([key, data]) => qc.setQueryData(key, data)),
    onSuccess: sync,
  });
}

export function useCreateCallLog() {
  const qc = useQueryClient();
  const sync = useDealCacheSync();
  return useMutation({
    mutationFn: api.createCallLog,
    onSuccess: ({ log, deal }) => {
      qc.setQueryData(["callLogs", log.business_id], (old) => (Array.isArray(old) ? [log, ...old] : [log]));
      if (deal) sync(deal);
      else {
        qc.invalidateQueries({ queryKey: ["deals"] });
        qc.invalidateQueries({ queryKey: ["businesses"] });
      }
    },
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createUser,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }),
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }) => api.updateUser(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }),
  });
}

// ---------------------------------------------------------------------------
// email outreach
// ---------------------------------------------------------------------------
export function useGmailStatus() {
  return useQuery({ queryKey: ["gmailStatus"], queryFn: api.gmailStatus, staleTime: 5 * 60_000 });
}

export function useEmailTemplates() {
  return useQuery({ queryKey: ["emailTemplates"], queryFn: api.listEmailTemplates, staleTime: 10 * 60_000 });
}

export function useBusinessEmails(businessId) {
  return useQuery({
    queryKey: ["businessEmails", businessId],
    queryFn: () => api.businessEmails(businessId),
    enabled: Boolean(businessId),
  });
}

export function useSendEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.sendEmail,
    onSuccess: (log) => {
      qc.invalidateQueries({ queryKey: ["businessEmails", log.business_id] });
      qc.invalidateQueries({ queryKey: ["businesses"] });
    },
    // the connection may have expired: refresh the header pill
    onError: (err) => err.status === 409 && qc.invalidateQueries({ queryKey: ["gmailStatus"] }),
  });
}

export function useSyncReplies() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.syncReplies,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["businessEmails"] });
      qc.invalidateQueries({ queryKey: ["businesses"] });
    },
    onError: (err) => err.status === 409 && qc.invalidateQueries({ queryKey: ["gmailStatus"] }),
  });
}

// ---------------------------------------------------------------------------
// Google lookup + AI audit
// ---------------------------------------------------------------------------
/** Put a freshly saved business row into every cache that shows it. */
function useBusinessCacheSync() {
  const qc = useQueryClient();
  return (row) => {
    qc.setQueryData(["business", row.place_id], row);
    qc.setQueriesData({ queryKey: ["businesses"] }, (old) =>
      Array.isArray(old) ? old.map((b) => (b.place_id === row.place_id ? { ...b, ...row } : b)) : old,
    );
  };
}

export function useBusiness(placeId) {
  return useQuery({ queryKey: ["business", placeId], queryFn: () => api.getBusiness(placeId), enabled: Boolean(placeId) });
}

export function useQuickSearch() {
  return useMutation({ mutationFn: api.quickSearch });
}

export function useImportPlace() {
  const qc = useQueryClient();
  const sync = useBusinessCacheSync();
  return useMutation({
    mutationFn: api.importPlace,
    onSuccess: (row) => {
      sync(row);
      qc.invalidateQueries({ queryKey: ["businesses"] });
      qc.invalidateQueries({ queryKey: ["facets"] });
    },
  });
}

export function useAnalyzeBusiness() {
  const sync = useBusinessCacheSync();
  return useMutation({ mutationFn: api.analyzeBusiness, onSuccess: sync });
}

/** Bulk AI audit of a saved batch: polls every 3 s while a job is running. */
export function useAuditStatus(batchId) {
  return useQuery({
    queryKey: ["auditStatus", batchId],
    queryFn: () => api.auditStatus(batchId),
    enabled: Boolean(batchId),
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.status === "running" ? 3000 : false),
  });
}

const DEMO_ACTIVE = ["queued", "generating_site", "recording", "rendering"];
export const isDemoActive = (job) => Boolean(job && DEMO_ACTIVE.includes(job.status));

/** Latest demo video job for a business; polls while it's being made. */
export function useDemoJob(businessId) {
  return useQuery({
    queryKey: ["demoJob", businessId],
    queryFn: () => api.latestDemo(businessId),
    enabled: Boolean(businessId),
    staleTime: 0,
    refetchInterval: (query) => (isDemoActive(query.state.data) ? 4000 : false),
  });
}

export function useGenerateDemo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.generateDemo,
    onSuccess: (job, { business_id }) => qc.setQueryData(["demoJob", business_id], job),
    onError: (_e, { business_id }) => qc.invalidateQueries({ queryKey: ["demoJob", business_id] }),
  });
}

/** Editable content + rendered page of a finished demo (the editor loads it fresh each time). */
export function useDemoContent(jobId, { enabled = true } = {}) {
  return useQuery({
    queryKey: ["demoContent", jobId],
    queryFn: () => api.demoContent(jobId),
    enabled: Boolean(jobId) && enabled,
    staleTime: 0,
    gcTime: 0,
  });
}

export function usePreviewDemo() {
  return useMutation({ mutationFn: ({ jobId, content }) => api.previewDemo(jobId, content) });
}

export function useAiEditDemo() {
  return useMutation({ mutationFn: ({ jobId, instruction, content }) => api.aiEditDemo(jobId, { instruction, content }) });
}

export function usePublishDemo(businessId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ jobId, content }) => api.publishDemo(jobId, content),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["demoJob", businessId] }),
  });
}

export function useRerecordDemo(businessId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId) => api.rerecordDemo(jobId),
    onSuccess: (job) => qc.setQueryData(["demoJob", businessId], job),
    onError: () => qc.invalidateQueries({ queryKey: ["demoJob", businessId] }),
  });
}

export function useStartBulkAudit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, force }) => api.analyzeBulk(batchId, { force }),
    onSuccess: (_res, { batchId }) => qc.invalidateQueries({ queryKey: ["auditStatus", batchId] }),
  });
}
