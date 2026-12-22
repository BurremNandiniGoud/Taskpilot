import express from "express";
import { attachAgent } from "./agent/session.ts";
import { createServer } from "node:http";
import { Server } from "socket.io";

const app = express();
app.use("/demo", express.static("demo"));

const server = createServer(app);
const webAppOrigin = "http://127.0.0.1:5173";
const io = new Server(server, {
  cors: { origin: webAppOrigin },
  allowRequest: (request, callback) => callback(null, request.headers.origin === webAppOrigin),
});

const commandTypes = new Set([
  "GET_STATE",
  "START_TASK",
  "ANSWER_REQUIREMENT",
  "APPROVE_TASK",
  "CONTINUE_TASK",
  "CHOOSE_OPTION",
  "CANCEL_TASK",
  "FOCUS_TAB",
  "OPEN_OPTIONS",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCommand(value: unknown): value is Record<string, unknown> & { type: string } {
  if (!isRecord(value) || typeof value.type !== "string" || !commandTypes.has(value.type)) return false;
  const keys = Object.keys(value);
  switch (value.type) {
    case "START_TASK":
      return keys.every(key => ["type", "instruction", "adapterId", "screenshotConsent"].includes(key)) &&
        typeof value.instruction === "string" && value.instruction.trim().length > 0 &&
        value.instruction.length <= 2000 &&
        (value.adapterId === undefined ||
          (typeof value.adapterId === "string" && value.adapterId.length > 0 && value.adapterId.length <= 64)) &&
        (value.screenshotConsent === undefined || typeof value.screenshotConsent === "boolean");
    case "ANSWER_REQUIREMENT":
      return keys.length === 2 && keys.includes("answer") &&
        typeof value.answer === "string" && value.answer.trim().length > 0 && value.answer.length <= 500;
    case "CHOOSE_OPTION":
      return keys.length === 2 && keys.includes("optionId") &&
        typeof value.optionId === "string" && value.optionId.length > 0 && value.optionId.length <= 2048;
    default:
      return keys.length === 1;
  }
}

function isExtensionResponse(value: unknown) {
  if (!isRecord(value) || typeof value.ok !== "boolean") return false;
  const keys = Object.keys(value);
  if (value.ok === false) {
    return keys.length === 2 && keys.includes("error") &&
      typeof value.error === "string" && value.error.length <= 2000;
  }
  if (!keys.every(key => ["ok", "state", "task"].includes(key))) return false;
  if (value.state !== undefined &&
      (!isRecord(value.state) ||
        (value.state.task !== undefined && value.state.task !== null && !isRecord(value.state.task)))) return false;
  return value.task === undefined || value.task === null || isRecord(value.task);
}

io.on("connection", socket => {
  attachAgent(socket);
  const outstanding = new Map<string, ReturnType<typeof setTimeout>>();

  socket.on("task-command", (input: unknown) => {
    if (!isRecord(input) || typeof input.requestId !== "string" ||
        input.requestId.length < 1 || input.requestId.length > 100 || !isCommand(input.message) ||
        outstanding.has(input.requestId)) {
      socket.emit("task-command-result", {
        requestId: isRecord(input) && typeof input.requestId === "string" ? input.requestId : "",
        response: { ok: false, error: "The TaskPilot command is malformed or unsupported." },
      });
      return;
    }

    const requestId = input.requestId;
    const timeout = setTimeout(() => {
      outstanding.delete(requestId);
      socket.emit("task-command-result", {
        requestId,
        response: { ok: false, error: "The TaskPilot extension did not respond in time." },
      });
    }, 120000);
    outstanding.set(requestId, timeout);
    socket.emit("extension-command", { requestId, message: input.message });
  });

  socket.on("extension-result", (input: unknown) => {
    if (!isRecord(input) || typeof input.requestId !== "string" ||
        !isExtensionResponse(input.response)) return;
    const timeout = outstanding.get(input.requestId);
    if (!timeout) return;
    clearTimeout(timeout);
    outstanding.delete(input.requestId);
    socket.emit("task-command-result", {
      requestId: input.requestId,
      response: input.response,
    });
  });

  socket.on("disconnect", () => {
    for (const timeout of outstanding.values()) clearTimeout(timeout);
    outstanding.clear();
  });
});

server.listen(3001, "127.0.0.1", () => console.log("TaskPilot relay on http://127.0.0.1:3001"));
