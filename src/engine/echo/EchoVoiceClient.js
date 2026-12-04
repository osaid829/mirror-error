/**
 * ECHO Voice Client — Gemini Live API wrapper
 * Browser-native JavaScript for the isolated CP05-B laboratory.
 */

import { ECHO_TOOL_DEFINITIONS } from "./EchoAdapter";
import { ECHO_IDENTITY } from "./EchoIdentity.js";

const ResponseType = Object.freeze({
  TEXT: "TEXT",
  AUDIO: "AUDIO",
  SETUP_COMPLETE: "SETUP_COMPLETE",
  INTERRUPTED: "INTERRUPTED",
  TURN_COMPLETE: "TURN_COMPLETE",
  TOOL_CALL: "TOOL_CALL",
  ERROR: "ERROR",
  INPUT_TRANSCRIPTION: "INPUT_TRANSCRIPTION",
  OUTPUT_TRANSCRIPTION: "OUTPUT_TRANSCRIPTION",
  INTERACTION_STATUS: "INTERACTION_STATUS",
});

function parseResponseMessages(data) {
  const responses = [];
  const serverContent = data?.serverContent;
  const parts = serverContent?.modelTurn?.parts;

  if (Object.prototype.hasOwnProperty.call(data ?? {}, "setupComplete")) {
    responses.push({ type: ResponseType.SETUP_COMPLETE, data: "", endOfTurn: false });
  }
  for (const part of parts ?? []) {
    if (part.inlineData?.data) {
      responses.push({ type: ResponseType.AUDIO, data: part.inlineData.data, mimeType: part.inlineData.mimeType ?? "audio/pcm;rate=24000", endOfTurn: false });
    } else if (part.text && !part.thought) {
      responses.push({ type: ResponseType.TEXT, data: part.text, endOfTurn: false });
    }
  }
  if (serverContent?.interrupted) {
    responses.push({ type: ResponseType.INTERRUPTED, data: "", endOfTurn: false });
  }
  if (serverContent?.inputTranscription) {
    responses.push({ type: ResponseType.INPUT_TRANSCRIPTION, data: serverContent.inputTranscription, endOfTurn: false });
  }
  if (serverContent?.outputTranscription) {
    responses.push({ type: ResponseType.OUTPUT_TRANSCRIPTION, data: serverContent.outputTranscription, endOfTurn: false });
  }
  const interactionStatus = serverContent?.interactionStatus
    ?? serverContent?.interaction_status
    ?? data?.interactionStatus
    ?? data?.interaction_status;
  if (interactionStatus) {
    responses.push({ type: ResponseType.INTERACTION_STATUS, data: interactionStatus, endOfTurn: false });
  }
  if (data?.toolCall) {
    responses.push({ type: ResponseType.TOOL_CALL, data: data.toolCall, endOfTurn: false });
  }
  if (serverContent?.turnComplete) {
    responses.push({ type: ResponseType.TURN_COMPLETE, data: "", endOfTurn: true });
  }
  return responses;
}

class FunctionCallDefinition {
  constructor(name, description, parameters, requiredParameters, behavior = null) {
    this.name = name;
    this.description = description;
    this.parameters = parameters;
    this.requiredParameters = requiredParameters;
    this.behavior = behavior;
  }

  getDefinition() {
    const definition = {
      name: this.name,
      description: this.description,
      parameters: { required: this.requiredParameters, ...this.parameters },
    };
    if (this.behavior) definition.behavior = this.behavior;
    return definition;
  }

  async runFunction(parameters) {
    return await this.functionToCall(parameters);
  }
}

