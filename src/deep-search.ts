import type {
  Message,
  TelemetrySettings,
  StreamTextResult,
} from "ai";
import { streamText } from "ai";
import { runAgentLoop } from "./run-agent-loop";
import type { OurMessageAnnotation } from "./getNextAction";
import type { LocationHints } from "~/lib/location-context";

export const streamFromDeepSearch = async (opts: {
  messages: Message[];
  onFinish?: Parameters<typeof streamText>[0]["onFinish"];
  telemetry: TelemetrySettings;
  writeMessageAnnotation?: (annotation: OurMessageAnnotation) => void;
  locationHints?: LocationHints;
}): Promise<StreamTextResult<Record<string, never>, string>> => {
  const langfuseTraceId = opts.telemetry.isEnabled ? opts.telemetry.metadata?.langfuseTraceId as string : undefined;
  return await runAgentLoop(opts.messages, opts.onFinish, opts.writeMessageAnnotation, langfuseTraceId, opts.locationHints);
};

export async function askDeepSearch(
  messages: Message[],
) {
  const result = await streamFromDeepSearch({
    messages,
    telemetry: {
      isEnabled: false,
    },
  });

  // Consume the stream - without this,
  // the stream will never finish
  await result.consumeStream();

  return await result.text;
}