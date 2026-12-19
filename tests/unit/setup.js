import { vi } from "vitest";

// Component specs use the app's real store. Its live session plugin would try to connect whenever a session ID is
// set, and there is no server in tests, so it is replaced with one that does nothing. The socket module's named
// exports stay real for tests/unit/store/socket.spec.js.
vi.mock("../../src/store/socket", async (importActual) => ({
  ...(await importActual()),
  default: () => {},
}));
