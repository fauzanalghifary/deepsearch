import { google } from "@ai-sdk/google";

export const model = google("gemini-2.0-flash-001");
export const summarizerModel = google("gemini-2.0-flash-lite");
export const guardrailModel = google("gemini-2.0-flash-001");