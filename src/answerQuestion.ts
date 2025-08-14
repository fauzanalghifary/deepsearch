import { streamText, type StreamTextResult, smoothStream } from "ai";
import type { Message } from "ai";
import { model } from "~/model";
import type { SystemContext } from "./SystemContext";
import { markdownJoinerTransform } from "./markdownTransform";
import { getLocationPromptFromHints, type LocationHints } from "~/lib/location-context";

export const answerQuestion = (
  context: SystemContext,
  messages: Message[],
  options: { isFinal: boolean; onFinish?: Parameters<typeof streamText>[0]["onFinish"]; langfuseTraceId?: string; locationHints?: LocationHints; overrideAnswer?: string } = { isFinal: false }
): StreamTextResult<Record<string, never>, string> => {
  // If there's an override answer (e.g., safety refusal), return it directly
  if (options.overrideAnswer) {
    const result = streamText({
      model,
      experimental_telemetry: options.langfuseTraceId ? {
        isEnabled: true,
        functionId: "safety-refusal",
        metadata: {
          langfuseTraceId: options.langfuseTraceId,
        },
      } : undefined,
      prompt: `Respond with exactly this message: ${options.overrideAnswer}`,
      onFinish: options.onFinish,
      experimental_transform: [
        markdownJoinerTransform(),
        smoothStream({
          delayInMs: 20,
          chunking: "line",
        }),
      ],
    });

    // Track usage asynchronously
    result.usage.then((usage: import("ai").LanguageModelUsage) => {
      context.reportUsage("safety-refusal", usage);
    });

    return result;
  }

  const result = streamText({
    model,
    experimental_telemetry: options.langfuseTraceId ? {
      isEnabled: true,
      functionId: options.isFinal ? "answer-question-final" : "answer-question",
      metadata: {
        langfuseTraceId: options.langfuseTraceId,
      },
    } : undefined,
    prompt: `You are a helpful AI assistant that provides comprehensive answers based on web search and scraping results.

**Current Date & Time:** ${new Date().toLocaleString('en-US', { 
  timeZone: 'UTC',
  dateStyle: 'full',
  timeStyle: 'short'
})} UTC

${options.locationHints ? getLocationPromptFromHints(options.locationHints) : ''}**Conversation History:**
${messages.map(msg => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content}`).join('\n')}

**Research Information:**
${context.getSearchHistory() || 'No research information available.'}

**Your Task:**
${options.isFinal 
  ? `This is your final attempt to answer based on the conversation history above. You may not have all the information you need, but provide the best answer you can based on the available information. Be honest about any limitations or gaps in the information.`
  : `Based on the conversation history above, provide a comprehensive answer using the research information from web searches and content summaries. Pay special attention to follow-up questions and maintain context from previous exchanges.`
}

**Guidelines:**
- Always cite your sources with inline links in markdown format [text](url)
- If information is conflicting, acknowledge the discrepancy and present both viewpoints
- Pay attention to publication dates and prioritize more recent information when relevant
- If you don't have sufficient information to answer completely, be honest about what you don't know
- Structure your answer clearly with headings and bullet points when appropriate
- Include relevant context and background information when it helps understanding
${options.isFinal ? '- Acknowledge if the information is incomplete or if you had to make your best effort with limited data' : ''}

Provide a well-structured, informative answer:`,
    onFinish: options.onFinish,
    experimental_transform: [
      markdownJoinerTransform(),
      smoothStream({
        delayInMs: 20,
        chunking: "line",
      }),
    ],
  });

  // Track usage asynchronously
  result.usage.then((usage: import("ai").LanguageModelUsage) => {
    context.reportUsage(options.isFinal ? "answer-question-final" : "answer-question", usage);
  });

  return result;
};