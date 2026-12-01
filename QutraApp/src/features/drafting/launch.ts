import { create } from "zustand";

/* Which evidence the review panel drafts from, shared by the places that
   open it (the Evidence view, a tool run's result, a built-in check's
   result) and the host that loads the panel. Kept apart from the panel so
   opening it loads none of the panel's code. */

export interface DraftRequest {
  engagementId: string;
  evidenceIds: string[];
}

interface DraftLaunchState {
  request: DraftRequest | null;
  openDraft(request: DraftRequest): void;
  closeDraft(): void;
}

export const useDraftLaunch = create<DraftLaunchState>((set) => ({
  request: null,
  openDraft: (request) => set({ request }),
  closeDraft: () => set({ request: null }),
}));

export const openDraft = (request: DraftRequest) => useDraftLaunch.getState().openDraft(request);
