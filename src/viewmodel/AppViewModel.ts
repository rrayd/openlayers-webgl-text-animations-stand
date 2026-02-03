import { makeAutoObservable } from 'mobx';

export class AppViewModel {
  mapContainerId = '';
  isRealtimeConnected = false;

  constructor() {
    makeAutoObservable(this);
  }

  setMapContainerId(containerId: string) {
    this.mapContainerId = containerId;
  }

  setRealtimeConnected(isConnected: boolean) {
    this.isRealtimeConnected = isConnected;
  }
}
