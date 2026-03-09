import { useEffect } from 'react';
import { observer } from 'mobx-react-lite';

import { useAppViewModel } from '../viewmodel/useAppViewModel';
import { initializeMap } from '../services/mapService';
import { startRealtimeStream } from '../services/realtimeService';

const MAP_CONTAINER_ID = 'mapContainerForWebGlTextAnimationDemo';

export const AppView = observer(() => {
  const appViewModel = useAppViewModel();

  useEffect(() => {
    appViewModel.setMapContainerId(MAP_CONTAINER_ID);
  }, [appViewModel]);

  useEffect(() => {
    if (appViewModel.mapContainerId) {
      initializeMap(appViewModel.mapContainerId);
    }
  }, [appViewModel.mapContainerId]);

  useEffect(() => {
    if (!appViewModel.isRealtimeConnected) {
      return () => undefined;
    }

    const stopStream = startRealtimeStream('/realtime');
    return () => stopStream();
  }, [appViewModel.isRealtimeConnected]);

  const handleRealtimeClick = () => {
    appViewModel.setRealtimeConnected(!appViewModel.isRealtimeConnected);
  };

  return (
    <div className="app">
      <header className="app__header">
        <div className="app__title">
          OpenLayers WebGL Marker Animation
        </div>
        <button
          className="app__button"
          type="button"
          onClick={handleRealtimeClick}
        >
          {appViewModel.isRealtimeConnected
            ? 'Disconnect SSE marker stream'
            : 'Connect SSE marker stream'}
        </button>
      </header>
      <div className="app__map" id={MAP_CONTAINER_ID} />
    </div>
  );
});
