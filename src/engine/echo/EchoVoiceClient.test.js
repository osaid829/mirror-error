import { describe, expect, it, vi } from "vitest";
import { EchoVoiceClient } from "./EchoVoiceClient.js";
import { ECHO_TOOL_DEFINITIONS } from "./EchoAdapter";

describe("ECHO Live tool binding", () => {
  it("disconnects the session and stops microphone capture", () => {
    const client = new EchoVoiceClient("", { invoke: vi.fn() });
    const stop = vi.fn();
    const close = vi.fn();
    client.onClose = vi.fn();
    client.mediaStream = { getAudioTracks: () => [{ stop }] };
    client.webSocket = { close };
    client.disconnect();
    expect(stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(client.mediaStream).toBeNull();
    expect(client.webSocket).toBeNull();
    expect(client.onClose).toHaveBeenCalledOnce();
  });
  it("sends exactly the adapter's exported definitions to the provider", () => {
    const client = new EchoVoiceClient("", { invoke: vi.fn() });
    expect(client.getFunctionDefinitions().map(tool => tool.name)).toEqual(ECHO_TOOL_DEFINITIONS.map(tool => tool.name));
    expect(new Set(client.getFunctionDefinitions().map(tool => tool.name)).size).toBe(ECHO_TOOL_DEFINITIONS.length);
  });

  it("dispatches only registered calls through the adapter and returns per-call errors", async () => {
    const invoke = vi.fn((name, args) => ({ success: true, name, args }));
    const client = new EchoVoiceClient("", { invoke });
    globalThis.WebSocket = class { static OPEN = 1; };
    const sent = [];
    client.webSocket = { readyState: WebSocket.OPEN, send: value => sent.push(JSON.parse(value)) };
    await client.handleToolCall({ functionCalls: [
      { id: "call-1", name: "get_world_state", args: {} },
      { id: "call-2", name: "arbitrary_code", args: { source: "throw" } },
    ] });
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledWith("get_world_state", {});
    expect(sent[0].toolResponse.functionResponses).toHaveLength(2);
    expect(sent[0].toolResponse.functionResponses[1].response).toEqual({ error: "unknown function" });
  });

  it("rejects unapproved provider mutations and releases resources on a failed socket", async () => {
    class MockSocket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
    }
    vi.stubGlobal("WebSocket", MockSocket);
    const invoke = vi.fn();
    const client = new EchoVoiceClient("", { invoke });
    client.authorizeTool = () => "visitor_turn_required";
    const results = [];
    client.onToolResult = (name, response) => results.push({ name, ...response });
    client.setToken("ephemeral-test-token");
    client.connect();
    const socket = client.webSocket;
    try {
      await socket.onmessage({ data: JSON.stringify({ toolCall: { functionCalls: [{ id: "a", name: "set_parameter", args: {} }] } }) });
      expect(invoke).not.toHaveBeenCalled();
      // The rejection is an application decision with a machine-readable
      // reason, not ECHO choosing to ask for permission.
      expect(results).toEqual([{
        name: "set_parameter",
        error: "Action was not authorized for the current visitor turn and scene.",
        reason: "visitor_turn_required",
      }]);
      const stop = vi.fn();
      client.mediaStream = { getAudioTracks: () => [{ stop }] };
      socket.onerror();
      expect(stop).toHaveBeenCalledOnce();
      expect(client.webSocket).toBeNull();
      await socket.onmessage({ data: JSON.stringify({ toolCall: { functionCalls: [{ id: "stale", name: "get_world_state" }] } }) });
      expect(invoke).not.toHaveBeenCalled();
    } finally {
      client.disconnect();
      vi.unstubAllGlobals();
    }
  });

  it("closes the WebSocket at the fixed session boundary and forgets the one-use token after connect", async () => {
    vi.useFakeTimers();
    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
      constructor(url) { this.url = url; }
    }
    globalThis.WebSocket = MockWebSocket;
    const client = new EchoVoiceClient("", { invoke: vi.fn() });
    client.onClose = vi.fn();
    client.setToken("ephemeral-test-token");
    client.connect();
    const socket = client.webSocket;
    socket.onopen();
    await socket.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
    expect(client.connected).toBe(true);
    expect(client.token).toBeNull();
    await vi.advanceTimersByTimeAsync(client.sessionLimitMs);
    expect(socket.close).toHaveBeenCalledOnce();
    expect(client.connected).toBe(false);
    expect(client.onClose).toHaveBeenCalledWith({ reason: "session_limit", code: null });
    vi.useRealTimers();
  });

  it("reports provider closure with its close code and ignores callbacks from an older socket", async () => {
    const sockets = [];
    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
      constructor(url) { this.url = url; sockets.push(this); }
    }
    vi.stubGlobal("WebSocket", MockWebSocket);
    const client = new EchoVoiceClient("", { invoke: vi.fn() });
    client.onClose = vi.fn();
    try {
      client.setToken("first-ephemeral-token");
      client.connect();
      const first = sockets[0];
      first.onopen();
      await first.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
      first.onclose({ code: 1006, reason: "network lost" });
      expect(client.onClose).toHaveBeenLastCalledWith({ reason: "provider_closed", code: 1006 });
      expect(client.connected).toBe(false);

      client.setToken("second-ephemeral-token");
      client.connect();
      const second = sockets[1];
      second.onopen();
      await second.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
      const closeCount = client.onClose.mock.calls.length;
      first.onclose({ code: 1006, reason: "late close" });
      first.onerror();
      expect(client.webSocket).toBe(second);
      expect(client.ready).toBe(true);
      expect(client.connected).toBe(true);
      expect(client.onClose).toHaveBeenCalledTimes(closeCount);
    } finally {
      client.disconnect();
      vi.unstubAllGlobals();
    }
  });

  it("marks live visitor audio as the authorized turn before transcription arrives", async () => {
    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
    }
    vi.stubGlobal("WebSocket", MockWebSocket);
    const client = new EchoVoiceClient("", { invoke: vi.fn() });
    client.setToken("ephemeral-test-token");
    client.connect();
    const socket = client.webSocket;
    socket.onopen();
    await socket.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
    try {
      expect(client.visitorInputActive).toBe(false);
      expect(client.sendAudio("AAAA")).toBe(true);
      expect(client.visitorInputActive).toBe(true);
      await socket.onmessage({ data: JSON.stringify({ serverContent: { turnComplete: true } }) });
      expect(client.visitorInputActive).toBe(false);
      // A tool call can trail turnComplete; keep the visitor turn valid briefly.
      expect(client.visitorTurnRecent()).toBe(true);
      client.visitorTurnSettledAt = performance.now() - 6000;
      expect(client.visitorTurnRecent()).toBe(false);
      expect(client.sendVisitorText("Take me to MANIFEST.")).toBe(true);
      expect(client.visitorInputActive).toBe(true);
      expect(client.sendText("Host narration.")).toBe(true);
      expect(client.visitorInputActive).toBe(true);
    } finally {
      client.disconnect();
      vi.unstubAllGlobals();
    }
  });

  it("accepts visitor audio while ECHO is speaking and marks a fresh authorized turn", async () => {
    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
    }
    vi.stubGlobal("WebSocket", MockWebSocket);
    const client = new EchoVoiceClient("", { invoke: vi.fn() });
    client.setToken("ephemeral-test-token");
    client.connect();
    const socket = client.webSocket;
    socket.onopen();
    await socket.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
    const visitorInput = vi.fn();
    client.onVisitorInput = visitorInput;
    try {
      // ECHO is mid-response when the visitor starts speaking again.
      client.outputTurnOpen = true;
      expect(client.sendAudio("AAAA")).toBe(true);
      expect(client.visitorInputActive).toBe(true);
      expect(visitorInput).toHaveBeenCalledOnce();
    } finally {
      client.disconnect();
      vi.unstubAllGlobals();
    }
  });

  it("drops a tool call that arrives on a socket from before reconnection", async () => {
    const sockets = [];
    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
      constructor() { sockets.push(this); }
    }
    vi.stubGlobal("WebSocket", MockWebSocket);
    const invoke = vi.fn(async () => ({ success: true }));
    const client = new EchoVoiceClient("", { invoke });
    client.setToken("first-ephemeral-token");
    client.connect();
    const first = sockets[0];
    first.onopen();
    await first.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
    client.disconnect();
    client.setToken("second-ephemeral-token");
    client.connect();
    const second = sockets[1];
    second.onopen();
    await second.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
    try {
      await first.onmessage({ data: JSON.stringify({ toolCall: { functionCalls: [{ name: "select_gate", args: { gate_id: "G02" }, id: "stale" }] } }) });
      expect(invoke).not.toHaveBeenCalled();
      expect(second.send).not.toHaveBeenCalledWith(expect.stringContaining("toolResponse"));
    } finally {
      client.disconnect();
      vi.unstubAllGlobals();
    }
  });

  it("suppresses delayed narration after interruption until a new visitor input is sent", async () => {    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
    }
    vi.stubGlobal("WebSocket", MockWebSocket);
    const client = new EchoVoiceClient("", { invoke: vi.fn() });
    client.setToken("ephemeral-test-token");
    client.connect();
    const socket = client.webSocket;
    socket.onopen();
    await socket.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
    const receive = vi.fn();
    client.onReceiveResponse = receive;
    try {
      client.interruptAudio(false);
      await socket.onmessage({ data: JSON.stringify({ serverContent: { outputTranscription: { text: "old narration" } } }) });
      await socket.onmessage({ data: JSON.stringify({ serverContent: { turnComplete: true } }) });
      expect(receive).not.toHaveBeenCalled();
      expect(client.sendText("new visitor turn")).toBe(true);
      await socket.onmessage({ data: JSON.stringify({ serverContent: { outputTranscription: { text: "new narration" } } }) });
      expect(receive).toHaveBeenCalledWith(expect.objectContaining({ type: "OUTPUT_TRANSCRIPTION" }));
    } finally {
      client.disconnect();
      vi.unstubAllGlobals();
    }
  });
});
