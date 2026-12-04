/** What the access tokens carry. Signed in AuthService, read by JwtStrategy. */
export interface JwtPayload {
  /** The user's id. */
  sub: string;
  /** The user's email when the token was issued. */
  username: string;
  name: string;
  /**
   * The user's token version when the token was issued. A token whose version
   * no longer matches the user's is rejected. Missing in tokens issued before
   * versions existed, which counts as 0.
   */
  ver?: number;
  iat?: number;
  exp?: number;
}
