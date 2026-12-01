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
      qc.setQueriesData({ queryKey: ["businesses"] }, (old) =>
        Array.isArray(old) ? old.map((b) => (b.place_id === updated.place_id ? updated : b)) : old,
      );
    },
  });
}
