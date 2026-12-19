/**
 * Cookie names only. Middleware runs on the edge runtime, so anything it
 * imports must be free of Node built-ins and the database client — hence this
 * module holds no logic.
 */
export const SESSION_COOKIE = "router_session";
export const OAUTH_STATE_COOKIE = "router_oauth_state";
