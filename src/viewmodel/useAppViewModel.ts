import { useMemo } from 'react';

import { AppViewModel } from './AppViewModel';

let sharedViewModel: AppViewModel | null = null;

export function useAppViewModel() {
  return useMemo(() => {
    if (!sharedViewModel) {
      sharedViewModel = new AppViewModel();
    }
    return sharedViewModel;
  }, []);
}