export class EchoVoiceClient {
  constructor(token, adapter, model = "gemini-3.8-live") {
    this.token = token;
    this.adapter = adapter;
    this.model = model;
    this.modelUri = `models/${this.model}`;
    this.responseModalities = ["AUDIO"];
    this.systemInstructions = ECHO_IDENTITY;
    this.voiceName = "Despina";
    this.enableFunctionCalls = true;
    this.inputAudioTranscription = true;
    this.outputAudioTranscription = true;
    this.functions = [];
    this.functionsMap = Object.create(null);
    this.webSocket = null;
    this.connected = false;
    this.playbackContext = null;
    this.captureContext = null;
    this.audioPlayer = null;
    this.captureWorklet = null;
    this.captureSource = null;
    this.mediaStream = null;
    this.captureTrackCount = 0;
    this.captureSampleRate = null;
    this.playbackSampleRate = null;
    this.audioChunkCount = 0;
    this.audioByteCount = 0;
    this.firstAudioAt = null;
    this.lastAudioAt = null;
    this.lastTurnLatencyMs = null;
    this.toolCallCount = 0;
    this.lastCloseCode = null;
    this.outputInterrupted = false;
    this.outputTurnOpen = false;
    this.sessionTimer = null;
    this.sessionLimitMs = 10 * 60 * 1000;
    this.connectionGeneration = 0;
    this.onVoiceState = () => {};
    this.onVoiceLevel = () => {};
    this.onVisitorInput = () => {};
    this.authorizeTool = () => true;
    // True while the current provider turn was started by visitor audio or
    // visitor text. Authorization uses this instead of waiting for the
    // separately-timed input transcription packet.
    this.visitorInputActive = false;
    // Timestamp of the last completed visitor turn. A provider can deliver a
    // tool call a moment after turnComplete; that call still belongs to the
    // visitor's instruction. The window is short and resets on any new input.
    this.visitorTurnSettledAt = null;
    this.onToolsSettled = () => {};
    this.ready = false;
    this.onMicrophoneChange = () => {};
    this.onMicrophoneLevel = () => {};

    this.registerNavigationTools();
    this.onReceiveResponse = () => {};
    this.onOpen = () => {};
    this.onClose = () => {};
    this.onError = () => {};
  }

  setToken(token) {
    this.token = token;
    this.serviceUrl = token
      ? `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${token}`
      : null;
  }

  registerNavigationTools() {
    for (const definition of this.adapter.getToolDefinitions?.() ?? ECHO_TOOL_DEFINITIONS) {
      const tool = new FunctionCallDefinition(
        definition.name,
        definition.description,
        definition.parameters,
        definition.parameters.required ?? [],
      );
      tool.functionToCall = parameters => this.adapter.invoke(definition.name, parameters);
      this.addFunction(tool);
    }
  }

  addFunction(tool) {
    this.functions.push(tool);
    this.functionsMap[tool.name] = tool;
  }

  getFunctionDefinitions() {
    return this.functions.map(tool => tool.getDefinition());
  }

