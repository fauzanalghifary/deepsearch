import { generateObject } from "ai";
import type { Message } from "ai";
import { z } from "zod";
import { model } from "~/model";
import type { SystemContext } from "./SystemContext";
import { getLocationPromptFromHints, type LocationHints } from "~/lib/location-context";

export interface ContinueAction {
  type: "continue";
  title: string;
  reasoning: string;
  feedback: string;
}

export interface AnswerAction {
  type: "answer";
  title: string;
  reasoning: string;
  feedback: string;
}

// Legacy search action interface for frontend compatibility
export interface SearchAction {
  type: "search";
  title: string;
  reasoning: string;
  query: string;
  urls?: string[];
  feedback?: string;
}

export type Action =
  | ContinueAction
  | AnswerAction;

export const actionSchema = z.object({
  title: z
    .string()
    .describe(
      "The title of the action, to be displayed in the UI. Be extremely concise. 'Continue research', 'Ready to answer', 'Need more information'",
    ),
  reasoning: z
    .string()
    .describe("The reason you chose this step - explain why you need more information or why you're ready to answer."),
  feedback: z
    .string()
    .describe("Detailed feedback about the current research state. If continuing, explain what specific information gaps exist and what should be searched for next. If answering, explain what information has been successfully gathered and why it's sufficient."),
  type: z
    .enum(["continue", "answer"])
    .describe(
      `The type of action to take.
      - 'continue': Continue researching because more information is needed to provide a comprehensive answer.
      - 'answer': Answer the user's question because you have sufficient information to provide a comprehensive response.`,
    ),
});

export const getNextAction = async (
  context: SystemContext,
  messages: Message[],
  langfuseTraceId?: string,
  locationHints?: LocationHints,
) => {
  const result = await generateObject({
    model,
    schema: actionSchema,
    experimental_telemetry: langfuseTraceId ? {
      isEnabled: true,
      functionId: "get-next-action",
      metadata: {
        langfuseTraceId,
      },
    } : undefined,
    prompt: `You are a research evaluator. Your task is to determine if you have enough information to provide a helpful answer to the user's question, or if more research is needed.

**Current Date & Time:** ${new Date().toLocaleString('en-US', { 
  timeZone: 'UTC',
  dateStyle: 'full',
  timeStyle: 'short'
})} UTC

${locationHints ? getLocationPromptFromHints(locationHints) : ''}**Conversation History:**
${messages.map(msg => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content}`).join('\n')}

**Previous Research Information:**
${context.getSearchHistory() || 'No previous research conducted.'}

**DECISION CRITERIA:**

**Choose 'answer' if:**
- You have enough core information to directly address the user's main question
- The research provides substantial, relevant information even if not exhaustive
- You can provide a useful, informative response with appropriate caveats for any gaps
- Further research would likely provide diminishing returns or redundant information
- You have sources to back up key claims

**Choose 'continue' ONLY if:**
- You lack basic, essential information needed to address the core question
- All search results are irrelevant, outdated, or contradictory
- Critical factual claims cannot be supported with current sources
- The user is asking about very recent events and you have no current information

**IMPORTANT:** Prefer answering over continuing research. A good answer with some limitations is better than endless searching for perfect completeness.

**Your feedback should:**
- For 'answer': Briefly explain what information you've gathered and why it's sufficient
- For 'continue': Specify exactly what critical information is missing and why it's essential

**Remember:** Users value timely, helpful answers over exhaustive research. If you can meaningfully address their question, choose to answer.`,
  });

  // Track usage asynchronously to avoid delaying the response
  (result as any).usage?.then?.((usage: import("ai").LanguageModelUsage) => {
    context.reportUsage("get-next-action", usage);
  });

  return result.object;
};

export type OurMessageAnnotation = {
  type: "NEW_ACTION";
  action: Action | SearchAction; // Allow both new actions and legacy search actions for UI compatibility
} | {
  type: "SOURCES";
  sources: Array<{
    title: string;
    link: string;
    snippet: string;
    favicon?: string;
  }>;
} | {
  type: "TOKEN_USAGE";
  totalTokens: number;
};