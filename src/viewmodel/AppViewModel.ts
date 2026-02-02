import { makeAutoObservable } from 'mobx';

export class AppViewModel {
  mapContainerId = '';

  constructor() {
    makeAutoObservable(this);
  }

  setMapContainerId(containerId: string) {
    this.mapContainerId = containerId;
  }
}