  connect() {
    // One live socket per client. A second call must not orphan the first.
    if (this.webSocket) return;
    if (!this.serviceUrl) {
      this.onError("No token set");
      return;
    }
    const generation = ++this.connectionGeneration;
    const socket = new WebSocket(this.serviceUrl);
    this.webSocket = socket;
    this.setupTimer = setTimeout(() => {
      if (!this.ready && generation === this.connectionGeneration) {
        this.disconnect(true, "setup_timeout");
        this.onError("Live setup timed out");
      }
    }, 10000);
    socket.onopen = () => {
      if (generation !== this.connectionGeneration) return;
      this.connected = true;
      this.sendSetup();
      this.token = null;
      this.serviceUrl = null;
      this.sessionTimer = setTimeout(() => this.disconnect(true, "session_limit"), this.sessionLimitMs);
      this.outputInterrupted = false;
    };
    socket.onclose = event => {
      if (generation !== this.connectionGeneration) return;
      const setupIncomplete = !this.ready;
      this.connected = false;
      this.webSocket = null;
      clearTimeout(this.sessionTimer);
      this.sessionTimer = null;
      this.token = null;
      this.serviceUrl = null;
      this.lastCloseCode = event.code;
      this.disconnect(true, "provider_closed", event.code);
      if (setupIncomplete) this.onError(`Live setup closed (${event.code})`);
    };
    socket.onerror = () => {
      if (generation !== this.connectionGeneration) return;
      this.disconnect(true, "transport_error");
      this.onError("Live connection error");
    };
    socket.onmessage = async event => {
      if (generation !== this.connectionGeneration) return;
      let json = event.data;
      if (event.data instanceof Blob) json = await event.data.text();
      if (event.data instanceof ArrayBuffer) json = new TextDecoder().decode(event.data);
      if (generation !== this.connectionGeneration) return;
      try {
        const message = JSON.parse(json);
        if (message.error) {
          this.disconnect(true, "provider_rejected");
          this.onError("Live service rejected the session");
          return;
        }
        for (const response of parseResponseMessages(message)) {
          if (generation !== this.connectionGeneration) return;
          if (response.type === ResponseType.TURN_COMPLETE) {
            const visitorTurn = this.visitorInputActive;
            this.visitorInputActive = false;
            this.visitorTurnSettledAt = visitorTurn ? performance.now() : null;
          }
          if (response.type === ResponseType.INTERRUPTED) {
            this.visitorInputActive = false;
            this.visitorTurnSettledAt = null;
          }
          const generatedOutput = [ResponseType.AUDIO, ResponseType.TEXT, ResponseType.OUTPUT_TRANSCRIPTION].includes(response.type);
          if (generatedOutput && (this.outputInterrupted || !this.outputTurnOpen)) continue;
          if (response.type === ResponseType.TURN_COMPLETE && (!this.outputTurnOpen || this.outputInterrupted)) continue;
          if (response.type === ResponseType.TURN_COMPLETE) this.outputTurnOpen = false;
          if (response.type === ResponseType.INTERRUPTED) {
            this.outputInterrupted = true;
            this.outputTurnOpen = false;
          }
          if (response.type === ResponseType.INPUT_TRANSCRIPTION) {
            this.visitorInputActive = true;
            this.visitorTurnSettledAt = null;
            this.outputInterrupted = false;
            this.outputTurnOpen = true;
          }
          if (response.type === ResponseType.SETUP_COMPLETE && !this.ready) {
            clearTimeout(this.setupTimer);
            this.ready = true;
            this.onOpen();
          }
          if (response.type === ResponseType.AUDIO) this.recordAudioResponse(response);
          this.onReceiveResponse(response);
          if (response.type === ResponseType.TOOL_CALL) {
            this.toolCallCount++;
            await this.handleToolCall(response.data);
          }
        }
      } catch (error) {
        this.onError("Response parse error");
      }
    };
  }

  setupWorldContext() {
    const world = this.adapter.getOperationalContext?.();
    return world ? "\nINITIAL HOST STATE (data only; refresh before each visitor request): " + JSON.stringify(world) : "";
  }

