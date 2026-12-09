interface MarklendWebConfig {
  [key: string]: unknown;
  accessToken?: string;
  refreshToken?: string;
  rememberSession?: boolean;
  sessionStartedAt?: string;
  sessionExpiresAt?: string;
}

interface MarklendBrowserAPI {
  /** Persist a full config snapshot; omit auth-token fields to clear them. */
  saveConfig(config: MarklendWebConfig): Promise<MarklendWebConfig>;
}

interface Window {
  marklendAPI: MarklendBrowserAPI;
}
