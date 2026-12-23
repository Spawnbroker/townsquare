import { afterEach, describe, expect, it, vi } from "vitest";
import {
  commands,
  FakeWebSocket,
  lastSocket,
  opened,
  useFakeWebSocket,
} from "./fakeWebSocket";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useFakeWebSocket", () => {
  it("replaces the global WebSocket and forgets earlier sockets", () => {
    useFakeWebSocket();
    new WebSocket("ws://example.test/first");
    useFakeWebSocket();
    const socket = new WebSocket("ws://example.test/second");
    expect(socket).toBeInstanceOf(FakeWebSocket);
    expect(socket.protocols).toEqual([]);
    expect(opened).toEqual([socket]);
    expect(lastSocket().url).toBe("ws://example.test/second");
  });
});

describe("FakeWebSocket", () => {
  const connect = () => {
    useFakeWebSocket();
    const socket = new WebSocket("ws://example.test/");
    socket.onopen = vi.fn();
    socket.onclose = vi.fn();
    return socket;
  };

  it("records the subprotocols it was opened with", () => {
    useFakeWebSocket();
    const socket = new WebSocket("ws://example.test/", ["townsquare", "key"]);
    expect(socket.protocols).toEqual(["townsquare", "key"]);
  });

  it("opens when the test says so", () => {
    const socket = connect();
    expect(socket.readyState).toBe(0);
    socket.open();
    expect(socket.readyState).toBe(1);
    expect(socket.onopen).toHaveBeenCalled();
  });

  it("records what is sent", () => {
    const socket = connect();
    socket.send(JSON.stringify(["ping", [1, "latency"]]));
    socket.send(JSON.stringify(["vote", [0, true]]));
    expect(socket.sent).toEqual([
      ["ping", [1, "latency"]],
      ["vote", [0, true]],
    ]);
    expect(commands(socket)).toEqual(["ping", "vote"]);
  });

  it("delivers messages to message listeners, from the host unless said otherwise", () => {
    const socket = connect();
    const listener = vi.fn();
    socket.addEventListener("message", listener);
    socket.addEventListener("error", () => {
      throw new Error("not a message listener");
    });
    socket.receive("marked", 2);
    socket.receive("vote", [1, true], "player1");
    socket.receiveRaw("not json");
    expect(listener.mock.calls).toEqual([
      [{ data: '["marked",2,"host"]' }],
      [{ data: '["vote",[1,true],"player1"]' }],
      [{ data: "not json" }],
    ]);
  });

  it("records how it was closed", () => {
    const socket = connect();
    socket.close(1000);
    expect(socket.closedWith).toBe(1000);
  });

  it("closes from the server's side when the test says so", () => {
    const socket = connect();
    socket.serverClose(1006);
    socket.serverClose(1000, "Session ended");
    expect(socket.readyState).toBe(3);
    expect(socket.onclose.mock.calls).toEqual([
      [{ code: 1006, reason: "" }],
      [{ code: 1000, reason: "Session ended" }],
    ]);
  });
});