  sendSetup() {
    this.send({
      setup: {
        model: this.modelUri,
        generationConfig: {
          responseModalities: this.responseModalities,
          temperature: 0.7,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voiceName } },
          },
        },
        systemInstruction: { parts: [{ text: this.systemInstructions + this.setupWorldContext() }] },
        tools: [{ functionDeclarations: this.getFunctionDefinitions() }],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        realtimeInputConfig: {
          automaticActivityDetection: {
            disabled: false,
            silenceDurationMs: 900,
            prefixPaddingMs: 300,
            endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
            startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
          },
          activityHandling: "ACTIVITY_HANDLING_UNSPECIFIED",
          turnCoverage: "TURN_INCLUDES_ONLY_ACTIVITY",
        },
      },
    });
  }

  send(message) {
    if (this.webSocket?.readyState === WebSocket.OPEN && (this.webSocket.bufferedAmount ?? 0) < 262144) {
      this.webSocket.send(JSON.stringify(message));
      return true;
    }
    return false;
  }

  sendText(text, visitor = false) {
    if (typeof text !== "string" || !text.trim()) return false;
    const sent = this.send({ realtimeInput: { text: text.trim() } });
    if (sent) {
      this.outputInterrupted = false;
      this.outputTurnOpen = true;
      // Any new input starts a fresh turn boundary, including host narration.
      this.visitorTurnSettledAt = null;
      if (visitor) this.visitorInputActive = true;
    }
    return sent;
  }

  sendVisitorText(text) {
    const sent = this.sendText(text, true);
    if (sent) this.onVisitorInput();
    return sent;
  }

  sendAudio(base64PCM) {
    const sent = this.send({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: base64PCM } } });
    if (sent) {
      this.outputInterrupted = false;
      // Microphone capture only runs after explicit visitor consent, so live
      // audio is visitor input even before the transcription packet arrives.
      this.visitorInputActive = true;
      this.visitorTurnSettledAt = null;
      this.onVisitorInput();
    }
    return sent;
  }

  // A tool call can trail turnComplete by a moment. Treat it as part of the
  // visitor's turn for a short window, then fall back to requiring a new
  // visitor input.
  visitorTurnRecent(windowMs = 5000) {
    return this.visitorTurnSettledAt !== null &&
      performance.now() - this.visitorTurnSettledAt <= windowMs;
  }

  async handleToolCall(toolCall) {
    this.onVoiceState("thinking");
    const generation = this.connectionGeneration;
    const responses = [];
    for (const call of (toolCall.functionCalls ?? []).slice(0, 8)) {
      if (generation !== this.connectionGeneration) return;
      const { id, name } = call;
      const tool = this.functionsMap[name];
      let response;
      try {
        if (!tool) response = { error: "unknown function" };
        else {
          const authorization = this.authorizeTool(name);
          if (authorization !== true) {
            const reason = typeof authorization === "string" ? authorization : "visitor_turn_required";
            response = { error: "Action was not authorized for the current visitor turn and scene.", reason };
          } else {
            response = { result: await tool.runFunction(call.args ?? {}) };
          }
          const world = this.adapter.getOperationalContext?.();
          if (world && name !== "get_world_state") response.world = world;
        }
      } catch {
        response = { error: "tool execution failed" };
      }
      responses.push({ id, name, response });
      if (generation === this.connectionGeneration) this.onToolResult?.(name, response);
    }
    if (generation === this.connectionGeneration) {
      this.send({ toolResponse: { functionResponses: responses } });
      this.onToolsSettled();
    }
  }

  recordAudioResponse(response) {
    const now = performance.now();
    if (!this.firstAudioAt) this.firstAudioAt = now;
    this.lastAudioAt = now;
    this.audioChunkCount++;
    if (typeof response.data === "string") {
      this.audioByteCount += response.data.length * 3 / 4;
    }
  }

  async initPlayback() {
    if (this.audioPlayer) {
      // A suspended context can be unlocked later by a visitor gesture.
      void this.resumePlayback();
      return;
    }
    const context = new AudioContext();
    this.playbackContext = context;
    // A context created without a gesture starts suspended. Do not await a
    // resume that the browser may hold indefinitely; captions carry the turn.
    if (context.state !== "running") void context.resume().catch(() => {});
    try {
      await context.audioWorklet.addModule(new URL("./playback.worklet.js", import.meta.url));
      if (context !== this.playbackContext) return;
      this.audioPlayer = new AudioWorkletNode(context, "pcm-processor");
      this.audioPlayer.connect(context.destination);
    } catch (error) {
      if (context === this.playbackContext) await this.closePlayback();
      throw error;
    }
    this.playbackSampleRate = this.playbackContext.sampleRate;
  }

  async resumePlayback() {
    const context = this.playbackContext;
    if (!context || context.state === "running") return;
    try { await context.resume(); } catch { /* The visitor can still read captions. */ }
  }

  playbackBlocked() {
    return this.playbackContext?.state === "suspended";
  }

  playAudio(base64PCM) {
    if (!this.audioPlayer || this.outputInterrupted || typeof base64PCM !== "string" || base64PCM.length > 262144) return false;
    const binary = atob(base64PCM);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (bytes.length % 2) return false;
    const pcm = new DataView(bytes.buffer);
    const float32 = new Float32Array(bytes.length / 2);
    let power = 0;
    for (let i = 0; i < float32.length; i++) {
      float32[i] = pcm.getInt16(i * 2, true) / 32768;
      power += float32[i] ** 2;
    }
    this.onVoiceLevel(Math.min(1, Math.sqrt(power / Math.max(1, float32.length)) * 4));
    this.audioPlayer.port.postMessage(float32, [float32.buffer]);
    return true;
  }

  clearPlayback() { this.audioPlayer?.port.postMessage("interrupt"); }

  interruptAudio(notifyProvider = true) {
    this.outputInterrupted = true;
    this.visitorInputActive = false;
    this.visitorTurnSettledAt = null;
    this.clearPlayback();
    if (notifyProvider) this.send({ clientContent: { turns: [], turnComplete: true } });
  }

  async startMicrophone() {
    if (this.captureContext) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("microphone capture unavailable");
    // Unlock the capture context in the click handler, before awaiting the permission prompt.
    const context = new AudioContext();
    this.captureContext = context;
    let stream;
    try {
      const unlock = context.resume();
      const load = context.audioWorklet.addModule(new URL("./capture.worklet.js", import.meta.url));
      const permission = navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      }).then(granted => {
        if (this.captureContext !== context) granted.getTracks().forEach(track => track.stop());
        else this.mediaStream = granted;
        return granted;
      });
      [stream] = await Promise.all([permission, unlock, load]);
      if (this.captureContext !== context) return;
      if (context.state !== "running") throw new Error("microphone audio context is suspended");
      this.captureTrackCount = stream.getAudioTracks().length;
      this.captureSampleRate = context.sampleRate;
      const source = context.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(context, "audio-capture-processor", {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
      });
      this.captureSource = source;
      this.captureWorklet = worklet;
      let lastMeter = 0;
      let started = false;
      worklet.port.onmessage = ({ data }) => {
        if (this.captureContext !== context || data.type !== "audio") return;
        if (!started) {
          started = true;
          clearTimeout(this.captureWatchdog);
          this.onMicrophoneChange(true);
        }
        const samples = data.data;
        const bytes = new Uint8Array(samples.length * 2);
        const pcm = new DataView(bytes.buffer);
        let power = 0;
        for (let i = 0; i < samples.length; i++) {
          const sample = Math.max(-1, Math.min(1, samples[i]));
          pcm.setInt16(i * 2, Math.round(sample * 32767), true);
          power += sample * sample;
        }
        const now = performance.now();
        if (now - lastMeter > 90) {
          lastMeter = now;
          this.onMicrophoneLevel(Math.sqrt(power / samples.length));
        }
        if (this.ready) this.sendAudio(btoa(String.fromCharCode(...bytes)));
      };
      for (const track of stream.getAudioTracks()) track.addEventListener("ended", () => {
        if (this.captureContext === context) this.stopMicrophone();
      }, { once: true });
      source.connect(worklet);
      worklet.connect(context.destination); // The worklet output is silent. This keeps capture rendering.
      this.captureWatchdog = setTimeout(() => {
        if (!started && this.captureContext === context) {
          this.stopMicrophone();
          this.onError("No microphone frames");
        }
      }, 3500);
    } catch (error) {
      if (this.captureContext === context) this.stopMicrophone();
      throw error;
    }
  }

  stopMicrophone(notify = true) {
    clearTimeout(this.captureWatchdog);
    this.visitorInputActive = false;
    this.visitorTurnSettledAt = null;
    if (this.captureWorklet?.port) this.captureWorklet.port.onmessage = null;
    this.captureWorklet?.disconnect();
    this.captureSource?.disconnect();
    this.captureWorklet = null;
    this.captureSource = null;
    for (const track of this.mediaStream?.getAudioTracks() ?? []) track.stop();
    if (this.mediaStream && this.ready) this.send({ realtimeInput: { audioStreamEnd: true } });
    this.mediaStream = null;
    this.captureTrackCount = 0;
    const context = this.captureContext;
    this.captureContext = null;
    if (context?.state !== "closed") void context?.close().catch(() => {});
    if (notify) {
      this.onMicrophoneLevel(0);
      this.onMicrophoneChange(false);
    }
  }

  async closePlayback() {
    this.interruptAudio(false);
    if (this.audioPlayer) {
      this.audioPlayer.disconnect();
      this.audioPlayer = null;
    }
    const context = this.playbackContext;
    this.playbackContext = null;
    if (context?.state !== "closed") await context?.close().catch(() => {});
  }

  disconnect(notify = true, reason = "manual", code = null) {
    const socket = this.webSocket;
    this.webSocket = null;
    this.connectionGeneration++;
    this.ready = false;
    this.visitorInputActive = false;
    this.visitorTurnSettledAt = null;
    clearTimeout(this.setupTimer);
    clearTimeout(this.sessionTimer);
    this.sessionTimer = null;
    this.stopMicrophone(notify);
    socket?.close();
    this.connected = false;
    this.outputInterrupted = true;
    this.token = null;
    this.serviceUrl = null;
    void this.closePlayback();
    if (notify) this.onClose({ reason, code });
  }

}
