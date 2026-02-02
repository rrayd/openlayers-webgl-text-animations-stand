import { useEffect } from 'react';
import { observer } from 'mobx-react-lite';

import { useAppViewModel } from '../viewmodel/useAppViewModel';
import { initializeMap } from '../services/mapService';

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

  return (
    <div className="app">
      <header className="app__header">
        OpenLayers WebGL Text Animation Test Stand
      </header>
      <div className="app__map" id={MAP_CONTAINER_ID} />
    </div>
  );
});
