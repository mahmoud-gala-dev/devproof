export type TourSdkErrorCode = 'NO_KEY' | 'FORBIDDEN' | 'NETWORK' | 'CONFIG' | 'UNKNOWN_TOUR';

/** Every failure the SDK reports carries a code, so a host can branch on it. */
export class TourSdkError extends Error {
  constructor(
    readonly code: TourSdkErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TourSdkError';
  }
}
