import { vi } from "vitest";

/**
 * Every FakeWebSocket opened since the last useFakeWebSocket(), oldest first.
 */
export const opened = [];

/**
 * Stands in for the browser's WebSocket. Tests play the server's part: they open the connection, deliver messages
 * and close it, and read what was sent.
 */
export class FakeWebSocket {
  constructor(url, protocols = []) {
    this.url = url;
    this.protocols = protocols;
    this.readyState = 0;
    this.sent = [];
    this.listeners = [];
    opened.push(this);
  }

  addEventListener(type, listener) {
    if (type === "message") this.listeners.push(listener);
  }

  send(data) {
    this.sent.push(JSON.parse(data));
  }

  close(code) {
    this.closedWith = code;
  }

  open() {
    this.readyState = 1;
    this.onopen();
  }

  /**
   * Deliver a message the way the server relays it, naming who sent it.
   * @param command
   * @param params
   * @param from the sender's player id, or "host"
   */
  receive(command, params, from = "host") {
    this.receiveRaw(JSON.stringify([command, params, from]));
  }

  receiveRaw(data) {
    this.listeners.forEach((listener) => listener({ data }));
  }

  serverClose(code, reason = "") {
    this.readyState = 3;
    this.onclose({ code, reason });
  }
}

/**
 * Replace the global WebSocket with FakeWebSocket and forget earlier sockets. Undo with vi.unstubAllGlobals().
 */
export const useFakeWebSocket = () => {
  opened.length = 0;
  vi.stubGlobal("WebSocket", FakeWebSocket);
};

export const lastSocket = () => opened[opened.length - 1];

export const commands = (socket) => socket.sent.map(([command]) => command);
