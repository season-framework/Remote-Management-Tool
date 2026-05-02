import type { SshManagerApi } from './app/ssh-api.types';

declare global {
  interface Window {
    sshManager?: SshManagerApi;
  }
}

export {};
