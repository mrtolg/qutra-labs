import { create } from "zustand";

/* Which finding the retest panel is open for, shared by the finding's
   Retest button and the host that loads the panel. Kept apart from the
   panel so the button loads none of the panel's code. */

interface RetestLaunchState {
  findingId: string | null;
  openRetest(findingId: string): void;
  closeRetest(): void;
}

export const useRetestLaunch = create<RetestLaunchState>((set) => ({
  findingId: null,
  openRetest: (findingId) => set({ findingId }),
  closeRetest: () => set({ findingId: null }),
}));

export const openRetest = (findingId: string) => useRetestLaunch.getState().openRetest(findingId);
